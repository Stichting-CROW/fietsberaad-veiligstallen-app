import moment from "moment-timezone";
import { prisma } from "~/server/db";
import { APP_TZ, dbDateTimeToInstant, instantToDbDateTime } from "~/server/services/fms/api-datetime";
import { REJECTED_CALL_METHOD } from "~/server/services/fms/fms-rejected-call-log";
import type {
  ChainStep,
  DayTotals,
  ErrorGroup,
  StallingStatusCounts,
  StallingstatusDetail,
  VerloopWindow,
} from "~/types/stallingstatus";
import {
  bikeLinkQueueStats,
  managedQueueStats,
  openWithoutExternalIdCounts,
  paymentQueueStats,
  queueWindows,
} from "./overview";
import { stallingWhereForScope, type StallingstatusScope } from "./scope";
import {
  FUTURE_TOLERANCE_MS,
  amsterdamDay,
  bucketByHour,
  delayStats,
  errorPattern,
  hourStarts,
  queueRowState,
  recentDays,
  rejectedStatusOf,
  stallingStatus,
} from "./status-rules";

const LIST_LIMIT = 50;
const ROW_CAP = 200_000;
const FETCH_LIMIT = ROW_CAP + 1;

/** Newest-first rows. One extra row tells us the window was cut at ROW_CAP. */
function capNewest<T>(rows: T[]): { rows: T[]; truncated: boolean } {
  if (rows.length <= ROW_CAP) return { rows, truncated: false };
  return { rows: rows.slice(0, ROW_CAP), truncated: true };
}
const DAY_MS = 86_400_000;
const DAYS = 30;

const num = (value: { toString(): string } | null | undefined): number => (value == null ? 0 : Number(value));
const iso = (date: Date | null | undefined): string | null => (date ? date.toISOString() : null);
/** DATETIME column (Amsterdam wall clock) as ISO instant. */
const isoWall = (date: Date | null | undefined): string | null => (date ? dbDateTimeToInstant(date).toISOString() : null);

