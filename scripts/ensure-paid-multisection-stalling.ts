/**
 * Ensure paid test stalling 9933_008: copy of 9933_001 plus a bakfiets section
 * (capacity 5) and an elektrische-fietsen section (capacity 5).
 *
 *   DATABASE_URL=... npx tsx scripts/ensure-paid-multisection-stalling.ts
 */

import { PrismaClient } from "../src/generated/prisma-client";

const SOURCE_STALLINGS_ID = "9933_001";
const TARGET_STALLINGS_ID = "9933_008";
const TARGET_TITLE = "API Betaalde Stalling meerdere secties";
const API_TEST_URLNAME = "api-test";
const EXTRA_SECTIONS = [
  { suffix: 2, titel: "Bakfietsen", bikeTypeId: 7, capacity: 5 },
  { suffix: 3, titel: "Elektrische fietsen", bikeTypeId: 4, capacity: 5 },
] as const;

function generateID() {
  const chars = "0123456789ABCDEF";
  const parts = [
    Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * 16)]).join(""),
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * 16)]).join(""),
    Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * 16)]).join(""),
    Array.from({ length: 16 }, () => chars[Math.floor(Math.random() * 16)]).join(""),
  ];
  return `${parts[0]}-${parts[1]}-${parts[2]}-${parts[3]}`;
}

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is verplicht");
  return url;
}

