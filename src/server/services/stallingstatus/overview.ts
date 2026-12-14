import { prisma } from "~/server/db";
import { VSContactItemType } from "~/types/contacts";
import type { StallingStatusCounts, StallingstatusOverview, StallingstatusOverviewRow } from "~/types/stallingstatus";
import { stallingWhereForScope, type StallingstatusScope } from "./scope";
import { ERROR_WINDOW_DAYS, STATUS_ORDER, WAITING_THRESHOLD_MS, stallingStatus } from "./status-rules";

type CountMap = Map<string, number>;

function countMap(rows: { key: string | null; count: number }[]): CountMap {
  const map: CountMap = new Map();
  for (const row of rows) {
    if (row.key) map.set(row.key, (map.get(row.key) ?? 0) + row.count);
  }
  return map;
}

function add(...maps: CountMap[]): CountMap {
  return countMap(maps.flatMap((map) => [...map].map(([key, count]) => ({ key, count }))));
}

export type QueueWindows = { now: Date; hourAgo: Date; errorSince: Date; waitingBefore: Date };

export function queueWindows(now = new Date()): QueueWindows {
  return {
    now,
    hourAgo: new Date(now.getTime() - 3_600_000),
    errorSince: new Date(now.getTime() - ERROR_WINDOW_DAYS * 86_400_000),
    waitingBefore: new Date(now.getTime() - WAITING_THRESHOLD_MS),
  };
}

