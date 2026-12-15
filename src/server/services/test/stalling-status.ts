import { prisma } from "~/server/db";
import { serializeDbDateTime } from "~/utils/datetime-nl";

export const STALLING_STATUS_SCOPE_ALL = "alle stallingen";
export const STALLING_STATUS_SCOPE_ONE = "alleen deze stalling";

export type StallingStatusOperatorScope = typeof STALLING_STATUS_SCOPE_ALL | typeof STALLING_STATUS_SCOPE_ONE;

export type StallingStatusOperator = {
  name: string;
  scope: StallingStatusOperatorScope;
};

export type StallingStatusRow = {
  stallingId: string;
  stallingsId: string | null;
  dataOwnerName: string;
  title: string;
  lastParking: string | null;
  parkingCount: number;
  lastFinancial: string | null;
  activeSubscriptions: number;
  operators: StallingStatusOperator[];
};

export const STALLING_STATUS_TYPE_ALL = "all";
export const STALLING_STATUS_TYPE_DEFAULT = "bewaakt";

export type StallingStatusReport = {
  generatedAt: string;
  stallingType: string;
  stallingTypeLabel: string;
  rows: StallingStatusRow[];
};

export type StallingStatusType = {
  id: string | null;
  label: string;
};

export type StallingStatusStalling = {
  id: string;
  stallingsId: string | null;
  title: string | null;
  siteId: string | null;
  dataOwnerName: string | null;
};

export type StallingStatusPermit = {
  operatorId: string | null;
  operatorName: string | null;
  siteId: string | null;
  bikeparkId: string | null;
  permit: string | null;
};

function laterDate(left: Date | undefined, right: Date | undefined): Date | null {
  if (!left) return right ?? null;
  if (!right) return left;
  return left.getTime() >= right.getTime() ? left : right;
}

function ownerLabel(name: string | null, siteId: string | null): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  if (siteId) return siteId;
  return "(geen data-eigenaar)";
}

function stallingTitle(stalling: StallingStatusStalling): string {
  const title = stalling.title?.trim();
  if (title) return title;
  return stalling.stallingsId ?? stalling.id;
}

function operatorLabel(permit: StallingStatusPermit): string {
  const name = permit.operatorName?.trim();
  if (name) return name;
  return permit.operatorId?.trim() || "(onbekende operator)";
}

export function assembleStallingStatusRows(input: {
  stallingen: StallingStatusStalling[];
  parkingByStallingId: Map<string, Date>;
  parkingByStallingsId: Map<string, Date>;
  parkingCountByStallingId: Map<string, number>;
  financialByStallingsId: Map<string, Date>;
  activeSubscriptionsByStallingsId: Map<string, number>;
  permits: StallingStatusPermit[];
}): StallingStatusRow[] {
  const activePermits = input.permits.filter((permit) => (permit.permit ?? "").trim().length > 0);
  const allSitePermits = new Map<string, StallingStatusPermit[]>();
  const oneStallingPermits = new Map<string, StallingStatusPermit[]>();
  for (const permit of activePermits) {
    if (!permit.bikeparkId) {
      if (!permit.siteId) continue;
      const list = allSitePermits.get(permit.siteId) ?? [];
      list.push(permit);
      allSitePermits.set(permit.siteId, list);
      continue;
    }
    const list = oneStallingPermits.get(permit.bikeparkId) ?? [];
    list.push(permit);
    oneStallingPermits.set(permit.bikeparkId, list);
  }

  const rows = input.stallingen.map((stalling) => {
    const parking = laterDate(
      input.parkingByStallingId.get(stalling.id),
      stalling.stallingsId ? input.parkingByStallingsId.get(stalling.stallingsId) : undefined
    );
    const financial = stalling.stallingsId
      ? input.financialByStallingsId.get(stalling.stallingsId) ?? null
      : null;

    const seen = new Set<string>();
    const operators: StallingStatusOperator[] = [];
    const add = (permit: StallingStatusPermit, scope: StallingStatusOperatorScope) => {
      const name = operatorLabel(permit);
      const key = `${permit.operatorId ?? name}|${scope}`;
      if (seen.has(key)) return;
      seen.add(key);
      operators.push({ name, scope });
    };
    for (const permit of stalling.siteId ? allSitePermits.get(stalling.siteId) ?? [] : []) {
      add(permit, STALLING_STATUS_SCOPE_ALL);
    }
    for (const permit of oneStallingPermits.get(stalling.id) ?? []) {
      add(permit, STALLING_STATUS_SCOPE_ONE);
    }
    operators.sort((a, b) => a.name.localeCompare(b.name, "nl") || a.scope.localeCompare(b.scope, "nl"));

    return {
      stallingId: stalling.id,
      stallingsId: stalling.stallingsId,
      dataOwnerName: ownerLabel(stalling.dataOwnerName, stalling.siteId),
      title: stallingTitle(stalling),
      lastParking: serializeDbDateTime(parking),
      parkingCount: input.parkingCountByStallingId.get(stalling.id) ?? 0,
      lastFinancial: serializeDbDateTime(financial),
      activeSubscriptions: stalling.stallingsId
        ? input.activeSubscriptionsByStallingsId.get(stalling.stallingsId) ?? 0
        : 0,
      operators,
    };
  });

  rows.sort(
    (a, b) =>
      a.dataOwnerName.localeCompare(b.dataOwnerName, "nl") || a.title.localeCompare(b.title, "nl")
  );
  return rows;
}

