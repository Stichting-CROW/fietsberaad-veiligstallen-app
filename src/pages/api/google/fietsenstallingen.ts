import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "~/server/db";
import { parseStreetParts } from "~/utils/address";
import { parseLatLng } from "~/utils/map/coordinates";
import { titleToSlug } from "~/utils/slug";
import {
  ALLOWED_STALLINGTYPE_NAMES_GOOGLE,
  getDatakwaliteitControleCutoffDate,
} from "~/pages/api/stalling-export-types";

type GooglePoiRow = {
  ID: string;
  NAME: string;
  TYPE: string;
  LAT: string;
  LON: string;
  FULL_AD: string;
  ST_NUM: string;
  ST_NAME: string;
  CITY: string;
  STATE: string;
  ZIP: string;
  PHONE: string;
  WEBSITE: string;
  MON: string;
  TUES: string;
  WED: string;
  THURS: string;
  FRI: string;
  SAT: string;
  SUN: string;
  AP_LAT: string;
  AP_LON: string;
  ATTR: string;
  CAPACITY_TOTAL: string;
  CAPACITY_PER_VEHICLE_TYPE: string;
  SERVICES: string;
  TARIFFS: string;
  GUARDED: string;
  OPERATOR: string;
};

const GOOGLE_POI_HEADERS: (keyof GooglePoiRow)[] = [
  "ID", "NAME", "TYPE", "LAT", "LON", "FULL_AD", "ST_NUM", "ST_NAME", "CITY", "STATE", "ZIP",
  "PHONE", "WEBSITE", "MON", "TUES", "WED", "THURS", "FRI", "SAT", "SUN", "AP_LAT", "AP_LON", "ATTR",
  "CAPACITY_TOTAL", "CAPACITY_PER_VEHICLE_TYPE", "SERVICES", "TARIFFS", "GUARDED", "OPERATOR",
];

const escapeCsvField = (value: unknown): string => {
  if (value === null || value === undefined) return "\"\"";
  const str = String(value);
  return `"${str.replace(/"/g, "\"\"")}"`;
};

const formatTimeRange = (open: Date | null, close: Date | null): string => {
  if (!open || !close) return "";
  const openDate = new Date(open);
  const closeDate = new Date(close);
  if (isNaN(openDate.getTime()) || isNaN(closeDate.getTime())) return "";

  const hhmm = (d: Date) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return `${hhmm(openDate)}-${hhmm(closeDate)}`;
};

const normalizeGoogleType = (internalType: string | null): string => {
  const t = (internalType ?? "").toLowerCase().trim();
  switch (t) {
    case "bewaakt":
    case "fietskluizen":
    case "buurtstalling":
    case "fietstrommel":
      return "bicycle_parking";
    default:
      return "bicycle_parking";
  }
};

const aggregateCapacityByVehicleType = (
  sections: Array<{
    secties_fietstype: Array<{
      Toegestaan: boolean | null;
      Capaciteit: number | null;
      fietstype: { Name: string | null } | null;
    }>;
  }>
): { total: number; byType: string } => {
  const totalsByType = new Map<string, number>();
  let total = 0;

  for (const section of sections) {
    for (const vehicleType of section.secties_fietstype) {
      if (!vehicleType.Toegestaan) continue;
      const cap = vehicleType.Capaciteit ?? 0;
      if (cap <= 0) continue;
      const typeName = (vehicleType.fietstype?.Name ?? "Unknown").trim() || "Unknown";
      totalsByType.set(typeName, (totalsByType.get(typeName) ?? 0) + cap);
      total += cap;
    }
  }

  const byType = [...totalsByType.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, cap]) => `${name}:${cap}`)
    .join("; ");

  return { total, byType };
};

const deriveGuarded = (stallingTypeName: string | null | undefined): string => {
  if (!stallingTypeName) return "";
  return stallingTypeName.toLowerCase().includes("onbewaakt") ? "no" : "yes";
};