function parsePayload(payload: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(payload) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function payloadInstant(value: unknown): Date | null {
  if (value == null || String(value).trim() === "") return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

const DAY_COLUMNS = [
  ["Open_zo", "Dicht_zo"],
  ["Open_ma", "Dicht_ma"],
  ["Open_di", "Dicht_di"],
  ["Open_wo", "Dicht_wo"],
  ["Open_do", "Dicht_do"],
  ["Open_vr", "Dicht_vr"],
  ["Open_za", "Dicht_za"],
] as const;

type OpeningHours = Record<(typeof DAY_COLUMNS)[number][number], Date | null>;

function openingHoursToday(stalling: OpeningHours, now: Date): string {
  const [openKey, closeKey] = DAY_COLUMNS[moment(now).tz(APP_TZ).day()]!;
  const open = stalling[openKey];
  const close = stalling[closeKey];
  if (!open || !close) return "onbekend";
  const hhmm = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  if (hhmm(open) === "00:00" && (hhmm(close) === "23:59" || hhmm(close) === "00:00")) return "24 uur open";
  return `${hhmm(open)} – ${hhmm(close)}`;
}

/** Open visits per section with the oldest check-in. MySQL picks the Date_checkout index; open rows are few. */
async function openVisitsBySection(stallingsId: string) {
  const rows = await prisma.$queryRaw<{ SectieID: string | null; n: bigint; oldest: Date | null }[]>`
    SELECT SectieID, COUNT(*) AS n, MIN(Date_checkin) AS oldest
    FROM transacties
    WHERE FietsenstallingID = ${stallingsId} AND Date_checkout IS NULL
    GROUP BY SectieID`;
  const perSection = new Map<string, number>();
  let total = 0;
  let oldest: Date | null = null;
  for (const row of rows) {
    const n = Number(row.n);
    total += n;
    if (row.SectieID) perSection.set(row.SectieID, n);
    if (row.oldest && (!oldest || row.oldest < oldest)) oldest = row.oldest;
  }
  return { perSection, total, oldest };
}

/** Amsterdam calendar day of DATETIME rows, counted in SQL. */
async function visitsPerDay(stallingsId: string, since: string) {
  const [checkins, checkouts] = await Promise.all([
    prisma.$queryRaw<{ day: string; n: bigint }[]>`
      SELECT DATE_FORMAT(Date_checkin, '%Y-%m-%d') AS day, COUNT(*) AS n
      FROM transacties
      WHERE FietsenstallingID = ${stallingsId} AND Date_checkin >= ${since}
      GROUP BY day`,
    prisma.$queryRaw<{ day: string; n: bigint; kosten: string | null }[]>`
      SELECT DATE_FORMAT(Date_checkout, '%Y-%m-%d') AS day, COUNT(*) AS n, SUM(Stallingskosten) AS kosten
      FROM transacties
      WHERE FietsenstallingID = ${stallingsId} AND Date_checkout >= ${since}
      GROUP BY day`,
  ]);
  return {
    checkins: new Map(checkins.map((r) => [r.day, Number(r.n)])),
    checkouts: new Map(checkouts.map((r) => [r.day, { n: Number(r.n), kosten: num(r.kosten) }])),
  };
}

export async function getStallingstatusDetail(
  scope: StallingstatusScope,
  stallingsId: string,
  windowHours: VerloopWindow = 24,
): Promise<StallingstatusDetail | null> {
  const stalling = await prisma.fietsenstallingen.findFirst({
    where: { ...stallingWhereForScope(scope), StallingsID: stallingsId },
    select: {
      ID: true,
      StallingsID: true,
      Title: true,
      Plaats: true,
      SiteID: true,
      ExploitantID: true,
      BronBezettingsdata: true,
      BerekentStallingskosten: true,
      Open_ma: true, Dicht_ma: true, Open_di: true, Dicht_di: true, Open_wo: true, Dicht_wo: true,
      Open_do: true, Dicht_do: true, Open_vr: true, Dicht_vr: true, Open_za: true, Dicht_za: true,
      Open_zo: true, Dicht_zo: true,
    },
  });
  if (!stalling?.StallingsID) return null;

  const id = stalling.StallingsID;
  const w = queueWindows();
  const now = w.now;
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const days = recentDays(now, DAYS);
  const firstDayStart = moment.tz(days[days.length - 1]!, "YYYY-MM-DD", APP_TZ).toDate();
  const firstDayWall = `${days[days.length - 1]!} 00:00:00`;
  const starts = hourStarts(now, windowHours);
  const hoursFrom = starts[0]!;
  const bikepark = { bikeparkID: id };

  const [
    managed,
    payments,
    links,
    openWithoutIdMap,
    owners,
    permits,
    siteLogin,
    sections,
    tariefregels,
    managedFetched,
    checkinsFetched,
    checkoutsFetched,
    paymentsFetched,
    linksFetched,
  ] = await Promise.all([
    managedQueueStats([id], w),
    paymentQueueStats([id], w),
    bikeLinkQueueStats([id], w),
    openWithoutExternalIdCounts([id]),
    prisma.contacts.findMany({
      where: { ID: { in: [stalling.ExploitantID, stalling.SiteID].filter((v): v is string => !!v) } },
      select: { ID: true, CompanyName: true },
    }),
    prisma.fmsservice_permit.findMany({
      where: {
        OR: [
          { BikeparkID: stalling.ID },
          ...(stalling.SiteID ? [{ SiteID: stalling.SiteID, BikeparkID: null }] : []),
        ],
      },
      select: {
        Permit: true,
        BikeparkID: true,
        contacts_fmsservice_permit_OperatorIDTocontacts: { select: { CompanyName: true, UrlName: true } },
      },
    }),
    stalling.SiteID
      ? prisma.contacts.findFirst({
          where: { ID: stalling.SiteID },
          select: { CompanyName: true, UrlName: true, Password: true },
        })
      : null,
    prisma.fietsenstalling_sectie.findMany({
      where: { fietsenstallingsId: stalling.ID },
      select: { titel: true, externalId: true, capaciteit: true, isactief: true, Bezetting: true },
      orderBy: { titel: "asc" },
    }),
    prisma.tariefregels.count({ where: { stallingsID: stalling.ID } }),
    prisma.new_wachtrij_managed_transacties.findMany({
      where: { ...bikepark, dateCreated: { gte: hoursFrom } },
      select: { ID: true, externalTransactionID: true, payload: true, processed: true, dateCreated: true, processDate: true },
      orderBy: { ID: "desc" },
      take: FETCH_LIMIT,
    }),
    prisma.transacties.findMany({
      where: { FietsenstallingID: id, Date_checkin: { gte: instantToDbDateTime(hoursFrom) } },
      select: { Date_checkin: true },
      orderBy: { Date_checkin: "desc" },
      take: FETCH_LIMIT,
    }),
    prisma.transacties.findMany({
      where: { FietsenstallingID: id, Date_checkout: { gte: instantToDbDateTime(hoursFrom) } },
      select: { Date_checkout: true },
      orderBy: { Date_checkout: "desc" },
      take: FETCH_LIMIT,
    }),
    prisma.new_wachtrij_betalingen.findMany({
      where: { ...bikepark, dateCreated: { gte: hoursFrom } },
      select: { dateCreated: true },
      orderBy: { dateCreated: "desc" },
      take: FETCH_LIMIT,
    }),
    prisma.new_wachtrij_pasids.findMany({
      where: { ...bikepark, DateCreated: { gte: hoursFrom } },
      select: { DateCreated: true },
      orderBy: { DateCreated: "desc" },
      take: FETCH_LIMIT,
    }),
  ]);

  const names = new Map(owners.map((c) => [c.ID, c.CompanyName ?? c.ID]));
  const operatorId = stalling.ExploitantID || stalling.SiteID;
  const exploitant = operatorId ? names.get(operatorId) ?? operatorId : "";

  const sectionIds = sections.map((s) => s.externalId).filter((v): v is string => !!v);
  const [openState, lastReported, lastInventory] = await Promise.all([
    openVisitsBySection(id),
    Promise.all(
      sectionIds.map((sectionID) =>
        prisma.bezettingsdata.findFirst({
          where: { ...bikepark, sectionID },
          orderBy: { timestamp: "desc" },
          select: { timestamp: true, source: true, occupation: true },
        }),
      ),
    ),
    Promise.all(
      sectionIds.map((sectionID) =>
        prisma.new_wachtrij_sync.findFirst({
          where: { ...bikepark, sectionID },
          orderBy: { ID: "desc" },
          select: { dateCreated: true, processed: true },
        }),
      ),
    ),
  ]);
  const openPerSection = openState.perSection;
  const reportedBySection = new Map(sectionIds.map((sid, i) => [sid, lastReported[i] ?? null]));
  const inventoryBySection = new Map(sectionIds.map((sid, i) => [sid, lastInventory[i] ?? null]));

  const activeSections = sections.filter((s) => s.isactief && s.externalId);
  const occupationMismatch =
    stalling.BronBezettingsdata === "FMS"
      ? activeSections.filter((s) => s.Bezetting !== (openPerSection.get(s.externalId!) ?? 0)).length
      : 0;

  const hasV4Traffic = managed.newest.has(id);
  const counts: StallingStatusCounts = {
    queueErrors: (managed.errors.get(id) ?? 0) + (payments.errors.get(id) ?? 0) + (links.errors.get(id) ?? 0),
    queueWaiting: (managed.waiting.get(id) ?? 0) + (payments.waiting.get(id) ?? 0) + (links.waiting.get(id) ?? 0),
    openWithoutExternalId: openWithoutIdMap.get(id) ?? 0,
    occupationMismatch: hasV4Traffic ? occupationMismatch : 0,
  };
  const { status, reasons } = stallingStatus({ counts, hasV4Traffic, bronBezettingsdata: stalling.BronBezettingsdata });

  const managedCap = capNewest(managedFetched);
  const checkinCap = capNewest(checkinsFetched);
  const checkoutCap = capNewest(checkoutsFetched);
  const paymentCap = capNewest(paymentsFetched);
  const linkCap = capNewest(linksFetched);
  const managed24h = managedCap.rows;
  const checkins24h = checkinCap.rows;
  const checkouts24h = checkoutCap.rows;
  const payments24h = paymentCap.rows;
  const links24h = linkCap.rows;
  const truncated = [
    managedCap.truncated ? "Ontvangen berichten" : null,
    checkinCap.truncated ? "Check-ins" : null,
    checkoutCap.truncated ? "Check-outs" : null,
    paymentCap.truncated ? "Opwaarderingen" : null,
    linkCap.truncated ? "Fietskoppelingen" : null,
  ].filter((name): name is string => name != null);

  // Newest rows were kept. Walk oldest-first so the first payload per id stays the earliest one we kept.
  managed24h.reverse();
  const operatorDelays: number[] = [];
  let future = 0;
  const processingDelays: number[] = [];
  const postsPerId = new Map<string, number>();
  const firstPayloadPerId = new Map<string, Record<string, unknown> | null>();
  for (const row of managed24h) {
    const payload = parsePayload(row.payload);
    const event = payloadInstant(payload?.checkoutdate) ?? payloadInstant(payload?.checkindate);
    if (event) {
      const delay = row.dateCreated.getTime() - event.getTime();
      if (delay < -FUTURE_TOLERANCE_MS) future += 1;
      else operatorDelays.push(Math.max(0, delay));
    }
    if (row.processDate && row.processed !== 0) {
      processingDelays.push(Math.max(0, row.processDate.getTime() - row.dateCreated.getTime()));
    }
    postsPerId.set(row.externalTransactionID, (postsPerId.get(row.externalTransactionID) ?? 0) + 1);
    if (!firstPayloadPerId.has(row.externalTransactionID)) firstPayloadPerId.set(row.externalTransactionID, payload);
  }

  const series = {
    ontvangen: bucketByHour(starts, managed24h.map((r) => r.dateCreated)),
    checkins: bucketByHour(starts, checkins24h.map((r) => dbDateTimeToInstant(r.Date_checkin))),
    checkouts: bucketByHour(starts, checkouts24h.flatMap((r) => (r.Date_checkout ? [dbDateTimeToInstant(r.Date_checkout)] : []))),
    opwaarderingen: bucketByHour(starts, payments24h.map((r) => r.dateCreated)),
    koppelingen: bucketByHour(starts, links24h.map((r) => r.DateCreated)),
  };

  const [waitingCount, oldestWaiting] = await Promise.all([
    prisma.new_wachtrij_managed_transacties.count({ where: { ...bikepark, processed: 0 } }),
    prisma.new_wachtrij_managed_transacties.findFirst({
      where: { ...bikepark, processed: 0 },
      orderBy: { ID: "asc" },
      select: { dateCreated: true },
    }),
  ]);

  // Visit checks: ids first seen in the window whose first message already had a check-out
  const candidates = [...firstPayloadPerId]
    .filter(([, payload]) => payloadInstant(payload?.checkoutdate) != null)
    .map(([extId]) => extId);
  const seenBefore = candidates.length
    ? await prisma.new_wachtrij_managed_transacties.findMany({
        where: { ...bikepark, externalTransactionID: { in: candidates }, dateCreated: { lt: hoursFrom } },
        select: { externalTransactionID: true },
        distinct: ["externalTransactionID"],
      })
    : [];
  const seenBeforeIds = new Set(seenBefore.map((r) => r.externalTransactionID));
  const checkoutWithoutCheckin = candidates.filter((extId) => !seenBeforeIds.has(extId)).length;

  const monthAgoWall = instantToDbDateTime(new Date(now.getTime() - DAYS * DAY_MS));
  const weekAgoWall = instantToDbDateTime(weekAgo);
  const [
    openWithoutIdRows,
    recentManaged,
    managedErrors,
    paymentErrors,
    linkErrors,
    rejected24h,
    rejectedRows,
    lastTransactie,
    lastFinancial,
    lastProcessed,
    checkoutTotals,
    paymentTotals,
    booked,
    financialRows,
    openPayments,
    openLinks,
    managedDays,
    paymentDays,
    rejectedDays,
    perDayVisits,
  ] = await Promise.all([
    prisma.transacties.findMany({
      where: {
        FietsenstallingID: id,
        Date_checkout: null,
        OR: [{ ExternalTransactionID: null }, { ExternalTransactionID: "" }],
      },
      orderBy: { Date_checkin: "desc" },
      take: LIST_LIMIT,
      select: { ID: true, PasID: true, Date_checkin: true, SectieID: true },
    }),
    prisma.new_wachtrij_managed_transacties.findMany({
      where: bikepark,
      orderBy: { ID: "desc" },
      take: LIST_LIMIT,
      select: { ID: true, externalTransactionID: true, payload: true, processed: true, error: true, dateCreated: true },
    }),
    prisma.new_wachtrij_managed_transacties.findMany({
      where: { ...bikepark, processed: 2, dateCreated: { gte: w.errorSince } },
      select: { error: true, dateCreated: true },
      take: ROW_CAP,
    }),
    prisma.new_wachtrij_betalingen.findMany({
      where: { ...bikepark, processed: 2, dateCreated: { gte: w.errorSince } },
      select: { error: true, dateCreated: true },
      take: ROW_CAP,
    }),
    prisma.new_wachtrij_pasids.findMany({
      where: { ...bikepark, processed: 2, DateCreated: { gte: w.errorSince } },
      select: { error: true, DateCreated: true },
      take: ROW_CAP,
    }),
    prisma.webservice_log.findMany({
      where: { ...bikepark, method: REJECTED_CALL_METHOD, tijdstip: { gte: dayAgo } },
      select: { logtekst: true },
      take: ROW_CAP,
    }),
    prisma.webservice_log.findMany({
      where: { ...bikepark, method: REJECTED_CALL_METHOD },
      orderBy: { ID: "desc" },
      take: LIST_LIMIT,
      select: { tijdstip: true, logtekst: true, logtekst2: true },
    }),
    // Bounded windows: without them MySQL walks the global dateModified / transactionDate index.
    prisma.transacties.aggregate({
      where: { FietsenstallingID: id, dateModified: { gte: weekAgo } },
      _max: { dateModified: true },
    }),
    prisma.financialtransactions.aggregate({
      where: { ...bikepark, transactionDate: { gte: monthAgoWall } },
      _max: { transactionDate: true },
    }),
    prisma.new_wachtrij_managed_transacties.aggregate({ where: bikepark, _max: { processDate: true } }),
    prisma.transacties.aggregate({
      where: { FietsenstallingID: id, Date_checkout: { gte: instantToDbDateTime(weekAgo) } },
      _sum: { Stallingskosten: true, AmountPaid: true },
    }),
    prisma.new_wachtrij_betalingen.groupBy({
      by: ["processed"],
      where: { ...bikepark, dateCreated: { gte: weekAgo } },
      _sum: { amount: true },
    }),
    prisma.financialtransactions.groupBy({
      by: ["code"],
      where: { ...bikepark, transactionDate: { gte: weekAgoWall } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.financialtransactions.findMany({
      where: { ...bikepark, transactionDate: { gte: monthAgoWall } },
      orderBy: { transactionDate: "desc" },
      take: LIST_LIMIT,
      select: { transactionDate: true, code: true, amount: true, accountID: true, transactionID: true },
    }),
    prisma.new_wachtrij_betalingen.findMany({
      where: { ...bikepark, processed: { in: [0, 2] } },
      orderBy: { ID: "desc" },
      take: LIST_LIMIT,
      select: { dateCreated: true, passID: true, amount: true, processed: true, error: true },
    }),
    prisma.new_wachtrij_pasids.findMany({
      where: { ...bikepark, processed: { in: [0, 2] } },
      orderBy: { ID: "desc" },
      take: LIST_LIMIT,
      select: { DateCreated: true, passID: true, barcode: true, processed: true, error: true },
    }),
    prisma.new_wachtrij_managed_transacties.findMany({
      where: { ...bikepark, dateCreated: { gte: firstDayStart } },
      select: { dateCreated: true, processed: true },
      take: ROW_CAP,
    }),
    prisma.new_wachtrij_betalingen.findMany({
      where: { ...bikepark, dateCreated: { gte: firstDayStart } },
      select: { dateCreated: true, processed: true, amount: true },
      take: ROW_CAP,
    }),
    prisma.webservice_log.findMany({
      where: { ...bikepark, method: REJECTED_CALL_METHOD, tijdstip: { gte: firstDayStart } },
      select: { tijdstip: true },
      take: ROW_CAP,
    }),
    visitsPerDay(id, firstDayWall),
  ]);

  const recentVisits = await prisma.transacties.findMany({
    where: {
      FietsenstallingID: id,
      ExternalTransactionID: { in: [...new Set(recentManaged.map((r) => r.externalTransactionID))] },
    },
    select: { ExternalTransactionID: true, PasID: true, Date_checkin: true, Date_checkout: true, Stallingskosten: true },
  });
  const visitByExtId = new Map(recentVisits.map((v) => [v.ExternalTransactionID, v]));

  // Grouped errors
  const groups = new Map<string, ErrorGroup>();
  const addError = (queue: ErrorGroup["queue"], error: string | null, at: Date) => {
    const pattern = errorPattern(error);
    const key = `${queue}|${pattern}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { queue, pattern, example: error ?? "(geen melding)", count: 1, firstAt: at.toISOString(), lastAt: at.toISOString() });
      return;
    }
    existing.count += 1;
    if (at.toISOString() < existing.firstAt) existing.firstAt = at.toISOString();
    if (at.toISOString() > existing.lastAt) {
      existing.lastAt = at.toISOString();
      existing.example = error ?? existing.example;
    }
  };
  managedErrors.forEach((r) => addError("transacties", r.error, r.dateCreated));
  paymentErrors.forEach((r) => addError("saldo", r.error, r.dateCreated));
  linkErrors.forEach((r) => addError("koppelingen", r.error, r.DateCreated));
  const fouten = [...groups.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));

  const perStatus = new Map<number, number>();
  for (const row of rejected24h) {
    const code = rejectedStatusOf(row.logtekst);
    if (code != null) perStatus.set(code, (perStatus.get(code) ?? 0) + 1);
  }

  // Day totals
  const dayMap = new Map<string, DayTotals>(
    days.map((day) => [
      day,
      { day, ontvangen: 0, checkins: 0, checkouts: 0, fouten: 0, afgewezen: 0, opwaarderingen: 0, opwaarderingBedrag: 0, stallingskosten: 0 },
    ]),
  );
  for (const row of managedDays) {
    const totals = dayMap.get(amsterdamDay(row.dateCreated));
    if (!totals) continue;
    totals.ontvangen += 1;
    if (row.processed === 2) totals.fouten += 1;
  }
  for (const row of paymentDays) {
    const totals = dayMap.get(amsterdamDay(row.dateCreated));
    if (!totals) continue;
    totals.opwaarderingen += 1;
    totals.opwaarderingBedrag += num(row.amount);
    if (row.processed === 2) totals.fouten += 1;
  }
  for (const row of rejectedDays) {
    const totals = dayMap.get(amsterdamDay(row.tijdstip));
    if (totals) totals.afgewezen += 1;
  }
  for (const [day, totals] of dayMap) {
    totals.checkins = perDayVisits.checkins.get(day) ?? 0;
    totals.checkouts = perDayVisits.checkouts.get(day)?.n ?? 0;
    totals.stallingskosten = perDayVisits.checkouts.get(day)?.kosten ?? 0;
    totals.opwaarderingBedrag = Math.round(totals.opwaarderingBedrag * 100) / 100;
  }

  // Chain
  const lastReceived = [managed.newest.get(id), payments.newest.get(id), links.newest.get(id)]
    .filter((d): d is Date => d instanceof Date)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const newestReported = [...reportedBySection.values()]
    .map((r) => r?.timestamp)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  const totalBezetting = activeSections.reduce((sum, s) => sum + s.Bezetting, 0);
  const totalCapacity = activeSections.reduce((sum, s) => sum + (s.capaciteit ?? 0), 0);
  const totalOpen = activeSections.reduce((sum, s) => sum + (openPerSection.get(s.externalId!) ?? 0), 0);
  const paymentErrorCount = payments.errors.get(id) ?? 0;
  const managedWaitingAll = waitingCount;

  const chain: ChainStep[] = [
    {
      key: "ontvangen",
      label: "Ontvangen",
      lastAt: iso(lastReceived),
      state: lastReceived && lastReceived >= dayAgo ? "klaar" : "geen verkeer",
      detail:
        managed24h.length > 0
          ? `${managedCap.truncated ? "minstens " : ""}${managed24h.length.toLocaleString("nl-NL")} berichten in ${windowHours} uur`
          : `geen berichten in ${windowHours} uur`,
    },
    {
      key: "wachtrij",
      label: "Wachtrij",
      lastAt: iso(lastProcessed._max.processDate),
      state: counts.queueErrors > 0 ? "fout" : counts.queueWaiting > 0 ? "wacht" : "klaar",
      detail: `${managedWaitingAll} wachten, ${counts.queueErrors} fout`,
    },
    {
      key: "transactie",
      label: "Transactie",
      lastAt: iso(lastTransactie._max.dateModified),
      state: hasV4Traffic && counts.openWithoutExternalId > 0 ? "aandacht" : "klaar",
      detail: `${openState.total} open, ${counts.openWithoutExternalId} zonder externaltransactionid`,
    },
    {
      key: "bezetting",
      label: "Bezetting",
      lastAt: isoWall(newestReported),
      state: counts.occupationMismatch > 0 ? "aandacht" : "klaar",
      detail: `${totalBezetting} / ${totalCapacity} (open: ${totalOpen})`,
    },
    {
      key: "financieel",
      label: "Financieel",
      lastAt: isoWall(lastFinancial._max.transactionDate),
      state: paymentErrorCount > 0 ? "fout" : "klaar",
      detail: paymentErrorCount > 0 ? `${paymentErrorCount} betalingen in fout` : "geen fouten",
    },
  ];

  const resent = [...postsPerId.values()].filter((n) => n > 1);
  const paymentSum = (processed: number) => num(paymentTotals.find((r) => r.processed === processed)?._sum.amount);

  const logins: StallingstatusDetail["config"]["logins"] = permits.map((p) => ({
    name: p.contacts_fmsservice_permit_OperatorIDTocontacts?.CompanyName ?? "",
    login: p.contacts_fmsservice_permit_OperatorIDTocontacts?.UrlName ?? "",
    permits: p.Permit ?? "",
    scope: p.BikeparkID ? "stalling" : "gemeente",
  }));
  if (siteLogin?.Password && siteLogin.UrlName) {
    logins.push({ name: siteLogin.CompanyName ?? "", login: siteLogin.UrlName, permits: "operator", scope: "eigen login" });
  }

  return {
    stalling: {
      stallingsId: id,
      id: stalling.ID,
      siteId: stalling.SiteID,
      title: stalling.Title ?? id,
      plaats: stalling.Plaats ?? "",
      exploitant,
      status,
      reasons,
      counts,
      hasV4Traffic,
    },
    config: {
      logins,
      sections: sections.map((s) => ({
        titel: s.titel,
        externalId: s.externalId ?? "",
        capaciteit: s.capaciteit,
        actief: s.isactief,
      })),
      bronStallingskosten: stalling.BerekentStallingskosten ? "FMS" : "VeiligStallen",
      tariefregels,
      bronBezettingsdata: stalling.BronBezettingsdata,
      openingstijdenVandaag: openingHoursToday(stalling, now),
    },
    chain,
    verloop: {
      windowHours,
      rowCap: ROW_CAP,
      truncated,
      hours: starts.map((start, i) => ({
        hourStart: start.toISOString(),
        ontvangen: series.ontvangen[i]!,
        checkins: series.checkins[i]!,
        checkouts: series.checkouts[i]!,
        opwaarderingen: series.opwaarderingen[i]!,
        koppelingen: series.koppelingen[i]!,
      })),
      operatorDelay: { ...delayStats(operatorDelays), future },
      processingDelay: {
        ...delayStats(processingDelays),
        waiting: managedWaitingAll,
        oldestWaitingAt: iso(oldestWaiting?.dateCreated),
      },
    },
    fouten,
    afgewezen: {
      perStatus: [...perStatus].map(([code, count]) => ({ status: code, count })).sort((a, b) => a.status - b.status),
      rows: rejectedRows.map((r) => ({
        at: r.tijdstip.toISOString(),
        status: rejectedStatusOf(r.logtekst),
        text: r.logtekst,
        login: r.logtekst2,
      })),
    },
    transacties: {
      openWithoutExternalIdTotal: counts.openWithoutExternalId,
      openWithoutExternalId: openWithoutIdRows.map((r) => ({
        id: r.ID,
        pasId: r.PasID,
        checkin: isoWall(r.Date_checkin)!,
        sectieId: r.SectieID,
      })),
      recent: recentManaged.map((r) => {
        const visit = visitByExtId.get(r.externalTransactionID);
        const payload = parsePayload(r.payload);
        return {
          queueId: r.ID,
          receivedAt: r.dateCreated.toISOString(),
          state: queueRowState(r.processed),
          error: r.error,
          externalTransactionId: r.externalTransactionID,
          pasId: visit?.PasID ?? (typeof payload?.idcode === "string" ? payload.idcode : null),
          checkin: visit ? isoWall(visit.Date_checkin) : iso(payloadInstant(payload?.checkindate)),
          checkout: visit ? isoWall(visit.Date_checkout) : iso(payloadInstant(payload?.checkoutdate)),
          stallingskosten: visit?.Stallingskosten != null ? num(visit.Stallingskosten) : null,
        };
      }),
      checks: {
        resentIds: resent.length,
        maxPosts: resent.length ? Math.max(...resent) : postsPerId.size ? 1 : 0,
        checkoutWithoutCheckin,
        openVisits: openState.total,
        oldestOpenCheckin: isoWall(openState.oldest),
      },
    },
    bezetting: {
      sections: sections
        .filter((s) => s.externalId)
        .map((s) => {
          const open = openPerSection.get(s.externalId!) ?? 0;
          const reported = reportedBySection.get(s.externalId!);
          const inventory = inventoryBySection.get(s.externalId!);
          return {
            titel: s.titel,
            externalId: s.externalId!,
            bezetting: s.Bezetting,
            capaciteit: s.capaciteit,
            openVisits: open,
            verschil: s.Bezetting - open,
            lastReported: reported?.timestamp
              ? { at: isoWall(reported.timestamp)!, source: reported.source, occupation: reported.occupation }
              : null,
            lastInventory: inventory ? { at: inventory.dateCreated.toISOString(), state: queueRowState(inventory.processed) } : null,
          };
        }),
    },
    financieel: {
      totals: {
        stallingskosten: num(checkoutTotals._sum.Stallingskosten),
        betaaldInStalling: num(checkoutTotals._sum.AmountPaid),
        opwaarderingenOntvangen: paymentSum(1),
        opwaarderingenWacht: paymentSum(0),
        opwaarderingenFout: paymentSum(2),
        geboekt: booked
          .map((r) => ({ code: r.code ?? "(geen code)", count: r._count._all, amount: num(r._sum.amount) }))
          .sort((a, b) => a.code.localeCompare(b.code, "nl")),
      },
      transactions: financialRows.map((r) => ({
        at: isoWall(r.transactionDate) ?? "",
        code: r.code ?? "",
        amount: num(r.amount),
        accountId: r.accountID,
        transactionId: r.transactionID,
      })),
      betalingen: openPayments.map((r) => ({
        receivedAt: r.dateCreated.toISOString(),
        passId: r.passID,
        amount: num(r.amount),
        state: queueRowState(r.processed),
        error: r.error,
      })),
      koppelingen: openLinks.map((r) => ({
        receivedAt: r.DateCreated.toISOString(),
        passId: r.passID,
        barcode: r.barcode,
        state: queueRowState(r.processed),
        error: r.error,
      })),
    },
    dagtotalen: [...dayMap.values()],
  };
}
