import { parseApiInstant } from "./api-datetime";
import { RejectedItemsError, throwIfRejected, type RejectedItem } from "./rejected-items";

/** Max sections in one POST …/locations/{locationid}/occupation. */
export const MAX_LOCATION_OCCUPATION_ITEMS = 100;

export type LocationOccupationItem = {
  sectionid: string;
  data: Record<string, unknown>;
};

const FORBIDDEN_KEYS = ["bikes", "managedtransactions", "managedtransaction"] as const;

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(message);
  }
  return value as Record<string, unknown>;
}

function occupationItems(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  const record = asRecord(body, "data moet een lijst van secties zijn");
  if (!Array.isArray(record.data)) {
    throw new Error("data moet een lijst van secties zijn");
  }
  return record.data;
}

function requireFiniteNumber(value: unknown, label: string): number {
  if (typeof value === "boolean" || value == null || value === "") {
    throw new Error(`${label} is verplicht`);
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new Error(`${label} is geen getal`);
  }
  return number;
}

function optionalFiniteNumber(value: unknown, label: string): void {
  if (value == null || value === "") return;
  const number = Number(value);
  if (typeof value === "boolean" || !Number.isFinite(number)) {
    throw new Error(`${label} is geen getal`);
  }
}

/**
 * Validate a whole-stalling occupation list before anything is written.
 * Unknown sections are checked separately, against the stalling, after this.
 */
export function prepareLocationOccupationBatch(body: unknown): LocationOccupationItem[] {
  const items = occupationItems(body);
  if (items.length === 0) {
    throw new Error("data moet minstens één sectie bevatten");
  }
  if (items.length > MAX_LOCATION_OCCUPATION_ITEMS) {
    throw new Error(`max ${MAX_LOCATION_OCCUPATION_ITEMS} secties per request`);
  }

  const seen = new Set<string>();
  const prepared: LocationOccupationItem[] = [];
  const rejected: RejectedItem[] = [];

  items.forEach((item, index) => {
    const position = index + 1;
    let sectionid: string | null = null;
    try {
      const raw = asRecord(item, "elk item moet een object zijn");
      sectionid = String(raw.sectionid ?? raw.sectionID ?? "").trim() || null;
      for (const key of FORBIDDEN_KEYS) {
        if (raw[key] != null) {
          throw new Error(
            "bikes en managedtransactions horen bij de aanroep per sectie, niet bij de lijst voor de hele stalling"
          );
        }
      }
      if (!sectionid) throw new Error("sectionid is verplicht");
      if (seen.has(sectionid)) throw new Error(`sectie ${sectionid} komt twee keer voor`);
      seen.add(sectionid);

      if (raw.occupation == null || raw.occupation === "") throw new Error("occupation is verplicht");
      const occupation = requireFiniteNumber(raw.occupation, "occupation");
      optionalFiniteNumber(raw.capacity, "capacity");
      optionalFiniteNumber(raw.checkins, "checkins");
      optionalFiniteNumber(raw.checkouts, "checkouts");

      if (raw.intervalinminutes != null && raw.intervalinminutes !== "") {
        const interval = requireFiniteNumber(raw.intervalinminutes, "intervalinminutes");
        if (!Number.isInteger(interval) || interval < 1) {
          throw new Error("intervalinminutes moet een geheel getal vanaf 1 zijn");
        }
      }

      if (raw.transactiondate != null && String(raw.transactiondate).trim() !== "") {
        try {
          parseApiInstant(raw.transactiondate);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`transactiondate: ${reason}`);
        }
      }

      const data: Record<string, unknown> = { ...raw, occupation };
      delete data.sectionid;
      delete data.sectionID;
      prepared.push({ sectionid, data });
    } catch (error) {
      rejected.push({
        index: position,
        id: sectionid,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  throwIfRejected("Sectie", rejected);
  return prepared;
}

/** Sections in the request that do not belong to this stalling. Non-empty means write nothing. */
export function unknownSectionIds(requested: string[], known: Iterable<string>): string[] {
  const knownSet = new Set(known);
  return requested.filter((sectionid) => !knownSet.has(sectionid));
}

/**
 * Validate a whole-stalling occupation list and that every section belongs to this stalling.
 * Two or more known sections stay in request order. Nothing is written here.
 */
export function resolveLocationOccupationForStalling(
  locationid: string,
  body: unknown,
  knownSectionIds: Iterable<string>
): LocationOccupationItem[] {
  const prepared = prepareLocationOccupationBatch(body);
  const missing = unknownSectionIds(
    prepared.map((item) => item.sectionid),
    knownSectionIds
  );
  if (missing.length > 0) {
    throw new RejectedItemsError(
      "Sectie",
      missing.map((sectionid) => ({
        index: prepared.findIndex((item) => item.sectionid === sectionid) + 1,
        id: sectionid,
        message: `onbekend voor stalling ${locationid}`,
      }))
    );
  }
  return prepared;
}
