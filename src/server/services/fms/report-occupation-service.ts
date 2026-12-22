/**
 * reportOccupationData / reportJsonOccupationData service.
 * Writes reported occupation data to new_bezettingsdata_tmp (Next.js input
 * queue) with the reporting login as source. The number is copied onto
 * fietsenstalling_sectie.Bezetting only when the login is the stalling's
 * BronBezettingsdata (ColdFusion reportOccupationData). A login that is not
 * the chosen source still fills the history, and a note goes to webservice_log.
 * ColdFusion keeps bezettingsdata_tmp. Next.js rollup turns snapshots into 15-minute bezettingsdata.
 *
 * Write path: docs/analyse-api/fms-write-paths.md.
 */

import { prisma } from "~/server/db";
import { isPrismaUniqueConstraintError } from "~/server/prisma-unique";
import { logFmsCall } from "./webservice-log";
import { wholeSecond } from "./api-datetime";

/** ColdFusion bezettingsdata_tmp.interval default: a report is a snapshot. */
const SNAPSHOT_INTERVAL = 1;
export const OCCUPATION_SOURCE_WARNING_METHOD = "occupationSourceWarning";
/** new_bezettingsdata_tmp.source and bezettingsdata.source are VarChar(25). */
const SOURCE_MAX_LENGTH = 25;

export interface ReportOccupationPayload {
  timestamp?: string | Date;
  occupation: number;
  capacity?: number;
  checkins?: number;
  checkouts?: number;
  open?: boolean;
  interval?: number;
  /** FMS login that reported the number. */
  source: string;
  rawData?: string;
}

/** ColdFusion BikeparkSection.getCapacity(): sum of sectie_fietstype.Capaciteit. */
export function sectionOccupationCapacity(
  bikeTypes: readonly { Capaciteit: number | null }[]
): number {
  return bikeTypes.reduce((sum, row) => sum + (row.Capaciteit ?? 0), 0);
}

/** A reported capacity is kept. An omitted capacity uses the value configured on the section. */
export function occupationCapacity(reported: number | undefined, sectionCapacity: number): number {
  return reported ?? sectionCapacity;
}

/** ColdFusion compares the login with BronBezettingsdata case-insensitively. */
export function isChosenOccupationSource(
  bronBezettingsdata: string | null | undefined,
  source: string
): boolean {
  return (bronBezettingsdata ?? "").trim().toLowerCase() === source.trim().toLowerCase();
}

/** The board number changes only for the chosen source. The history row is separate. */
export function writesLiveOccupation(
  bronBezettingsdata: string | null | undefined,
  login: string
): boolean {
  return isChosenOccupationSource(bronBezettingsdata, login);
}

/** What one occupation report stores. History keeps every login; the board does not. */
export function occupationReportEffect(
  bronBezettingsdata: string | null | undefined,
  login: string
): { history: boolean; live: boolean; source: string } {
  const source = login.trim().slice(0, SOURCE_MAX_LENGTH);
  return {
    history: source !== "",
    live: source !== "" && writesLiveOccupation(bronBezettingsdata, source),
    source,
  };
}

/** DATETIME columns keep whole seconds. */
export function snapshotTimestamp(ts: Date): Date {
  return wholeSecond(ts);
}

/**
 * Report occupation data for a section. Writes to new_bezettingsdata_tmp and fietsenstalling_sectie.Bezetting.
 * The row is a snapshot: timestamp and timestampStartInterval are the reported instant, interval is 1.
 * The rollup turns snapshots into 15-minute history, as ColdFusion lumiguide.cfm does.
 */
