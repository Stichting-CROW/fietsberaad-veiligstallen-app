import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import FietsberaadSuperadminAccessDenied from "~/components/beheer/common/FietsberaadSuperadminAccessDenied";
import type {
  OverdrachtAbonnementRow,
  OverdrachtCountRow,
  OverdrachtMollieRow,
  OverdrachtSaldoRow,
  OverdrachtSection,
  OverdrachtStalling,
  OverdrachtWilmarReport,
} from "~/server/services/test/overdracht-wilmar";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";
import { formatDateTimeNl } from "~/utils/datetime-nl";

const integerFormat = new Intl.NumberFormat("nl-NL");
const euroFormat = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

function formatCount(value: number): string {
  return integerFormat.format(value);
}

function formatEuro(value: number): string {
  return euroFormat.format(value);
}

function SectionError({ message }: { message: string }) {
  return (
    <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{message}</p>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-gray-600">{children}</p>;
}

function ReportTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded border border-gray-200">
      <table className="min-w-full divide-y divide-gray-200 text-sm">{children}</table>
    </div>
  );
}

function Th({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <th
      className={`bg-gray-50 px-3 py-2 font-semibold text-gray-700 ${align === "right" ? "text-right" : "text-left"}`}
    >
      {children}
    </th>
  );
}

function Td({ children, align = "left" }: { children: React.ReactNode; align?: "left" | "right" }) {
  return (
    <td className={`px-3 py-2 text-gray-900 ${align === "right" ? "text-right tabular-nums" : "text-left"}`}>
      {children}
    </td>
  );
}

function BulkSection({ section }: { section: OverdrachtSection<OverdrachtStalling[]> }) {
  if ("error" in section) return <SectionError message={section.error} />;
  if (section.data.length === 0) {
    return <Empty>Geen stallingen met een bulkreservering in het afgelopen jaar.</Empty>;
  }
  return (
    <ReportTable>
      <thead>
        <tr>
          <Th>Data-eigenaar</Th>
          <Th>Stalling</Th>
          <Th>Plaats</Th>
          <Th>StallingsID</Th>
          <Th align="right">Aantal</Th>
          <Th>Eerste start</Th>
          <Th>Laatste einde</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {section.data.map((row) => (
          <tr key={row.stallingId}>
            <Td>{row.dataOwnerName || "—"}</Td>
            <Td>{row.title || "—"}</Td>
            <Td>{row.plaats || "—"}</Td>
            <Td>{row.stallingsId || "—"}</Td>
            <Td align="right">{formatCount(row.aantal)}</Td>
            <Td>{formatDateTimeNl(row.eersteStart)}</Td>
            <Td>{formatDateTimeNl(row.laatsteEinde)}</Td>
          </tr>
        ))}
      </tbody>
    </ReportTable>
  );
}

function AbonnementenSection({ section }: { section: OverdrachtSection<OverdrachtAbonnementRow[]> }) {
  if ("error" in section) return <SectionError message={section.error} />;
  if (section.data.length === 0) return <Empty>Geen abonnementen.</Empty>;
  return (
    <ReportTable>
      <thead>
        <tr>
          <Th>Data-eigenaar</Th>
          <Th align="right">Aantal</Th>
          <Th align="right">Waarvan actief</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {section.data.map((row) => (
          <tr key={row.dataOwnerId ?? row.dataOwnerName}>
            <Td>{row.dataOwnerName}</Td>
            <Td align="right">{formatCount(row.aantal)}</Td>
            <Td align="right">{formatCount(row.actief)}</Td>
          </tr>
        ))}
      </tbody>
    </ReportTable>
  );
}

function MollieSection({
  section,
}: {
  section: OverdrachtSection<{ types: string[]; rows: OverdrachtMollieRow[] }>;
}) {
  if ("error" in section) return <SectionError message={section.error} />;
  if (section.data.rows.length === 0) return <Empty>Geen Mollie-transacties in het afgelopen jaar.</Empty>;
  return (
    <ReportTable>
      <thead>
        <tr>
          <Th>Data-eigenaar</Th>
          {section.data.types.map((type) => (
            <Th key={type} align="right">
              {type}
            </Th>
          ))}
          <Th align="right">Totaal</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {section.data.rows.map((row) => (
          <tr key={row.dataOwnerId ?? row.dataOwnerName}>
            <Td>{row.dataOwnerName}</Td>
            {section.data.types.map((type) => (
              <Td key={type} align="right">
                {row.counts[type] ? formatCount(row.counts[type]) : ""}
              </Td>
            ))}
            <Td align="right">{formatCount(row.total)}</Td>
          </tr>
        ))}
      </tbody>
    </ReportTable>
  );
}

function CountSection({
  section,
  countLabel,
  empty,
}: {
  section: OverdrachtSection<OverdrachtCountRow[]>;
  countLabel: string;
  empty: string;
}) {
  if ("error" in section) return <SectionError message={section.error} />;
  if (section.data.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ReportTable>
      <thead>
        <tr>
          <Th>Data-eigenaar</Th>
          <Th align="right">{countLabel}</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {section.data.map((row) => (
          <tr key={row.dataOwnerId ?? row.dataOwnerName}>
            <Td>{row.dataOwnerName}</Td>
            <Td align="right">{formatCount(row.aantal)}</Td>
          </tr>
        ))}
      </tbody>
    </ReportTable>
  );
}

function averageEuro(sum: number, count: number): string {
  if (count === 0) return "";
  return formatEuro(sum / count);
}