async function main() {
  const prisma = new PrismaClient({ datasources: { db: { url: requireDatabaseUrl() } } });
  try {
    const source = await prisma.fietsenstallingen.findFirst({
      where: { StallingsID: SOURCE_STALLINGS_ID },
      include: {
        fietsenstalling_secties: { include: { secties_fietstype: true } },
        fietsenstallingen_services: true,
        abonnementsvorm_fietsenstalling: true,
        uitzonderingenopeningstijden: true,
      },
    });
    if (!source) throw new Error(`Bronstalling ${SOURCE_STALLINGS_ID} niet gevonden`);
    if (source.fietsenstalling_secties.length === 0) {
      throw new Error(`Bronstalling ${SOURCE_STALLINGS_ID} heeft geen sectie`);
    }

    const sourceSectionIds = source.fietsenstalling_secties.map((section) => section.sectieId);
    const [kostenperioden, plekken, tariefregels, winkansen] = await Promise.all([
      prisma.fietsenstalling_sectie_kostenperioden.findMany({
        where: { sectieId: { in: sourceSectionIds } },
      }),
      prisma.fietsenstalling_plek.findMany({
        where: { sectie_id: { in: sourceSectionIds.map((id) => BigInt(id)) } },
      }),
      prisma.tariefregels.findMany({ where: { stallingsID: source.ID } }),
      prisma.fietsenstallingen_winkansen.findMany({ where: { FietsenstallingID: source.ID } }),
    ]);

    let target = await prisma.fietsenstallingen.findFirst({
      where: { StallingsID: TARGET_STALLINGS_ID },
      include: { fietsenstalling_secties: { include: { secties_fietstype: true } } },
    });

    if (!target) {
      const newStallingId = generateID();
      const extraCapacity = EXTRA_SECTIONS.reduce((sum, section) => sum + section.capacity, 0);
      await prisma.$transaction(
        async (tx) => {
          await tx.fietsenstallingen.create({
            data: {
              ID: newStallingId,
              StallingsID: TARGET_STALLINGS_ID,
              StallingsIDExtern: TARGET_STALLINGS_ID,
              SiteID: source.SiteID,
              ExploitantID: source.ExploitantID,
              Title: TARGET_TITLE,
              Description: source.Description,
              Image: source.Image,
              Location: source.Location,
              Postcode: source.Postcode,
              Plaats: source.Plaats,
              Capacity: (source.Capacity ?? 0) + extraCapacity,
              Openingstijden: source.Openingstijden,
              Status: "1",
              Ip: source.Ip,
              Coordinaten: source.Coordinaten,
              Type: source.Type,
              Verwijssysteem: source.Verwijssysteem,
              VerwijssysteemOverzichten: source.VerwijssysteemOverzichten,
              FMS: true,
              Open_ma: source.Open_ma,
              Dicht_ma: source.Dicht_ma,
              Open_di: source.Open_di,
              Dicht_di: source.Dicht_di,
              Open_wo: source.Open_wo,
              Dicht_wo: source.Dicht_wo,
              Open_do: source.Open_do,
              Dicht_do: source.Dicht_do,
              Open_vr: source.Open_vr,
              Dicht_vr: source.Dicht_vr,
              Open_za: source.Open_za,
              Dicht_za: source.Dicht_za,
              Open_zo: source.Open_zo,
              Dicht_zo: source.Dicht_zo,
              OmschrijvingTarieven: source.OmschrijvingTarieven,
              IsStationsstalling: source.IsStationsstalling,
              IsPopup: source.IsPopup,
              NotaVerwijssysteem: source.NotaVerwijssysteem,
              Tariefcode: source.Tariefcode,
              Toegangscontrole: source.Toegangscontrole,
              Beheerder: source.Beheerder,
              BeheerderContact: source.BeheerderContact,
              HelpdeskHandmatigIngesteld: source.HelpdeskHandmatigIngesteld,
              Url: source.Url,
              ExtraServices: source.ExtraServices,
              dia: source.dia,
              BerekentStallingskosten: true,
              AantalReserveerbareKluizen: source.AantalReserveerbareKluizen,
              MaxStallingsduur: source.MaxStallingsduur,
              HeeftExterneBezettingsdata: source.HeeftExterneBezettingsdata,
              hasUniSectionPrices: source.hasUniSectionPrices,
              hasUniBikeTypePrices: source.hasUniBikeTypePrices,
              shadowBikeparkID: source.shadowBikeparkID,
              BronBezettingsdata: source.BronBezettingsdata ?? "FMS",
              reservationCostPerDay: source.reservationCostPerDay,
              thirdPartyReservationsUrl: source.thirdPartyReservationsUrl,
            },
          });

          const sectieIdMap = new Map<number, number>();
          const bikeTypeMap = new Map<number, Map<number, number>>();

          for (let si = 0; si < source.fietsenstalling_secties.length; si++) {
            const section = source.fietsenstalling_secties[si]!;
            const created = await tx.fietsenstalling_sectie.create({
              data: {
                externalId: `${TARGET_STALLINGS_ID}_${si + 1}`,
                titel: section.titel,
                omschrijving: section.omschrijving ?? "",
                capaciteit: section.capaciteit,
                CapaciteitBromfiets: section.CapaciteitBromfiets,
                kleur: section.kleur,
                fietsenstallingsId: newStallingId,
                isKluis: section.isKluis,
                reserveringskostenPerDag: section.reserveringskostenPerDag,
                urlwebservice: section.urlwebservice ?? "",
                Reservable: section.Reservable,
                NotaVerwijssysteem: section.NotaVerwijssysteem ?? "",
                Bezetting: 0,
                isactief: section.isactief,
                qualificatie: section.qualificatie ?? "NONE",
              },
            });
            sectieIdMap.set(section.sectieId, created.sectieId);
            const typeMap = new Map<number, number>();
            for (const bikeType of section.secties_fietstype) {
              const createdType = await tx.sectie_fietstype.create({
                data: {
                  sectieID: created.sectieId,
                  StallingsID: newStallingId,
                  BikeTypeID: bikeType.BikeTypeID ?? 0,
                  Capaciteit: bikeType.Capaciteit,
                  Toegestaan: bikeType.Toegestaan ?? true,
                },
              });
              typeMap.set(bikeType.BikeTypeID ?? 0, createdType.SectionBiketypeID);
            }
            bikeTypeMap.set(section.sectieId, typeMap);
          }

          for (const period of kostenperioden) {
            const newSectieId = period.sectieId != null ? sectieIdMap.get(period.sectieId) : null;
            if (newSectieId == null) continue;
            await tx.fietsenstalling_sectie_kostenperioden.create({
              data: {
                sectieId: newSectieId,
                index: period.index,
                tijdsspanne: period.tijdsspanne,
                kosten: period.kosten,
              },
            });
          }

          for (const plek of plekken) {
            const newSectieId = plek.sectie_id != null ? sectieIdMap.get(Number(plek.sectie_id)) : null;
            await tx.fietsenstalling_plek.create({
              data: {
                sectie_id: newSectieId != null ? BigInt(newSectieId) : null,
                titel: plek.titel,
                isActief: plek.isActief,
                isGeblokkeerd: plek.isGeblokkeerd,
                urlwebservice: plek.urlwebservice,
              },
            });
          }

          for (const tarief of tariefregels) {
            const newSectieId = tarief.sectieID != null ? sectieIdMap.get(tarief.sectieID) : null;
            let newSectionBikeTypeID: number | null = null;
            if (tarief.sectieID != null && tarief.sectionBikeTypeID != null) {
              const sourceType = source.fietsenstalling_secties
                .find((section) => section.sectieId === tarief.sectieID)
                ?.secties_fietstype.find((type) => type.SectionBiketypeID === tarief.sectionBikeTypeID);
              if (sourceType) {
                newSectionBikeTypeID =
                  bikeTypeMap.get(tarief.sectieID)?.get(sourceType.BikeTypeID ?? 0) ?? null;
              }
            }
            const sourceIndex = tarief.sectieID
              ? source.fietsenstalling_secties.findIndex((section) => section.sectieId === tarief.sectieID)
              : -1;
            await tx.tariefregels.create({
              data: {
                index: tarief.index,
                tijdsspanne: tarief.tijdsspanne,
                kosten: tarief.kosten,
                stallingsID: newStallingId,
                truncatedStallingsID: TARGET_STALLINGS_ID,
                ...(newSectieId != null ? { sectieID: newSectieId } : {}),
                ...(newSectionBikeTypeID != null ? { sectionBikeTypeID: newSectionBikeTypeID } : {}),
                ...(sourceIndex >= 0 ? { truncatedSectieID: `${TARGET_STALLINGS_ID}_${sourceIndex + 1}` } : {}),
              },
            });
          }

          for (const service of source.fietsenstallingen_services) {
            await tx.fietsenstallingen_services.create({
              data: { FietsenstallingID: newStallingId, ServiceID: service.ServiceID },
            });
          }
          for (const subscription of source.abonnementsvorm_fietsenstalling) {
            await tx.abonnementsvorm_fietsenstalling.create({
              data: {
                SubscriptiontypeID: subscription.SubscriptiontypeID,
                BikeparkID: newStallingId,
              },
            });
          }
          for (const exception of source.uitzonderingenopeningstijden) {
            await tx.uitzonderingenopeningstijden.create({
              data: {
                openingDateTime: exception.openingDateTime,
                closingDateTime: exception.closingDateTime,
                fietsenstallingsID: newStallingId,
              },
            });
          }
          for (const chance of winkansen) {
            await tx.fietsenstallingen_winkansen.create({
              data: {
                FietsenstallingID: newStallingId,
                DagNr: chance.DagNr,
                Winkans: chance.Winkans,
              },
            });
          }
        },
        { timeout: 60000 }
      );

      target = await prisma.fietsenstallingen.findFirstOrThrow({
        where: { StallingsID: TARGET_STALLINGS_ID },
        include: { fietsenstalling_secties: { include: { secties_fietstype: true } } },
      });
      console.log(`created ${TARGET_STALLINGS_ID} ${target.ID}`);
    } else {
      await prisma.fietsenstallingen.update({
        where: { ID: target.ID },
        data: {
          Title: TARGET_TITLE,
          FMS: true,
          BerekentStallingskosten: true,
          Status: "1",
          BronBezettingsdata: target.BronBezettingsdata ?? "FMS",
        },
      });
      console.log(`exists ${TARGET_STALLINGS_ID} ${target.ID}`);
    }

    const templateSection = source.fietsenstalling_secties[0]!;
    const templatePeriods = kostenperioden.filter((period) => period.sectieId === templateSection.sectieId);

    for (const extra of EXTRA_SECTIONS) {
      const externalId = `${TARGET_STALLINGS_ID}_${extra.suffix}`;
      const existing = await prisma.fietsenstalling_sectie.findFirst({
        where: { externalId, fietsenstallingsId: target.ID },
        include: { secties_fietstype: true },
      });
      if (existing) {
        console.log(`section exists ${externalId}`);
        continue;
      }

      const created = await prisma.fietsenstalling_sectie.create({
        data: {
          externalId,
          titel: extra.titel,
          omschrijving: "",
          capaciteit: extra.capacity,
          kleur: templateSection.kleur,
          fietsenstallingsId: target.ID,
          isKluis: false,
          urlwebservice: "",
          Reservable: false,
          NotaVerwijssysteem: "",
          Bezetting: 0,
          isactief: true,
          qualificatie: "NONE",
        },
      });

      const bikeTypes =
        templateSection.secties_fietstype.length > 0
          ? templateSection.secties_fietstype
          : [{ BikeTypeID: extra.bikeTypeId, Capaciteit: extra.capacity, Toegestaan: true }];

      for (const bikeType of bikeTypes) {
        const bikeTypeId = bikeType.BikeTypeID ?? 0;
        await prisma.sectie_fietstype.create({
          data: {
            sectieID: created.sectieId,
            StallingsID: target.ID,
            BikeTypeID: bikeTypeId,
            Capaciteit: bikeTypeId === extra.bikeTypeId ? extra.capacity : 0,
            Toegestaan: true,
          },
        });
      }

      for (const period of templatePeriods) {
        await prisma.fietsenstalling_sectie_kostenperioden.create({
          data: {
            sectieId: created.sectieId,
            index: period.index,
            tijdsspanne: period.tijdsspanne,
            kosten: period.kosten,
          },
        });
      }
      console.log(`created section ${externalId}`);
    }

    const apiTest = await prisma.contacts.findFirst({
      where: { UrlName: API_TEST_URLNAME, ItemType: "dataprovider" },
      select: { ID: true },
    });
    if (!apiTest) throw new Error("API-testgebruiker api-test niet gevonden");
    if (!source.SiteID) throw new Error("Bronstalling heeft geen SiteID");

    const sitePermit = await prisma.fmsservice_permit.findFirst({
      where: {
        OperatorID: apiTest.ID,
        SiteID: source.SiteID,
        BikeparkID: null,
      },
    });
    const stallingPermit = await prisma.fmsservice_permit.findFirst({
      where: {
        OperatorID: apiTest.ID,
        BikeparkID: target.ID,
      },
    });
    if (!sitePermit && !stallingPermit) {
      await prisma.fmsservice_permit.create({
        data: {
          OperatorID: apiTest.ID,
          SiteID: source.SiteID,
          BikeparkID: target.ID,
          Permit: "operator",
        },
      });
      console.log("created api-test stalling permit");
    } else {
      console.log(sitePermit ? "api-test site permit covers stalling" : "api-test stalling permit exists");
    }

    const sections = await prisma.fietsenstalling_sectie.findMany({
      where: { fietsenstallingsId: target.ID },
      select: { externalId: true, titel: true, capaciteit: true },
      orderBy: { externalId: "asc" },
    });
    const paid = await prisma.fietsenstallingen.findFirstOrThrow({
      where: { ID: target.ID },
      select: {
        StallingsID: true,
        Title: true,
        Capacity: true,
        FMS: true,
        BerekentStallingskosten: true,
        SiteID: true,
      },
    });
    console.log(
      JSON.stringify(
        {
          stalling: paid,
          sections,
        },
        null,
        2
      )
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