/** Per stalling: queue errors in the window, rows waiting too long, rows in the last hour, newest row. */
export async function managedQueueStats(ids: string[], w: QueueWindows) {
  const where = { bikeparkID: { in: ids } };
  const [errors, waiting, lastHour, newest] = await Promise.all([
    prisma.new_wachtrij_managed_transacties.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 2, dateCreated: { gte: w.errorSince } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_managed_transacties.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 0, dateCreated: { lt: w.waitingBefore } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_managed_transacties.groupBy({
      by: ["bikeparkID"],
      where: { ...where, dateCreated: { gte: w.hourAgo } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_managed_transacties.groupBy({ by: ["bikeparkID"], where, _max: { dateCreated: true } }),
  ]);
  return {
    errors: countMap(errors.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    waiting: countMap(waiting.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    lastHour: countMap(lastHour.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    newest: new Map(newest.map((r) => [r.bikeparkID, r._max.dateCreated])),
  };
}

export async function paymentQueueStats(ids: string[], w: QueueWindows) {
  const where = { bikeparkID: { in: ids } };
  const [errors, waiting, lastHour, newest] = await Promise.all([
    prisma.new_wachtrij_betalingen.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 2, dateCreated: { gte: w.errorSince } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_betalingen.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 0, dateCreated: { lt: w.waitingBefore } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_betalingen.groupBy({
      by: ["bikeparkID"],
      where: { ...where, dateCreated: { gte: w.hourAgo } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_betalingen.groupBy({ by: ["bikeparkID"], where, _max: { dateCreated: true } }),
  ]);
  return {
    errors: countMap(errors.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    waiting: countMap(waiting.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    lastHour: countMap(lastHour.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    newest: new Map(newest.map((r) => [r.bikeparkID, r._max.dateCreated])),
  };
}

export async function bikeLinkQueueStats(ids: string[], w: QueueWindows) {
  const where = { bikeparkID: { in: ids } };
  const [errors, waiting, lastHour, newest, logged] = await Promise.all([
    prisma.new_wachtrij_pasids.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 2, DateCreated: { gte: w.errorSince } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_pasids.groupBy({
      by: ["bikeparkID"],
      where: { ...where, processed: 0, DateCreated: { lt: w.waitingBefore } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_pasids.groupBy({
      by: ["bikeparkID"],
      where: { ...where, DateCreated: { gte: w.hourAgo } },
      _count: { _all: true },
    }),
    prisma.new_wachtrij_pasids.groupBy({ by: ["bikeparkID"], where, _max: { DateCreated: true } }),
    prisma.webservice_log.groupBy({
      by: ["bikeparkID"],
      where: { bikeparkID: { in: ids }, method: { in: ["subscribe", "koppelpas"] }, tijdstip: { gte: w.hourAgo } },
      _count: { _all: true },
    }),
  ]);
  return {
    errors: countMap(errors.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    waiting: countMap(waiting.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    lastHour: add(
      countMap(lastHour.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
      countMap(logged.map((r) => ({ key: r.bikeparkID, count: r._count._all }))),
    ),
    newest: new Map(newest.map((r) => [r.bikeparkID, r._max.DateCreated])),
  };
}

/** Open visits without an external id per stalling. */
export async function openWithoutExternalIdCounts(stallingsIds: string[]): Promise<CountMap> {
  if (stallingsIds.length === 0) return new Map();
  const rows = await prisma.transacties.groupBy({
    by: ["FietsenstallingID"],
    where: {
      FietsenstallingID: { in: stallingsIds },
      Date_checkout: null,
      OR: [{ ExternalTransactionID: null }, { ExternalTransactionID: "" }],
    },
    _count: { _all: true },
  });
  return countMap(rows.map((r) => ({ key: r.FietsenstallingID, count: r._count._all })));
}

/** Open visits per section external id, for the stallingen given. */
export async function openVisitsPerSection(stallingsIds: string[]): Promise<CountMap> {
  if (stallingsIds.length === 0) return new Map();
  const rows = await prisma.transacties.groupBy({
    by: ["SectieID"],
    where: { FietsenstallingID: { in: stallingsIds }, Date_checkout: null },
    _count: { _all: true },
  });
  return countMap(rows.map((r) => ({ key: r.SectieID, count: r._count._all })));
}

/** Sections whose Bezetting differs from their open visits, per fietsenstallingen.ID. */
async function occupationMismatchCounts(stallingen: { ID: string; StallingsID: string }[]): Promise<CountMap> {
  if (stallingen.length === 0) return new Map();
  const [sections, open] = await Promise.all([
    prisma.fietsenstalling_sectie.findMany({
      where: { fietsenstallingsId: { in: stallingen.map((s) => s.ID) }, isactief: true },
      select: { fietsenstallingsId: true, externalId: true, Bezetting: true },
    }),
    openVisitsPerSection(stallingen.map((s) => s.StallingsID)),
  ]);
  return countMap(
    sections
      .filter((s) => s.externalId && s.Bezetting !== (open.get(s.externalId) ?? 0))
      .map((s) => ({ key: s.fietsenstallingsId, count: 1 })),
  );
}

function newestOf(...dates: (Date | null | undefined)[]): Date | null {
  const times = dates.filter((d): d is Date => d instanceof Date).map((d) => d.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

export async function getStallingstatusOverview(
  scope: StallingstatusScope,
  exploitantId: string | undefined,
): Promise<StallingstatusOverview> {
  const inScope = await prisma.fietsenstallingen.findMany({
    where: stallingWhereForScope(scope),
    select: { ID: true, StallingsID: true, Title: true, Plaats: true, ExploitantID: true, SiteID: true, BronBezettingsdata: true },
  });

  const exploitantContacts =
    scope.kind === "fietsberaad"
      ? await prisma.contacts.findMany({
          where: { ItemType: VSContactItemType.Exploitant },
          select: { ID: true, CompanyName: true },
        })
      : [];
  const ownerIds = [
    ...new Set(inScope.flatMap((s) => [s.ExploitantID, s.SiteID]).filter((id): id is string => !!id)),
  ];
  const ownerContacts = await prisma.contacts.findMany({
    where: { ID: { in: ownerIds } },
    select: { ID: true, CompanyName: true },
  });
  const names = new Map([...exploitantContacts, ...ownerContacts].map((c) => [c.ID, c.CompanyName ?? c.ID]));

  const filterIds =
    scope.kind === "fietsberaad"
      ? exploitantContacts.map((c) => c.ID)
      : scope.kind === "gemeente"
        ? [...new Set(inScope.map((s) => s.ExploitantID).filter((id): id is string => !!id))]
        : [];
  const exploitanten = filterIds
    .map((id) => ({ id, name: names.get(id) ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name, "nl"));

  const filtered =
    exploitantId && filterIds.includes(exploitantId) ? inScope.filter((s) => s.ExploitantID === exploitantId) : inScope;
  const stallingen = filtered.filter((s): s is typeof s & { StallingsID: string } => !!s.StallingsID);
  const ids = stallingen.map((s) => s.StallingsID);
  if (ids.length === 0) return { scope: scope.kind, exploitanten, stallingen: [] };

  const w = queueWindows();
  const [managed, payments, links] = await Promise.all([
    managedQueueStats(ids, w),
    paymentQueueStats(ids, w),
    bikeLinkQueueStats(ids, w),
  ]);

  const withV4 = stallingen.filter((s) => managed.newest.has(s.StallingsID));
  const [openWithoutId, mismatches] = await Promise.all([
    openWithoutExternalIdCounts(withV4.map((s) => s.StallingsID)),
    occupationMismatchCounts(withV4.filter((s) => s.BronBezettingsdata === "FMS")),
  ]);

  const rows: StallingstatusOverviewRow[] = stallingen.map((s) => {
    const id = s.StallingsID;
    const counts: StallingStatusCounts = {
      queueErrors: (managed.errors.get(id) ?? 0) + (payments.errors.get(id) ?? 0) + (links.errors.get(id) ?? 0),
      queueWaiting: (managed.waiting.get(id) ?? 0) + (payments.waiting.get(id) ?? 0) + (links.waiting.get(id) ?? 0),
      openWithoutExternalId: openWithoutId.get(id) ?? 0,
      occupationMismatch: mismatches.get(s.ID) ?? 0,
    };
    const hasV4Traffic = managed.newest.has(id);
    const { status, reasons } = stallingStatus({ counts, hasV4Traffic, bronBezettingsdata: s.BronBezettingsdata });
    const lastMessageAt = newestOf(managed.newest.get(id), payments.newest.get(id), links.newest.get(id));
    const operatorId = s.ExploitantID || s.SiteID;
    return {
      stallingsId: id,
      title: s.Title ?? id,
      plaats: s.Plaats ?? "",
      exploitant: operatorId ? names.get(operatorId) ?? operatorId : "",
      status,
      reasons,
      counts,
      lastHour: {
        stalling: managed.lastHour.get(id) ?? 0,
        saldo: payments.lastHour.get(id) ?? 0,
        overig: links.lastHour.get(id) ?? 0,
      },
      lastMessageAt: lastMessageAt?.toISOString() ?? null,
      hasV4Traffic,
    };
  });

  rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.title.localeCompare(b.title, "nl"));
  return { scope: scope.kind, exploitanten, stallingen: rows };
}