export async function reportOccupationData(
  bikeparkID: string,
  sectionID: string,
  payload: ReportOccupationPayload
): Promise<{ ok: boolean; tmpId?: number }> {
  const rawTs = payload.timestamp ? new Date(payload.timestamp) : new Date();
  const interval = payload.interval ?? SNAPSHOT_INTERVAL;
  const timestamp = snapshotTimestamp(rawTs);
  const source = payload.source.trim().slice(0, SOURCE_MAX_LENGTH);
  if (!source) {
    throw new Error("Bron van de bezettingsdata ontbreekt");
  }

  const section = await prisma.fietsenstalling_sectie.findFirst({
    where: {
      externalId: sectionID,
      fietsenstalling: {
        StallingsID: bikeparkID,
      },
    },
    select: {
      sectieId: true,
      fietsenstalling: { select: { BronBezettingsdata: true } },
      secties_fietstype: { select: { Capaciteit: true } },
    },
  });

  if (!section) {
    throw new Error(`Section ${sectionID} not found for bikepark ${bikeparkID}`);
  }

  const capacity = occupationCapacity(
    payload.capacity,
    sectionOccupationCapacity(section.secties_fietstype)
  );

  const createData = {
    timestamp,
    timestampStartInterval: timestamp,
    interval,
    source,
    bikeparkID,
    sectionID,
    occupation: payload.occupation,
    capacity,
    checkins: payload.checkins ?? null,
    checkouts: payload.checkouts ?? null,
    open: payload.open ?? null,
    rawData: payload.rawData ? payload.rawData.substring(0, 65535) : null,
  };
  const updateData = {
    occupation: payload.occupation,
    capacity,
    checkins: payload.checkins ?? undefined,
    checkouts: payload.checkouts ?? undefined,
    open: payload.open ?? undefined,
    rawData: payload.rawData ? payload.rawData.substring(0, 65535) : undefined,
  };

  const snapshotKey = {
    timestamp_interval_source_bikeparkID_sectionID: {
      timestamp,
      interval,
      source,
      bikeparkID,
      sectionID,
    },
  };
  let tmpRow;
  try {
    tmpRow = await prisma.new_bezettingsdata_tmp.create({ data: createData });
  } catch (error) {
    if (!isPrismaUniqueConstraintError(error)) throw error;
    tmpRow = await prisma.new_bezettingsdata_tmp.update({
      where: snapshotKey,
      data: updateData,
    });
  }

  const bron = section.fietsenstalling?.BronBezettingsdata ?? null;
  if (writesLiveOccupation(bron, source)) {
    await prisma.fietsenstalling_sectie.update({
      where: { sectieId: section.sectieId },
      data: { Bezetting: payload.occupation },
    });
  } else {
    void warnOccupationSource({ bikeparkID, sectionID, source, bron, occupation: payload.occupation });
  }

  return { ok: true, tmpId: tmpRow.ID };
}

/** At most one occupationSourceWarning per stalling and login in this window. */
const WARNING_WINDOW_MS = 24 * 60 * 60 * 1000;
const lastWarningAt = new Map<string, number>();

function warningLoginMarker(source: string): string {
  return `door login ${source},`;
}

async function warnOccupationSource(input: {
  bikeparkID: string;
  sectionID: string;
  source: string;
  bron: string | null;
  occupation: number;
}): Promise<void> {
  try {
    const key = `${input.bikeparkID}\0${input.source.toLowerCase()}`;
    const now = Date.now();
    const memo = lastWarningAt.get(key);
    if (memo != null && now - memo < WARNING_WINDOW_MS) return;

    const marker = warningLoginMarker(input.source);
    const recent = await prisma.webservice_log.findFirst({
      where: {
        method: OCCUPATION_SOURCE_WARNING_METHOD,
        bikeparkID: input.bikeparkID,
        tijdstip: { gte: new Date(now - WARNING_WINDOW_MS) },
        logtekst: { contains: marker },
      },
      select: { tijdstip: true },
    });
    if (recent) {
      lastWarningAt.set(key, recent.tijdstip.getTime());
      return;
    }

    lastWarningAt.set(key, now);
    const bron = input.bron?.trim() || "(leeg)";
    await logFmsCall(
      OCCUPATION_SOURCE_WARNING_METHOD,
      input.bikeparkID,
      `Bezetting van sectie ${input.sectionID} niet gezet: melding ${input.occupation} ${marker} de gekozen bron bezettingsdata is ${bron}. Het getal staat in de historie. Volgende melding voor deze login en stalling na 24 uur.`,
      null
    );
  } catch (err) {
    console.error("[occupationSourceWarning] Kon waarschuwing niet loggen:", err);
  }
}
