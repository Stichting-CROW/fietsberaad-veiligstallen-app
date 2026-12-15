/**
 * Port of ColdFusion resetOccupations.cfm.
 * For stallingen whose occupation source is FMS, fietsenstalling_sectie.Bezetting
 * becomes the open visits plus the managed-queue rows that are not processed yet
 * (processed 0, 8 and 9: waiting, locked, isolated). A section with nothing open
 * becomes 0. ColdFusion left that section unchanged; 0 is the count of bikes there.
 *
 * Off until resetOccupations.cfm stops. The background task is seeded disabled.
 */

import { prisma } from "~/server/db";
import {
  isFmsOccupationSource,
  managedOccupationDeltas,
  managedVisitFromPayload,
  managedVisitFromTransactie,
  type ManagedVisitState,
} from "./managed-occupation";

/** Same set as ColdFusion `processed IN (0, 8, 9)` and the queue processor. */
export const UNPROCESSED_MANAGED_QUEUE = [0, 8, 9] as const;

export function stallingenForOccupationReset<T extends { bron: string | null | undefined }>(rows: readonly T[]): T[] {
  return rows.filter((row) => isFmsOccupationSource(row.bron));
}

export type OccupationTarget = {
  bikeparkID: string;
  sectionID: string;
  bezetting: number;
};

/**
 * One target per section. Queue deltas are added to the open visits and the
 * result is never negative. knownSections with neither become 0.
 */
export function resetOccupationTargets(input: {
  openVisits: readonly { bikeparkID: string; sectionID: string; count: number }[];
  queueDeltas: readonly { bikeparkID: string; sectionID: string; delta: number }[];
  knownSections: readonly { bikeparkID: string; sectionID: string }[];
}): OccupationTarget[] {
  const totals = new Map<string, OccupationTarget>();
  const add = (bikeparkID: string, sectionID: string, delta: number) => {
    const park = bikeparkID.trim();
    const section = sectionID.trim();
    if (!park || !section) return;
    const key = `${park}\0${section}`;
    const current = totals.get(key) ?? { bikeparkID: park, sectionID: section, bezetting: 0 };
    current.bezetting += delta;
    totals.set(key, current);
  };

  for (const section of input.knownSections) add(section.bikeparkID, section.sectionID, 0);
  for (const row of input.openVisits) add(row.bikeparkID, row.sectionID, row.count);
  for (const row of input.queueDeltas) add(row.bikeparkID, row.sectionID, row.delta);

  return [...totals.values()]
    .map((row) => ({ ...row, bezetting: Math.max(0, row.bezetting) }))
    .sort((a, b) => a.bikeparkID.localeCompare(b.bikeparkID) || a.sectionID.localeCompare(b.sectionID));
}

/** Net board change of unprocessed managed messages for one visit, in queue order. */
export function queuedVisitDeltas(
  before: ManagedVisitState | null,
  messages: readonly { sectionID: string; payload: Record<string, unknown> }[]
): Map<string, number> {
  let state = before;
  const total = new Map<string, number>();
  for (const message of messages) {
    const after = managedVisitFromPayload(message.payload, message.sectionID);
    for (const [section, delta] of managedOccupationDeltas(state, after)) {
      total.set(section, (total.get(section) ?? 0) + delta);
    }
    if (after) state = after;
  }
  for (const [section, delta] of total) {
    if (delta === 0) total.delete(section);
  }
  return total;
}

export async function resetOccupations(): Promise<{ sections: number; updated: number }> {
  const stallingen = await prisma.fietsenstallingen.findMany({
    where: { StallingsID: { not: null } },
    select: {
      StallingsID: true,
      BronBezettingsdata: true,
      fietsenstalling_secties: { select: { externalId: true } },
    },
  });
  const fms = stallingenForOccupationReset(
    stallingen.map((stalling) => ({ ...stalling, bron: stalling.BronBezettingsdata }))
  ).filter((stalling) => stalling.StallingsID);
  const bikeparkIDs = fms.map((stalling) => stalling.StallingsID as string);
  if (bikeparkIDs.length === 0) return { sections: 0, updated: 0 };

  const knownSections = fms.flatMap((stalling) =>
    stalling.fietsenstalling_secties.flatMap((section) =>
      section.externalId
        ? [{ bikeparkID: stalling.StallingsID as string, sectionID: section.externalId }]
        : []
    )
  );

  const openGroups = await prisma.transacties.groupBy({
    by: ["FietsenstallingID", "SectieID"],
    where: {
      FietsenstallingID: { in: bikeparkIDs },
      Date_checkout: null,
      SectieID: { not: null },
    },
    _count: { _all: true },
  });

  const queueRows = await prisma.new_wachtrij_managed_transacties.findMany({
    where: { bikeparkID: { in: bikeparkIDs }, processed: { in: [...UNPROCESSED_MANAGED_QUEUE] } },
    orderBy: { ID: "asc" },
    select: { bikeparkID: true, externalTransactionID: true, payload: true },
  });

  const externalIDs = [...new Set(queueRows.map((row) => row.externalTransactionID))];
  const visits =
    externalIDs.length === 0
      ? []
      : await prisma.transacties.findMany({
          where: { FietsenstallingID: { in: bikeparkIDs }, ExternalTransactionID: { in: externalIDs } },
          select: {
            FietsenstallingID: true,
            ExternalTransactionID: true,
            SectieID: true,
            SectieID_uit: true,
            Date_checkout: true,
          },
        });
  const visitByKey = new Map(
    visits
      .filter((visit) => visit.ExternalTransactionID)
      .map((visit) => [`${visit.FietsenstallingID}\0${visit.ExternalTransactionID}`, visit])
  );

  const grouped = new Map<string, { bikeparkID: string; messages: { sectionID: string; payload: Record<string, unknown> }[] }>();
  for (const row of queueRows) {
    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(row.payload) as unknown;
      if (!parsed || typeof parsed !== "object") continue;
      payload = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    const sectionID = String(payload.sectionid ?? payload.sectionID ?? "");
    const key = `${row.bikeparkID}\0${row.externalTransactionID}`;
    const group = grouped.get(key) ?? { bikeparkID: row.bikeparkID, messages: [] };
    group.messages.push({ sectionID, payload });
    grouped.set(key, group);
  }

  const queueDeltas: { bikeparkID: string; sectionID: string; delta: number }[] = [];
  for (const [key, group] of grouped) {
    const visit = visitByKey.get(key);
    const before = visit
      ? managedVisitFromTransactie({
          SectieID: visit.SectieID,
          SectieID_uit: visit.SectieID_uit,
          Date_checkout: visit.Date_checkout,
        })
      : null;
    for (const [sectionID, delta] of queuedVisitDeltas(before, group.messages)) {
      queueDeltas.push({ bikeparkID: group.bikeparkID, sectionID, delta });
    }
  }

  const targets = resetOccupationTargets({
    openVisits: openGroups.flatMap((row) =>
      row.SectieID ? [{ bikeparkID: row.FietsenstallingID, sectionID: row.SectieID, count: row._count._all }] : []
    ),
    queueDeltas,
    knownSections,
  });

  let updated = 0;
  for (const target of targets) {
    const result = await prisma.fietsenstalling_sectie.updateMany({
      where: {
        externalId: target.sectionID,
        fietsenstalling: { StallingsID: target.bikeparkID },
      },
      data: { Bezetting: target.bezetting },
    });
    updated += result.count;
  }

  return { sections: targets.length, updated };
}
