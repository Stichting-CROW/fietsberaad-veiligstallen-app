/**
 * Update bezettingsdata service – port of ColdFusion updateTableBezettingsdata.cfm.
 * Populates bezettingsdata from:
 * - Lumiguide: new_bezettingsdata_tmp → bezettingsdata (Next.js input; CF uses bezettingsdata_tmp)
 * - FMS: transacties → bezettingsdata (checkins/checkouts per 15-min interval, occupation backfill)
 * - updateCapacity: copy fietsenstalling_sectie.capaciteit into bezettingsdata where capacity is still NULL
 *
 * Write path: docs/analyse-api/fms-write-paths.md.
 */

import { prisma } from "~/server/db";

const INTERVAL_MINUTES = 15;
const SOURCE_FMS = "FMS";

export type FmsHistorySection = { sectionID: string; bikeparkID: string };

/**
 * Sections that get an FMS chart series. ColdFusion unions sections with a
 * check-in in the period and sections that already have FMS history in the
 * period. BronBezettingsdata is not a filter: a stalling set to Lumiguide
 * still gets an FMS series when it has transactions.
 */
export function fmsHistorySections(
  sectionsWithCheckins: readonly FmsHistorySection[],
  sectionsWithFmsHistory: readonly FmsHistorySection[]
): FmsHistorySection[] {
  const byKey = new Map<string, FmsHistorySection>();
  for (const row of [...sectionsWithCheckins, ...sectionsWithFmsHistory]) {
    const sectionID = row.sectionID.trim();
    const bikeparkID = row.bikeparkID.trim();
    if (!sectionID || !bikeparkID) continue;
    byKey.set(`${bikeparkID}\0${sectionID}`, { sectionID, bikeparkID });
  }
  return [...byKey.values()].sort(
    (a, b) => a.bikeparkID.localeCompare(b.bikeparkID) || a.sectionID.localeCompare(b.sectionID)
  );
}

export interface UpdateBezettingsdataParams {
  dateStart?: Date;
  dateEnd?: Date;
  siteID?: string | null;
}

export interface UpdateBezettingsdataResult {
  lumiguideRows: number;
  fmsRows: number;
  fmsSectionsProcessed: number;
}

/**
 * ColdFusion bezettingsdatahelper.updateCapacity.
 * Copies the section column into capacity and brutoCapacity.
 * Rows that already have a capacity, including 0, stay as they are.
 * A section without a stored total is left alone.
 */
async function fillNullCapacityFromSection(sectionIDs: string[]): Promise<void> {
  const ids = [...new Set(sectionIDs.filter((id) => id !== ""))];
  if (ids.length === 0) return;

  const sections = await prisma.fietsenstalling_sectie.findMany({
    where: { externalId: { in: ids }, capaciteit: { not: null } },
    select: { externalId: true, capaciteit: true },
  });

  for (const section of sections) {
    if (!section.externalId || section.capaciteit == null) continue;
    await prisma.bezettingsdata.updateMany({
      where: { sectionID: section.externalId, capacity: null },
      data: { capacity: section.capaciteit, brutoCapacity: section.capaciteit },
    });
  }
}

/** Generate 15-minute interval timestamps between dateStart and dateEnd (inclusive). */
function generateIntervalTimestamps(dateStart: Date, dateEnd: Date): Date[] {
  const timestamps: Date[] = [];
  const current = new Date(dateStart);
  current.setSeconds(0, 0);
  const end = new Date(dateEnd);
  while (current <= end) {
    timestamps.push(new Date(current));
    current.setMinutes(current.getMinutes() + INTERVAL_MINUTES);
  }
  return timestamps;
}

/**
 * Process Lumiguide path: copy new_bezettingsdata_tmp → bezettingsdata,
 * backfill occupation, delete processed tmp rows (scoped).
 */
