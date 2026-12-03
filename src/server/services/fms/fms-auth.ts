import { prisma } from "~/server/db";
import { expandPermitString } from "~/types/fms-permit-types";

export type FmsAuthResult =
  | { ok: true; urlName: string; permits: string[] }
  | { ok: false; status: 401 };

/**
 * Parse HTTP Basic Auth from request.
 * Returns { username, password } or null if no/invalid auth header.
 */
export function parseBasicAuth(authHeader: string | undefined): { username: string; password: string } | null {
  if (!authHeader || !authHeader.startsWith("Basic ")) return null;
  try {
    const base64 = authHeader.slice(6);
    const decoded = Buffer.from(base64, "base64").toString("utf-8");
    const colon = decoded.indexOf(":");
    if (colon < 0) return null;
    return {
      username: decoded.slice(0, colon),
      password: decoded.slice(colon + 1),
    };
  } catch {
    return null;
  }
}

/**
 * Validate FMS credentials against fmsservice_permit and contacts.
 * Returns permits for the given bikeparkID if valid.
 * Admin user (urlName = 'admin') has full access.
 */
export async function validateFmsAuth(
  username: string,
  password: string,
  bikeparkID?: string
): Promise<FmsAuthResult> {
  if (!username || !password) return { ok: false, status: 401 };

  if (username === "admin") {
    const adminContact = await prisma.contacts.findFirst({
      where: { UrlName: "admin", ItemType: "admin" },
    });
    if (adminContact?.Password === password) {
      return { ok: true, urlName: username, permits: ["operator", "admin"] };
    }
    return { ok: false, status: 401 };
  }

  const contact = await prisma.contacts.findFirst({
    where: {
      UrlName: username,
      Password: password,
      OR: [
        { ItemType: "dataprovider" },
        { ItemType: "organizations" },
      ],
    },
    select: { ID: true },
  });
  if (!contact) return { ok: false, status: 401 };

  const permits = await prisma.$queryRawUnsafe<
    { permit: string; bikeparkID: string | null }[]
  >(
    `SELECT p.Permit as permit, f.StallingsID as bikeparkID
     FROM fmsservice_permit p
     INNER JOIN fietsenstallingen f ON f.ID = p.BikeparkID
     WHERE p.OperatorID = ?
     AND LENGTH(COALESCE(p.Permit,'')) > 0
     AND p.BikeparkID IS NOT NULL
     UNION
     SELECT p.Permit as permit, f.StallingsID as bikeparkID
     FROM fmsservice_permit p
     INNER JOIN contacts gemeente ON p.SiteID = gemeente.ID
     INNER JOIN fietsenstallingen f ON f.SiteID = gemeente.ID
     WHERE p.OperatorID = ? AND p.BikeparkID IS NULL
     AND LENGTH(COALESCE(p.Permit,'')) > 0
     UNION
     SELECT 'operator' as permit, f.StallingsID as bikeparkID
     FROM contacts c
     INNER JOIN fietsenstallingen f ON f.SiteID = c.ID
     WHERE c.ID = ? AND LENGTH(COALESCE(c.Password,'')) > 0`,
    contact.ID,
    contact.ID,
    contact.ID
  );

  const scoped = permitsForBikepark(permits, bikeparkID);
  if (!scoped) return { ok: false, status: 401 };

  return {
    ok: true,
    urlName: username,
    permits: scoped,
  };
}

/**
 * Permits that apply to one stalling. A gemeente-wide permit arrives as one row per stalling
 * of that gemeente. Without a bikeparkID every row counts. Null means no access.
 */
export function permitsForBikepark(
  rows: { permit: string | null; bikeparkID: string | null }[],
  bikeparkID?: string
): string[] | null {
  const applicable = bikeparkID ? rows.filter((row) => row.bikeparkID === bikeparkID) : rows;
  if (applicable.length === 0) return null;
  const permitSet = new Set<string>();
  for (const row of applicable) {
    for (const part of expandPermitString(row.permit)) {
      permitSet.add(part);
    }
  }
  return Array.from(permitSet);
}

export function hasPermit(permits: string[], required: string): boolean {
  if (permits.includes("admin")) return true;
  return permits.some((p) => p.toLowerCase() === required.toLowerCase());
}

/** ColdFusion checkRights with comma-separated permits (any match). */
export function hasAnyPermit(permits: string[], required: string): boolean {
  if (permits.includes("admin")) return true;
  const parts = required.split(",").map((s) => s.trim()).filter(Boolean);
  return parts.some((part) => hasPermit(permits, part));
}
