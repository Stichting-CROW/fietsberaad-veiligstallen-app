/**
 * External ids of visits still open in one section, as of the occupation response.
 *
 * The queue processor runs after the HTTP response. The list is therefore the
 * open rows in transacties, with unprocessed managed-transaction messages laid
 * on top in queue order. A message with a checkout closes the id. A later
 * message without a checkout does not open it again. VeiligStallen does not
 * write a checkout here.
 *
 * Waiting (0), isolated (9) and locked (8) rows are included. A row already
 * marked success is in transacties. An error row is not applied and is left
 * out; the stored visit stays listed when it is still open.
 */

import { prisma } from "~/server/db";

const QUEUED = [0, 8, 9] as const;

export type StoredVisit = {
  externaltransactionid: string;
  sectionid: string;
  closed: boolean;
};

export type QueuedManaged = {
  externaltransactionid: string;
  sectionid: string;
  hasCheckout: boolean;
};

type VisitState = { closed: boolean; sectionid: string };

export function projectOpenExternalIds(
  stored: StoredVisit[],
  queued: QueuedManaged[],
  sectionid: string
): string[] {
  const state = new Map<string, VisitState>();
  for (const row of stored) {
    const id = row.externaltransactionid.trim();
    if (!id) continue;
    const prev = state.get(id);
    if (prev?.closed) continue;
    state.set(id, { closed: row.closed, sectionid: row.sectionid });
  }
  for (const message of queued) {
    const id = message.externaltransactionid.trim();
    const section = message.sectionid.trim();
    if (!id || !section) continue;
    const prev = state.get(id);
    if (message.hasCheckout) {
      state.set(id, { closed: true, sectionid: section });
      continue;
    }
    if (prev?.closed) continue;
    state.set(id, { closed: false, sectionid: section });
  }
  const want = sectionid.trim();
  return [...state.entries()]
    .filter(([, visit]) => !visit.closed && visit.sectionid === want)
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b));
}

function queuedFromPayload(externalTransactionID: string, payload: string): QueuedManaged | null {
  let raw: unknown;
  try {
    raw = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const checkout = body.checkoutdate ?? body.checkOutDate;
  const section = body.sectionid_checkin ?? body.sectionid ?? body.sectionID;
  return {
    externaltransactionid: externalTransactionID,
    sectionid: section != null ? String(section) : "",
    hasCheckout: checkout != null && String(checkout).trim() !== "",
  };
}

/** Open external ids for this section, including messages accepted but not yet processed. */
export async function loadOpenExternalTransactionIds(
  locationid: string,
  sectionid: string
): Promise<string[]> {
  const [openRows, queuedRows] = await prisma.$transaction([
    prisma.transacties.findMany({
      where: {
        FietsenstallingID: locationid,
        Date_checkout: null,
        NOT: { ExternalTransactionID: null },
      },
      select: { ExternalTransactionID: true, SectieID: true },
    }),
    prisma.new_wachtrij_managed_transacties.findMany({
      where: { bikeparkID: locationid, processed: { in: [...QUEUED] } },
      orderBy: [{ dateCreated: "asc" }, { ID: "asc" }],
      select: { externalTransactionID: true, payload: true },
    }),
  ]);

  const stored: StoredVisit[] = openRows.flatMap((row) => {
    const id = row.ExternalTransactionID?.trim() ?? "";
    if (!id) return [];
    return [{ externaltransactionid: id, sectionid: row.SectieID ?? "", closed: false }];
  });

  const queued = queuedRows.flatMap((row) => {
    const message = queuedFromPayload(row.externalTransactionID, row.payload);
    return message ? [message] : [];
  });

  const reopenIds = [
    ...new Set(
      queued
        .filter((message) => !message.hasCheckout)
        .map((message) => message.externaltransactionid.trim())
        .filter((id) => id && !stored.some((row) => row.externaltransactionid === id))
    ),
  ];
  if (reopenIds.length > 0) {
    const closedRows = await prisma.transacties.findMany({
      where: {
        FietsenstallingID: locationid,
        ExternalTransactionID: { in: reopenIds },
        NOT: { Date_checkout: null },
      },
      select: { ExternalTransactionID: true, SectieID: true },
    });
    for (const row of closedRows) {
      const id = row.ExternalTransactionID?.trim() ?? "";
      if (!id) continue;
      stored.push({ externaltransactionid: id, sectionid: row.SectieID ?? "", closed: true });
    }
  }

  return projectOpenExternalIds(stored, queued, sectionid);
}