/** Public site origin for stalling links in the feed. The Next.js site is served on beta, not veiligstallen.nl. */
const getPublicSiteOrigin = (req: NextApiRequest): string => {
  const forwardedHost = req.headers["x-forwarded-host"];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ?? req.headers.host ?? "";
  const normalizedHost = host.toLowerCase();

  if (normalizedHost.includes("localhost")) return "http://localhost:3000";
  if (normalizedHost.includes("azurewebsites.net")) return "https://vstfb-eu-acc-app01.azurewebsites.net";
  return "https://beta.veiligstallen.nl";
};

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  if (req.query.format !== "google_poi") {
    res.status(400).json({
      error: "Unsupported format. Use ?format=google_poi",
    });
    return;
  }

  try {
    const baseUrl = getPublicSiteOrigin(req);
    const tariefcodes = await prisma.tariefcodes.findMany({
      select: {
        ID: true,
        Omschrijving: true,
      },
    });
    const tariefcodeMap = new Map<number, string>(
      tariefcodes.map((t) => [t.ID, t.Omschrijving ?? ""])
    );

    const controleCutoff = getDatakwaliteitControleCutoffDate();

    const parkings = await prisma.fietsenstallingen.findMany({
      where: {
        Coordinaten: { not: null },
        Status: "1",
        fietsenstalling_type: {
          is: {
            name: {
              in: [...ALLOWED_STALLINGTYPE_NAMES_GOOGLE],
            },
          },
        },
        contacts_fietsenstallingen_SiteIDTocontacts: {
          is: {
            ShareGoogleMaps: true,
            contacts_datakwaliteitcontroles: {
              some: {
                createdAt: { gte: controleCutoff },
              },
            },
          },
        },
        NOT: [
          { Coordinaten: "" },
          { Title: { contains: "Systeemstalling" } },
        ],
      },
      select: {
        ID: true,
        StallingsID: true,
        Title: true,
        Type: true,
        Coordinaten: true,
        Location: true,
        Postcode: true,
        Plaats: true,
        Url: true,
        Open_ma: true,
        Dicht_ma: true,
        Open_di: true,
        Dicht_di: true,
        Open_wo: true,
        Dicht_wo: true,
        Open_do: true,
        Dicht_do: true,
        Open_vr: true,
        Dicht_vr: true,
        Open_za: true,
        Dicht_za: true,
        Open_zo: true,
        Dicht_zo: true,
        contacts_fietsenstallingen_SiteIDTocontacts: {
          select: {
            UrlName: true,
          },
        },
        contacts_fietsenstallingen_ExploitantIDTocontacts: {
          select: {
            CompanyName: true,
          },
        },
        fietsenstalling_type: {
          select: {
            name: true,
          },
        },
        OmschrijvingTarieven: true,
        Tariefcode: true,
        Capacity: true,
        ExtraServices: true,
        fietsenstallingen_services: {
          select: {
            services: {
              select: {
                Name: true,
              },
            },
          },
        },
        fietsenstalling_secties: {
          select: {
            secties_fietstype: {
              select: {
                Toegestaan: true,
                Capaciteit: true,
                fietstype: {
                  select: {
                    Name: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [
        { Plaats: "asc" },
        { Title: "asc" },
      ],
    });

    const rows: string[] = [];
    rows.push(GOOGLE_POI_HEADERS.map(escapeCsvField).join(","));

    for (const parking of parkings) {
      const latlng = parseLatLng(parking.Coordinaten);
      if (latlng === undefined || !parking.ID || !parking.Title) continue;
      const coords = {
        lat: latlng.lat.toFixed(6),
        lon: latlng.lng.toFixed(6),
      };

      const { streetName, streetNumber } = parseStreetParts(parking.Location);
      const fullAddress = [parking.Location, `${parking.Postcode ?? ""} ${parking.Plaats ?? ""}`.trim(), "Netherlands"]
        .filter((part) => !!part && String(part).trim().length > 0)
        .join(", ");

      const municipalityUrl = parking.contacts_fietsenstallingen_SiteIDTocontacts?.UrlName;
      const titleSlug = titleToSlug(parking.Title);
      const generatedVsUrl = municipalityUrl
        ? `${baseUrl}/${municipalityUrl}?name=${titleSlug}&stallingid=${parking.ID}`
        : `${baseUrl}/?name=${titleSlug}&stallingid=${parking.ID}`;

      const sectionCapacity = aggregateCapacityByVehicleType(parking.fietsenstalling_secties);
      const totalCapacity = sectionCapacity.total > 0
        ? sectionCapacity.total
        : (parking.Capacity ?? 0);

      const servicesFromRelation = parking.fietsenstallingen_services
        .map((s) => s.services.Name.trim())
        .filter((name) => name.length > 0);
      const extraServices = (parking.ExtraServices ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const allServices = [...new Set([...servicesFromRelation, ...extraServices])].join("; ");

      const tariffs = parking.Tariefcode !== null
        ? (tariefcodeMap.get(parking.Tariefcode)?.trim() ?? "")
        : "";

      const row: GooglePoiRow = {
        ID: parking.ID,
        NAME: parking.Title,
        TYPE: normalizeGoogleType(parking.Type),
        LAT: coords.lat,
        LON: coords.lon,
        FULL_AD: fullAddress,
        ST_NUM: streetNumber,
        ST_NAME: streetName,
        CITY: parking.Plaats ?? "",
        STATE: "",
        ZIP: parking.Postcode ?? "",
        PHONE: "",
        WEBSITE: parking.Url || generatedVsUrl,
        MON: formatTimeRange(parking.Open_ma, parking.Dicht_ma),
        TUES: formatTimeRange(parking.Open_di, parking.Dicht_di),
        WED: formatTimeRange(parking.Open_wo, parking.Dicht_wo),
        THURS: formatTimeRange(parking.Open_do, parking.Dicht_do),
        FRI: formatTimeRange(parking.Open_vr, parking.Dicht_vr),
        SAT: formatTimeRange(parking.Open_za, parking.Dicht_za),
        SUN: formatTimeRange(parking.Open_zo, parking.Dicht_zo),
        AP_LAT: coords.lat,
        AP_LON: coords.lon,
        ATTR: parking.fietsenstalling_type?.name ? `subtype=${parking.fietsenstalling_type.name}` : "",
        CAPACITY_TOTAL: String(totalCapacity),
        CAPACITY_PER_VEHICLE_TYPE: sectionCapacity.byType,
        SERVICES: allServices,
        TARIFFS: tariffs,
        GUARDED: deriveGuarded(parking.fietsenstalling_type?.name),
        OPERATOR: parking.contacts_fietsenstallingen_ExploitantIDTocontacts?.CompanyName ?? "",
      };

      rows.push(GOOGLE_POI_HEADERS.map((header) => escapeCsvField(row[header])).join(","));
    }

    const csvContent = rows.join("\n");
    const fileDate = new Date().toISOString().split("T")[0];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="fietsenstallingen_google_poi_${fileDate}.csv"`);
    res.status(200).send(csvContent);
  } catch (error) {
    console.error("[api/google/fietsenstallingen] Failed to generate google_poi export:", error);
    res.status(500).json({ error: "Internal server error" });
  }
}