export async function processLumiguidePath(allowedBikeparkIDs: string[] | null): Promise<number> {
  const parkFilter =
    allowedBikeparkIDs === null
      ? { bikeparkID: { not: null } }
      : allowedBikeparkIDs.length === 0
        ? { bikeparkID: { in: [] as string[] } }
        : { bikeparkID: { in: allowedBikeparkIDs } };
  const tmpRows = await prisma.new_bezettingsdata_tmp.findMany({
        where: {
          ...parkFilter,
          sectionID: { not: null },
        },
      });
  if (tmpRows.length === 0) return 0;

  let inserted = 0;
  for (const row of tmpRows) {
    const ts = row.timestamp;
    const src = row.source ?? "Lumiguide";
    const bpId = row.bikeparkID;
    const secId = row.sectionID;
    if (!ts || !bpId || !secId) continue;
    const tsStart = row.timestampStartInterval ?? ts;

    const createData = {
      timestampStartInterval: tsStart,
      timestamp: ts,
      interval: row.interval,
      source: src,
      bikeparkID: bpId,
      sectionID: secId,
      brutoCapacity: row.brutoCapacity,
      capacity: row.capacity,
      bulkreserveration: row.bulkreserveration ?? 0,
      occupation: row.occupation,
      checkins: row.checkins,
      checkouts: row.checkouts,
      open: row.open,
      fillup: false,
      rawData: row.rawData ? row.rawData.substring(0, 255) : null,
    };
    const updateData = {
      brutoCapacity: row.brutoCapacity,
      capacity: row.capacity,
      bulkreserveration: row.bulkreserveration ?? 0,
      occupation: row.occupation,
      checkins: row.checkins,
      checkouts: row.checkouts,
      open: row.open,
      rawData: row.rawData ? row.rawData.substring(0, 255) : null,
    };

    await prisma.bezettingsdata.upsert({
        where: {
          timestampStartInterval_timestamp_source_bikeparkID_sectionID: {
            timestampStartInterval: tsStart,
            timestamp: ts,
            source: src,
            bikeparkID: bpId,
            sectionID: secId,
          },
        },
        create: createData,
        update: updateData,
      });
    inserted++;
  }

  // Backfill occupation for NULL rows (Lumiguide: getOccupation_from_bezettingsdata)
  const sections = [...new Set(tmpRows.map((r) => ({ sectionID: r.sectionID!, source: r.source ?? "Lumiguide" })))];
  for (const { sectionID, source } of sections) {
      const nullRows = await prisma.bezettingsdata.findMany({
        where: { sectionID, source, occupation: null },
        orderBy: { timestamp: "asc" },
      });
      for (const row of nullRows) {
        if (!row.timestamp) continue;
        const prev = await prisma.bezettingsdata.findFirst({
          where: {
            sectionID,
            source,
            timestamp: { lte: row.timestamp },
            occupation: { not: null },
          },
          orderBy: { timestamp: "desc" },
        });
        const occ = prev?.occupation ?? 0;
        await prisma.bezettingsdata.update({
          where: { ID: row.ID },
          data: { occupation: occ },
        });
      }
    }
    const processedParks = [...new Set(tmpRows.map((r) => r.bikeparkID).filter((id): id is string => !!id))];
    if (processedParks.length > 0) {
      await prisma.new_bezettingsdata_tmp.deleteMany({
        where: { bikeparkID: { in: processedParks } },
      });
    }
  await fillNullCapacityFromSection(tmpRows.map((r) => r.sectionID).filter((id): id is string => !!id));
  return inserted;
}

/**
 * Process FMS path: aggregate checkins/checkouts from transacties, insert rows, run occupation backfill.
 */