function SaldoSection({ section }: { section: OverdrachtSection<OverdrachtSaldoRow[]> }) {
  if ("error" in section) return <SectionError message={section.error} />;
  if (section.data.length === 0) return <Empty>Geen accounts met een open saldo bij een exploitant.</Empty>;
  return (
    <ReportTable>
      <thead>
        <tr>
          <Th>Data-eigenaar</Th>
          <Th align="right">Accounts</Th>
          <Th align="right">Open saldo bij exploitant</Th>
          <Th align="right">Gemiddeld per account</Th>
          <Th align="right">Accounts met tekort</Th>
          <Th align="right">Som tekort</Th>
          <Th align="right">Gemiddeld tekort</Th>
          <Th align="right">Accounts met tegoed</Th>
          <Th align="right">Som tegoed</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-100">
        {section.data.map((row) => (
          <tr key={row.dataOwnerId ?? row.dataOwnerName}>
            <Td>{row.dataOwnerName}</Td>
            <Td align="right">{formatCount(row.accountCount)}</Td>
            <Td align="right">{formatEuro(row.stallingstegoed)}</Td>
            <Td align="right">{averageEuro(row.stallingstegoed, row.accountCount)}</Td>
            <Td align="right">{formatCount(row.deficitAccounts)}</Td>
            <Td align="right">{row.deficitAccounts ? formatEuro(row.deficitSum) : ""}</Td>
            <Td align="right">{averageEuro(row.deficitSum, row.deficitAccounts)}</Td>
            <Td align="right">{formatCount(row.surplusAccounts)}</Td>
            <Td align="right">{row.surplusAccounts ? formatEuro(row.surplusSum) : ""}</Td>
          </tr>
        ))}
      </tbody>
    </ReportTable>
  );
}

const OverdrachtPage: React.FC = () => {
  const { data: session, status } = useSession();
  const hasAccess = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
  const [report, setReport] = useState<OverdrachtWilmarReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!hasAccess) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch("/api/protected/test/overdracht")
      .then(async (response) => {
        const body = (await response.json()) as OverdrachtWilmarReport & { error?: string };
        if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
        return body;
      })
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Rapport laden mislukt");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasAccess]);

  if (status === "loading") {
    return (
      <div className="container mx-auto px-4 py-8">
        <p className="text-gray-600">Laden...</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="container mx-auto px-4 py-8">
        <p className="text-yellow-700">U moet ingelogd zijn om deze pagina te bekijken.</p>
      </div>
    );
  }

  if (!hasAccess) {
    return <FietsberaadSuperadminAccessDenied />;
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <Link href="/test" className="text-sm text-blue-700 hover:underline">
        ← Terug naar test menu
      </Link>
      <h1 className="mt-4 text-3xl font-bold text-gray-900">Overdracht Wilmar</h1>
      <p className="mt-2 text-sm text-gray-600">
        Alleen-lezen overzicht voor de overdracht. Cijfers komen uit de productiedatabase.
        {report ? ` Geladen ${new Date(report.generatedAt).toLocaleString("nl-NL")}.` : ""}
      </p>

      {loading && <p className="mt-6 text-gray-600">Rapport laden...</p>}
      {error && <div className="mt-6"><SectionError message={error} /></div>}

      {report && (
        <div className="mt-8 space-y-10">
          <section>
            <h2 className="mb-1 text-xl font-semibold text-gray-900">Buurtstallingen</h2>
            <p className="mb-3 text-sm text-gray-600">
              Stallingen met een bulkreservering die het afgelopen jaar overlapte.
            </p>
            <BulkSection section={report.bulkreserveringen} />
          </section>

          <section>
            <h2 className="mb-1 text-xl font-semibold text-gray-900">Abonnementen</h2>
            <p className="mb-3 text-sm text-gray-600">
              Aantal abonnementen per data-eigenaar. Data-eigenaren zonder abonnementen staan er niet bij.
            </p>
            <AbonnementenSection section={report.abonnementen} />
          </section>

          <section>
            <h2 className="mb-1 text-xl font-semibold text-gray-900">Mollie-transacties</h2>
            <p className="mb-3 text-sm text-gray-600">
              Aantal Mollie-transacties van het afgelopen jaar, per data-eigenaar en transactietype. Lege cellen zijn nul.
            </p>
            <MollieSection section={report.mollie} />
          </section>

          <section>
            <h2 className="mb-1 text-xl font-semibold text-gray-900">Opwaardeerproducten</h2>
            <p className="mb-3 text-sm text-gray-600">
              Data-eigenaren met geslaagde website-opwaarderingen (code betaling website, status ok).
            </p>
            <CountSection
              section={report.opwaardeerproducten}
              countLabel="Geslaagde opwaarderingen"
              empty="Geen data-eigenaren met geslaagde opwaarderingen."
            />
          </section>

          <section>
            <h2 className="mb-1 text-xl font-semibold text-gray-900">Beheer stallingstegoed</h2>
            <p className="mb-3 text-sm text-gray-600">
              Open saldo dat nog bij de exploitant van de data-eigenaar staat. Parkeerkosten staan hier als negatief bedrag. Opwaarderingen staan bij Fietsberaad en zitten niet in dit saldo. Een tekort is parkeergeld dat nog niet met Fietsberaad is verrekend.
            </p>
            <SaldoSection section={report.stallingstegoed} />
          </section>
        </div>
      )}
    </div>
  );
};

export default OverdrachtPage;
