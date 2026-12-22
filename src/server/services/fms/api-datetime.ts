import moment from "moment-timezone";

/**
 * API datetimes are absolute instants (`Z` or `±HH:MM`).
 * MySQL DATETIME columns keep the Europe/Amsterdam wall clock in their digits.
 * Prisma maps those digits onto the UTC components of a Date.
 */

export const APP_TZ = "Europe/Amsterdam";

const ZONED = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})$/i;

export function parseApiInstant(value: unknown): Date {
  const raw = String(value ?? "").trim();
  if (!ZONED.test(raw)) {
    throw new Error("Tijdstip moet eindigen op Z of een offset ±UU:MM");
  }
  const instant = new Date(raw);
  if (Number.isNaN(instant.getTime())) {
    throw new Error("Ongeldig tijdstip");
  }
  return instant;
}

/** Absent value means "now". A present value must carry Z or an offset. */
export function parseApiInstantOrNow(value: unknown): Date {
  if (value == null || String(value).trim() === "") return new Date();
  return parseApiInstant(value);
}

/** Bike registration and balance top-up require the client's own timestamp. */
export function parseRequiredApiInstant(value: unknown): Date {
  if (value == null || String(value).trim() === "") {
    throw new Error("transactiondate is verplicht");
  }
  return parseApiInstant(value);
}

/** DATETIME and TIMESTAMP(0) keep whole seconds and MySQL rounds fractions, so cut them off first. */
export function wholeSecond(instant: Date): Date {
  return new Date(Math.floor(instant.getTime() / 1000) * 1000);
}

/** Amsterdam wall-clock digits, stored as the UTC components Prisma writes to DATETIME. */
export function instantToDbDateTime(instant: Date): Date {
  const wall = moment(instant).tz(APP_TZ);
  return new Date(Date.UTC(wall.year(), wall.month(), wall.date(), wall.hour(), wall.minute(), wall.second()));
}

/** Read DATETIME digits (UTC components) as an Amsterdam wall clock and return the instant. */
export function dbDateTimeToInstant(stored: Date): Date {
  const pad = (n: number) => String(n).padStart(2, "0");
  const wall = `${stored.getUTCFullYear()}-${pad(stored.getUTCMonth() + 1)}-${pad(stored.getUTCDate())}T${pad(stored.getUTCHours())}:${pad(stored.getUTCMinutes())}:${pad(stored.getUTCSeconds())}`;
  const parsed = moment.tz(wall, "YYYY-MM-DDTHH:mm:ss", APP_TZ);
  if (!parsed.isValid()) throw new Error("Ongeldig tijdstip in de database");
  return parsed.toDate();
}

/** DATETIME column → UTC `Z` on the wire. */
export function formatApiInstant(stored: Date): string {
  return dbDateTimeToInstant(stored).toISOString();
}

/** DATETIME column → Amsterdam clock with its offset, so the civil date stays put. */
export function formatApiOffset(stored: Date): string {
  return moment(dbDateTimeToInstant(stored)).tz(APP_TZ).format("YYYY-MM-DDTHH:mm:ssZ");
}