function asDbDate(value: Date | string | null): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6])));
}

function latestMoment(values: Array<Date | string | null | undefined>): Date | null {
  let best: Date | null = null;
  for (const value of values) {
    const date = asDbDate(value ?? null);
    if (!date) continue;
    if (!best || date.getTime() > best.getTime()) best = date;
  }
  return best;
}

function toCount(value: bigint | number | string | null | undefined): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return 0;
}

type VisitAggregate = {
  stallingKey: string | null;
  checkin: Date | string | null;
  checkout: Date | string | null;
  n: bigint | number | string | null;
};

/** Bound IN list. Placeholders stay in the SQL string so the Next server receives every id. */
async function queryIn<T>(sql: string, ids: string[]): Promise<T[]> {
  if (ids.length === 0) return [];
  const statement = sql.replace("IN (?)", `IN (${ids.map(() => "?").join(",")})`);
  return prisma.$queryRawUnsafe<T[]>(statement, ...ids);
}

/** One grouped pass. FietsenstallingID is indexed. Values may be the stalling UUID or its StallingsID. */
async function loadLiveParking(ids: string[]): Promise<VisitAggregate[]> {
  return queryIn<VisitAggregate>(
    `SELECT FietsenstallingID AS stallingKey,
            MAX(Date_checkin) AS checkin,
            MAX(Date_checkout) AS checkout,
            COUNT(*) AS n
     FROM transacties
     WHERE FietsenstallingID IN (?)
     GROUP BY FietsenstallingID`,
    ids,
  );
}

/** One grouped pass. locationid is indexed. */
async function loadArchiveParking(stallingsIds: string[]): Promise<VisitAggregate[]> {
  return queryIn<VisitAggregate>(
    `SELECT locationid AS stallingKey,
            MAX(checkindate) AS checkin,
            MAX(checkoutdate) AS checkout,
            COUNT(*) AS n
     FROM transacties_archief
     WHERE locationid IN (?)
     GROUP BY locationid`,
    stallingsIds,
  );
}

/**
 * One grouped pass. bikeparkID has no index, so this scans the ledger once
 * for the whole selection instead of once per stalling.
 */
async function loadFinancial(stallingsIds: string[]): Promise<Map<string, Date>> {
  const map = new Map<string, Date>();
  const rows = await queryIn<{ stallingKey: string | null; lastAt: Date | string | null }>(
    `SELECT bikeparkID AS stallingKey, MAX(transactionDate) AS lastAt
     FROM financialtransactions
     WHERE bikeparkID IN (?)
     GROUP BY bikeparkID`,
    stallingsIds,
  );
  for (const row of rows) {
    const stallingsId = row.stallingKey?.trim();
    const lastAt = asDbDate(row.lastAt);
    if (stallingsId && lastAt) map.set(stallingsId, lastAt);
  }
  return map;
}

/**
 * A current abonnement: paid, active, type abonnement, and not yet expired.
 * bikeparkID is the stalling's StallingsID.
 */
async function loadActiveSubscriptions(stallingsIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const ids = [...new Set(stallingsIds.map((id) => id.trim()).filter((id) => id.length > 0))];
  if (ids.length === 0) return map;
  const grouped = await prisma.abonnementen.groupBy({
    by: ["bikeparkID"],
    where: {
      bikeparkID: { in: ids },
      isActief: true,
      isBetaald: true,
      type: "abonnement",
      afloopdatum: { gte: new Date() },
    },
    _count: { ID: true },
  });
  for (const row of grouped) {
    const stallingsId = row.bikeparkID?.trim();
    if (!stallingsId) continue;
    map.set(stallingsId, row._count.ID);
  }
  return map;
}

/** `all` is every stalling. Any other value is fietsenstallingen.Type. */
export async function resolveStallingStatusType(value: string | undefined): Promise<StallingStatusType | { error: string }> {
  const raw = (value ?? STALLING_STATUS_TYPE_DEFAULT).trim();
  if (raw.toLowerCase() === STALLING_STATUS_TYPE_ALL || raw.toLowerCase() === "alle") {
    return { id: null, label: "Alle" };
  }
  const row = await prisma.fietsenstallingtypen.findUnique({
    where: { id: raw },
    select: { id: true, name: true },
  });
  if (!row) return { error: "Onbekend stallingtype" };
  return { id: row.id, label: row.name?.trim() || row.id };
}

function stallingStatusRowHasActivity(row: StallingStatusRow): boolean {
  return row.parkingCount > 0 || row.lastParking != null || row.lastFinancial != null || row.activeSubscriptions > 0;
}

