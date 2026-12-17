/** Stallingstatus dashboard (beheer). Times are ISO instants; the UI shows them in Europe/Amsterdam. */

export type StallingStatus = "fout" | "aandacht" | "in orde";

export type StallingStatusCounts = {
  queueErrors: number;
  queueWaiting: number;
  openWithoutExternalId: number;
  occupationMismatch: number;
};

export type StallingstatusScopeKind = "fietsberaad" | "exploitant" | "gemeente";

export type StallingstatusOverviewRow = {
  stallingsId: string;
  title: string;
  plaats: string;
  exploitant: string;
  status: StallingStatus;
  reasons: string[];
  counts: StallingStatusCounts;
  lastHour: { stalling: number; saldo: number; overig: number };
  lastMessageAt: string | null;
  hasV4Traffic: boolean;
};

export type StallingstatusOverview = {
  scope: StallingstatusScopeKind;
  exploitanten: { id: string; name: string }[];
  stallingen: StallingstatusOverviewRow[];
};

export type QueueRowState = "wacht" | "verwerkt" | "fout";

export type ChainStepState = "klaar" | "fout" | "wacht" | "aandacht" | "geen verkeer";

export type ChainStep = {
  key: "ontvangen" | "wachtrij" | "transactie" | "bezetting" | "financieel";
  label: string;
  lastAt: string | null;
  state: ChainStepState;
  detail: string;
};

export type DelayStats = {
  count: number;
  medianSec: number | null;
  p95Sec: number | null;
  maxSec: number | null;
};

/** Chart windows on the stalling status detail. 72 is three days. */
export const VERLOOP_WINDOWS = [4, 12, 24, 72] as const;
export type VerloopWindow = (typeof VERLOOP_WINDOWS)[number];

export function verloopWindow(value: unknown): VerloopWindow {
  const n = typeof value === "number" ? value : Number(value);
  return VERLOOP_WINDOWS.find((hours) => hours === n) ?? 24;
}

export type HourVolume = {
  hourStart: string;
  ontvangen: number;
  checkins: number;
  checkouts: number;
  opwaarderingen: number;
  koppelingen: number;
};

export type ErrorGroup = {
  queue: "transacties" | "saldo" | "koppelingen";
  pattern: string;
  example: string;
  count: number;
  firstAt: string;
  lastAt: string;
};

export type DayTotals = {
  day: string;
  ontvangen: number;
  checkins: number;
  checkouts: number;
  fouten: number;
  afgewezen: number;
  opwaarderingen: number;
  opwaarderingBedrag: number;
  stallingskosten: number;
};

export type StallingstatusDetail = {
  stalling: {
    stallingsId: string;
    id: string;
    siteId: string | null;
    title: string;
    plaats: string;
    exploitant: string;
    status: StallingStatus;
    reasons: string[];
    counts: StallingStatusCounts;
    hasV4Traffic: boolean;
  };
  config: {
    logins: { name: string; login: string; permits: string; scope: "stalling" | "gemeente" | "eigen login" }[];
    sections: { titel: string; externalId: string; capaciteit: number | null; actief: boolean }[];
    bronStallingskosten: "FMS" | "VeiligStallen";
    tariefregels: number;
    bronBezettingsdata: string | null;
    openingstijdenVandaag: string;
  };
  chain: ChainStep[];
  verloop: {
    windowHours: VerloopWindow;
    rowCap: number;
    /** Series that hit rowCap, so the oldest hours of the window are missing. */
    truncated: string[];
    hours: HourVolume[];
    operatorDelay: DelayStats & { future: number };
    processingDelay: DelayStats & { waiting: number; oldestWaitingAt: string | null };
  };
  fouten: ErrorGroup[];
  afgewezen: {
    perStatus: { status: number; count: number }[];
    rows: { at: string; status: number | null; text: string; login: string | null }[];
  };
  transacties: {
    openWithoutExternalIdTotal: number;
    openWithoutExternalId: { id: number; pasId: string; checkin: string; sectieId: string | null }[];
    recent: {
      queueId: number;
      receivedAt: string;
      state: QueueRowState;
      error: string | null;
      externalTransactionId: string;
      pasId: string | null;
      checkin: string | null;
      checkout: string | null;
      stallingskosten: number | null;
    }[];
    checks: {
      resentIds: number;
      maxPosts: number;
      checkoutWithoutCheckin: number;
      openVisits: number;
      oldestOpenCheckin: string | null;
    };
  };
  bezetting: {
    sections: {
      titel: string;
      externalId: string;
      bezetting: number;
      capaciteit: number | null;
      openVisits: number;
      verschil: number;
      lastReported: { at: string; source: string | null; occupation: number | null } | null;
      lastInventory: { at: string; state: QueueRowState } | null;
    }[];
  };
  financieel: {
    totals: {
      stallingskosten: number;
      betaaldInStalling: number;
      opwaarderingenOntvangen: number;
      opwaarderingenWacht: number;
      opwaarderingenFout: number;
      geboekt: { code: string; count: number; amount: number }[];
    };
    transactions: { at: string; code: string; amount: number; accountId: string | null; transactionId: number | null }[];
    betalingen: { receivedAt: string; passId: string; amount: number; state: QueueRowState; error: string | null }[];
    koppelingen: { receivedAt: string; passId: string; barcode: string; state: QueueRowState; error: string | null }[];
  };
  dagtotalen: DayTotals[];
};
