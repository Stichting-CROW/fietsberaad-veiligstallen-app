import moment from "moment-timezone";
import type { DelayStats, QueueRowState, StallingStatus, StallingStatusCounts } from "~/types/stallingstatus";
import { APP_TZ } from "~/server/services/fms/api-datetime";

/** The queue runs about every minute; this is four missed runs. */
export const WAITING_THRESHOLD_MS = 5 * 60 * 1000;
export const ERROR_WINDOW_DAYS = 7;
/** An event this far after its arrival is a clock problem at the operator. */
export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * fout: queue errors in the window or rows waiting too long. aandacht: open visits without an external id or a
 * section whose occupation differs from its open visits, both only once the stalling has v4 traffic.
 */
export function stallingStatus(input: {
  counts: StallingStatusCounts;
  hasV4Traffic: boolean;
  bronBezettingsdata: string | null;
}): { status: StallingStatus; reasons: string[] } {
  const { counts } = input;
  const errors: string[] = [];
  const attention: string[] = [];
  if (counts.queueErrors > 0) errors.push(plural(counts.queueErrors, "wachtrijfout", "wachtrijfouten"));
  if (counts.queueWaiting > 0) errors.push(`${counts.queueWaiting} wacht langer dan 5 min`);
  if (input.hasV4Traffic && counts.openWithoutExternalId > 0) {
    attention.push(`${counts.openWithoutExternalId} open zonder externaltransactionid`);
  }
  if (input.hasV4Traffic && input.bronBezettingsdata === "FMS" && counts.occupationMismatch > 0) {
    attention.push(plural(counts.occupationMismatch, "sectie met afwijkende bezetting", "secties met afwijkende bezetting"));
  }
  const status: StallingStatus = errors.length > 0 ? "fout" : attention.length > 0 ? "aandacht" : "in orde";
  return { status, reasons: [...errors, ...attention] };
}

export const STATUS_ORDER: Record<StallingStatus, number> = { fout: 0, aandacht: 1, "in orde": 2 };

export function queueRowState(processed: number): QueueRowState {
  if (processed === 2) return "fout";
  if (processed === 1) return "verwerkt";
  return "wacht";
}

/** Same message with other passes, ids or times groups together. */
export function errorPattern(message: string | null | undefined): string {
  const text = (message ?? "").trim() || "(geen melding)";
  return text.replace(/\d+/g, "#").slice(0, 300);
}

/** Nearest-rank percentile over sorted values. */
export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export function delayStats(delaysMs: number[]): DelayStats {
  const sorted = delaysMs.map((ms) => ms / 1000).sort((a, b) => a - b);
  const round = (v: number | null) => (v == null ? null : Math.round(v));
  return {
    count: sorted.length,
    medianSec: round(percentile(sorted, 50)),
    p95Sec: round(percentile(sorted, 95)),
    maxSec: round(sorted.length ? sorted[sorted.length - 1]! : null),
  };
}

/** The 24 hour starts that end with the hour containing `now`, oldest first. */
export function hourStarts(now: Date, hours = 24): Date[] {
  const current = moment(now).tz(APP_TZ).startOf("hour");
  return Array.from({ length: hours }, (_, i) => current.clone().subtract(hours - 1 - i, "hours").toDate());
}

/** Count instants per hour start; instants outside the hours are ignored. */
export function bucketByHour(starts: Date[], instants: Date[], offsetMs = 0): number[] {
  const counts = starts.map(() => 0);
  if (starts.length === 0) return counts;
  const first = starts[0]!.getTime();
  for (const instant of instants) {
    const index = Math.floor((instant.getTime() + offsetMs - first) / 3_600_000);
    if (index >= 0 && index < counts.length) counts[index]! += 1;
  }
  return counts;
}

/** Amsterdam calendar day of an instant, YYYY-MM-DD. */
export function amsterdamDay(instant: Date): string {
  return moment(instant).tz(APP_TZ).format("YYYY-MM-DD");
}

/** The last `days` Amsterdam days ending today, newest first. */
export function recentDays(now: Date, days: number): string[] {
  const today = moment(now).tz(APP_TZ).startOf("day");
  return Array.from({ length: days }, (_, i) => today.clone().subtract(i, "days").format("YYYY-MM-DD"));
}

/** Status code at the start of a rejected-call log text ("401 POST …"). */
export function rejectedStatusOf(logtekst: string): number | null {
  const match = /^(\d{3}) /.exec(logtekst);
  return match ? Number(match[1]) : null;
}