async function processFmsPath(
  params: UpdateBezettingsdataParams
): Promise<{ rows: number; sectionsProcessed: number }> {
  const transactiesTable = "transacties";
  const dateEnd = params.dateEnd ?? new Date();
  const dateStart = params.dateStart ?? new Date(dateEnd.getTime() - 30 * 24 * 60 * 60 * 1000);

  const startStr = dateStart.toISOString().slice(0, 19).replace("T", " ");

  const allowedParks = params.siteID
    ? (
        await prisma.fietsenstallingen.findMany({
          where: { SiteID: params.siteID },
          select: { StallingsID: true },
        })
      )
        .map((park) => park.StallingsID)
        .filter((id): id is string => !!id)
    : null;

  const checkinRows = await prisma.transacties.findMany({
    where: {
      Date_checkin: { gte: dateStart, lt: dateEnd },
      SectieID: { not: null },
      ...(allowedParks ? { FietsenstallingID: { in: allowedParks } } : {}),
    },
    distinct: ["SectieID", "FietsenstallingID"],
    select: { SectieID: true, FietsenstallingID: true },
  });
  const historyRows = await prisma.bezettingsdata.findMany({
    where: {
      source: SOURCE_FMS,
      timestamp: { gte: dateStart, lt: dateEnd },
      sectionID: { not: null },
      bikeparkID: { not: null },
      ...(allowedParks ? { bikeparkID: { in: allowedParks } } : {}),
    },
    distinct: ["sectionID", "bikeparkID"],
    select: { sectionID: true, bikeparkID: true },
  });

  const validSections = fmsHistorySections(
    checkinRows.flatMap((row) =>
      row.SectieID && row.FietsenstallingID
        ? [{ sectionID: row.SectieID, bikeparkID: row.FietsenstallingID }]
        : []
    ),
    historyRows.flatMap((row) =>
      row.sectionID && row.bikeparkID ? [{ sectionID: row.sectionID, bikeparkID: row.bikeparkID }] : []
    )
  );

  if (validSections.length === 0) {
    return { rows: 0, sectionsProcessed: 0 };
  }

  const timestamps = generateIntervalTimestamps(dateStart, dateEnd);
  let totalRows = 0;

  for (const section of validSections) {
    const sectionID = section.sectionID;
    const bikeparkID = section.bikeparkID;

    for (const ts of timestamps) {
      const tsNext = new Date(ts.getTime() + INTERVAL_MINUTES * 60 * 1000);
      const tsStr = ts.toISOString().slice(0, 19).replace("T", " ");
      const tsNextStr = tsNext.toISOString().slice(0, 19).replace("T", " ");

      const checkinsResult = await prisma.$queryRawUnsafe<[{ cnt: bigint }]>(
        `SELECT COUNT(*) as cnt FROM ${transactiesTable} WHERE SectieID = ? AND Date_checkin >= ? AND Date_checkin < ? AND (Type_checkin IS NULL OR Type_checkin != 'sync')`,
        sectionID,
        tsStr,
        tsNextStr
      );
      const checkoutsResult = await prisma.$queryRawUnsafe<[{ cnt: bigint }]>(
        `SELECT COUNT(*) as cnt FROM ${transactiesTable} WHERE SectieID = ? AND Date_checkout IS NOT NULL AND Date_checkout >= ? AND Date_checkout < ? AND (Type_checkout IS NULL OR Type_checkout != 'sync')`,
        sectionID,
        tsStr,
        tsNextStr
      );

      const checkins = Number(checkinsResult[0]?.cnt ?? 0);
      const checkouts = Number(checkoutsResult[0]?.cnt ?? 0);

      const upsertData = {
        create: {
          timestampStartInterval: ts,
          timestamp: ts,
          interval: INTERVAL_MINUTES,
          source: SOURCE_FMS,
          bikeparkID,
          sectionID,
          checkins,
          checkouts,
          fillup: false,
        },
        update: { checkins, checkouts },
      };

      await prisma.bezettingsdata.upsert({
          where: {
            timestampStartInterval_timestamp_source_bikeparkID_sectionID: {
              timestampStartInterval: ts,
              timestamp: ts,
              source: SOURCE_FMS,
              bikeparkID,
              sectionID,
            },
          },
          ...upsertData,
        });
      totalRows++;
    }

    const occupation = await prisma.$queryRawUnsafe<[{ cnt: bigint }]>(
      `SELECT COUNT(*) as cnt FROM ${transactiesTable} WHERE SectieID = ? AND Date_checkin <= ? AND (Date_checkout IS NULL OR Date_checkout > ?) AND (Type_checkin IS NULL OR Type_checkin != 'sync') AND (Type_checkout IS NULL OR Type_checkout != 'sync')`,
      sectionID,
      startStr,
      startStr
    );
    let runningOcc = Number(occupation[0]?.cnt ?? 0);

    const rowsToUpdate = await prisma.bezettingsdata.findMany({
          where: {
            sectionID,
            source: SOURCE_FMS,
            timestamp: { gte: dateStart },
          },
          orderBy: { timestamp: "asc" },
        });

    for (const row of rowsToUpdate) {
      const checkins = row.checkins ?? 0;
      const checkouts = row.checkouts ?? 0;
      runningOcc = runningOcc + checkins - checkouts;
      await prisma.bezettingsdata.update({
          where: { ID: row.ID },
          data: { occupation: runningOcc },
        });
    }
  }

  await fillNullCapacityFromSection(validSections.map((section) => section.sectionID));

  return { rows: totalRows, sectionsProcessed: validSections.length };
}

/**
 * Run update bezettingsdata (Lumiguide + FMS paths).
 */
export async function updateBezettingsdata(
  params: UpdateBezettingsdataParams = {}
): Promise<UpdateBezettingsdataResult> {
  let allowedBikeparkIDs: string[] | null = null;
  if (params.siteID) {
    const parks = await prisma.fietsenstallingen.findMany({
      where: { SiteID: params.siteID },
      select: { StallingsID: true },
    });
    allowedBikeparkIDs = parks.map((p) => p.StallingsID).filter((v): v is string => !!v);
  }
  const lumiguideRows = await processLumiguidePath(allowedBikeparkIDs);
  const fms = await processFmsPath(params);

  return {
    lumiguideRows,
    fmsRows: fms.rows,
    fmsSectionsProcessed: fms.sectionsProcessed,
  };
}