export async function loadStallingStatus(stallingType: StallingStatusType): Promise<StallingStatusReport> {
  const stallingen = await prisma.fietsenstallingen.findMany({
    where: stallingType.id ? { Type: stallingType.id } : {},
    select: {
      ID: true,
      StallingsID: true,
      Title: true,
      SiteID: true,
      contacts_fietsenstallingen_SiteIDTocontacts: { select: { CompanyName: true } },
    },
  });
  if (stallingen.length === 0) {
    return {
      generatedAt: new Date().toISOString(),
      stallingType: stallingType.id ?? STALLING_STATUS_TYPE_ALL,
      stallingTypeLabel: stallingType.label,
      rows: [],
    };
  }

  const ids = stallingen.map((stalling) => stalling.ID);
  const siteIds = [
    ...new Set(stallingen.map((stalling) => stalling.SiteID).filter((id): id is string => Boolean(id))),
  ];
  const stallingsIds = [
    ...new Set(
      stallingen
        .map((stalling) => stalling.StallingsID?.trim())
        .filter((id): id is string => Boolean(id))
    ),
  ];

  const uuidSet = new Set(ids);
  const shortIds = stallingsIds.filter((id) => !uuidSet.has(id));
  const [liveByUuid, liveByShortId, archiveParking, financialByStallingsId, activeSubscriptionsByStallingsId, permits] =
    await Promise.all([
    loadLiveParking(ids),
    loadLiveParking(shortIds),
    loadArchiveParking(stallingsIds),
    loadFinancial(stallingsIds),
    loadActiveSubscriptions(stallingsIds),
    ids.length === 0
      ? Promise.resolve([])
      : prisma.fmsservice_permit.findMany({
          where: {
            OR: [
              { BikeparkID: { in: ids } },
              ...(siteIds.length > 0 ? [{ BikeparkID: null, SiteID: { in: siteIds } }] : []),
            ],
          },
          select: {
            OperatorID: true,
            SiteID: true,
            BikeparkID: true,
            Permit: true,
            contacts_fmsservice_permit_OperatorIDTocontacts: { select: { CompanyName: true } },
          },
        }),
  ]);

  const shortToUuid = new Map<string, string>();
  for (const stalling of stallingen) {
    const shortId = stalling.StallingsID?.trim();
    if (shortId) shortToUuid.set(shortId, stalling.ID);
  }
  const parkingByStallingId = new Map<string, Date>();
  const parkingCountByStallingId = new Map<string, number>();
  const addLive = (stallingId: string, row: VisitAggregate) => {
    const lastParking = latestMoment([row.checkin, row.checkout]);
    const combined = laterDate(parkingByStallingId.get(stallingId), lastParking ?? undefined);
    if (combined) parkingByStallingId.set(stallingId, combined);
    parkingCountByStallingId.set(stallingId, (parkingCountByStallingId.get(stallingId) ?? 0) + toCount(row.n));
  };
  for (const row of liveByUuid) {
    const stallingId = row.stallingKey?.trim();
    if (stallingId) addLive(stallingId, row);
  }
  for (const row of liveByShortId) {
    const stallingId = row.stallingKey ? shortToUuid.get(row.stallingKey.trim()) : undefined;
    if (stallingId) addLive(stallingId, row);
  }
  const archiveByStallingsId = new Map<string, { lastParking: Date | null; count: number }>();
  for (const row of archiveParking) {
    const stallingsId = row.stallingKey?.trim();
    if (!stallingsId) continue;
    archiveByStallingsId.set(stallingsId, {
      lastParking: latestMoment([row.checkin, row.checkout]),
      count: toCount(row.n),
    });
  }
  for (const stalling of stallingen) {
    const archived = stalling.StallingsID ? archiveByStallingsId.get(stalling.StallingsID.trim()) : undefined;
    if (!archived) continue;
    parkingCountByStallingId.set(stalling.ID, (parkingCountByStallingId.get(stalling.ID) ?? 0) + archived.count);
    const lastParking = laterDate(parkingByStallingId.get(stalling.ID), archived.lastParking ?? undefined);
    if (lastParking) parkingByStallingId.set(stalling.ID, lastParking);
  }
  const parkingByStallingsId = new Map<string, Date>();

  const rows = assembleStallingStatusRows({
    stallingen: stallingen.map((stalling) => ({
      id: stalling.ID,
      stallingsId: stalling.StallingsID?.trim() || null,
      title: stalling.Title,
      siteId: stalling.SiteID,
      dataOwnerName: stalling.contacts_fietsenstallingen_SiteIDTocontacts?.CompanyName ?? null,
    })),
    parkingByStallingId,
    parkingByStallingsId,
    parkingCountByStallingId,
    financialByStallingsId,
    activeSubscriptionsByStallingsId,
    permits: permits.map((permit) => ({
      operatorId: permit.OperatorID,
      operatorName: permit.contacts_fmsservice_permit_OperatorIDTocontacts?.CompanyName ?? null,
      siteId: permit.SiteID,
      bikeparkId: permit.BikeparkID,
      permit: permit.Permit,
    })),
  }).filter(stallingStatusRowHasActivity);

  return {
    generatedAt: new Date().toISOString(),
    stallingType: stallingType.id ?? STALLING_STATUS_TYPE_ALL,
    stallingTypeLabel: stallingType.label,
    rows,
  };
}
