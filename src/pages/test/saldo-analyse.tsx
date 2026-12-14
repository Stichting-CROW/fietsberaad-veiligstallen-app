import React, { useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Button } from "~/components/Button";
import FietsberaadSuperadminAccessDenied from "~/components/beheer/common/FietsberaadSuperadminAccessDenied";
import {
  ReportPrintFooter,
  ReportPrintStyles,
  exportPdfButtonClass,
  reportFilename,
  stampAndPrint,
} from "~/components/beheer/reports/reportPrint";
import type {
  SaldoAnalyseColumn,
  SaldoAnalyseReport,
  SaldoAnalyseSection,
  SaldoAnalyseValue,
} from "~/server/services/test/saldo-analyse";
import {
  GOUDA_STALLINGEN,
  SALDO_ANALYSE_SCOPES,
  SALDO_ANALYSE_SCOPE_LABELS,
  SALDO_ANALYSE_TESTACCOUNTS,
  SALDO_ANALYSE_TESTACCOUNTS_LABELS,
  SALDO_BEREKENINGEN,
  SALDO_BEREKENING_LABELS,
  isSaldoAnalyseScope,
  isSaldoAnalyseTestaccounts,
  isSaldoBerekening,
  type SaldoAnalyseScope,
  type SaldoAnalyseTestaccounts,
  type SaldoBerekening,
} from "~/server/services/test/saldo-analyse-scope";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";
import { formatDateTimeNl } from "~/utils/datetime-nl";
import { fmsAccountUrl } from "~/utils/fms-legacy-urls";

const integerFormat = new Intl.NumberFormat("nl-NL");
const euroFormat = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });

function formatCell(column: SaldoAnalyseColumn, value: SaldoAnalyseValue): React.ReactNode {
  if (value == null || value === "") return "";
  switch (column.format) {
    case "count":
      return integerFormat.format(Number(value));
    case "euro":
      return euroFormat.format(Number(value));
    case "date":
      return formatDateTimeNl(String(value));
    case "account":
      return (
        <Link
          href={`/test/account-report?accountId=${encodeURIComponent(String(value))}`}
          className="text-blue-700 hover:underline"
        >
          {String(value)}
        </Link>
      );
    case "fms_account":
      return (
        <a
          href={fmsAccountUrl(String(value))}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-700 hover:underline print:hidden"
        >
          FMS
        </a>
      );
    default:
      return String(value);
  }
}

function isNumeric(column: SaldoAnalyseColumn): boolean {
  return column.format === "count" || column.format === "euro";
}

function exportFilename(report: SaldoAnalyseReport): string {
  return reportFilename(
    `saldo-eindrapport ${report.scope} ${report.testaccounts}-testaccounts ${report.berekening}`,
    new Date(report.generatedAt)
  );
}

function downloadJson(report: SaldoAnalyseReport) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${exportFilename(report)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Section({ section }: { section: SaldoAnalyseSection }) {
  return (
    <section className="saldo-analyse-section">
      <h2 className="mb-1 text-xl font-semibold text-gray-900">{section.title}</h2>
      <p className="mb-3 text-sm text-gray-600">{section.description}</p>
      {"error" in section ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{section.error}</p>
      ) : section.rows.length === 0 ? (
        <p className="text-sm text-gray-600">Geen rijen.</p>
      ) : (
        <div className="overflow-x-auto rounded border border-gray-200">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead>
              <tr>
                {section.columns.map((column) => (
                  <th
                    key={column.key}
                    className={`bg-gray-50 px-3 py-2 font-semibold text-gray-700 ${isNumeric(column) ? "text-right" : "text-left"}`}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {section.rows.map((row, index) => {
                const isTotal = String(row[section.columns[0]?.key ?? ""] ?? "") === "Totaal";
                return (
                <tr key={index} className={isTotal ? "bg-gray-100 font-semibold" : undefined}>
                  {section.columns.map((column) => (
                    <td
                      key={column.key}
                      className={`px-3 py-2 text-gray-900 ${isNumeric(column) ? "text-right tabular-nums" : "text-left"}`}
                    >
                      {formatCell(column, row[column.key] ?? null)}
                    </td>
                  ))}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const SaldoAnalysePage: React.FC = () => {
  const { data: session, status } = useSession();
  const hasAccess = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
  const [report, setReport] = useState<SaldoAnalyseReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<SaldoAnalyseScope>("zonder_gouda");
  const [testaccounts, setTestaccounts] = useState<SaldoAnalyseTestaccounts>("zonder");
  const [berekening, setBerekening] = useState<SaldoBerekening>("coldfusion");
  const footerRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    setReport(null);
    try {
      const params = new URLSearchParams({ scope, testaccounts, berekening });
      const response = await fetch(`/api/protected/test/saldo-analyse?${params.toString()}`);
      const body = (await response.json()) as SaldoAnalyseReport & { error?: string };
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
      setReport(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analyse mislukt");
    } finally {
      setLoading(false);
    }
  };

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
      <ReportPrintStyles />
      <style>{`
        @media print {
          .saldo-analyse-section { break-inside: avoid-page; }
          .saldo-analyse-section table { font-size: 8pt; }
          .saldo-analyse-section th, .saldo-analyse-section td { padding: 1mm 2mm; }
          .saldo-analyse-section tr { break-inside: avoid; }
          .saldo-analyse-section a { color: inherit; text-decoration: none; }
        }
      `}</style>
      <Link href="/test" className="text-sm text-blue-700 hover:underline print:hidden">
        ← Terug naar test menu
      </Link>
      <h1 className="mt-4 text-3xl font-bold text-gray-900">Saldo-eindrapport</h1>
      <p className="mt-2 text-sm text-gray-600 print:hidden">
        Saldo per data-eigenaar en alle passen met een positief of negatief saldo, op basis van het
        ColdFusion-stallingstegoed. Onderaan staan de bestaande detailanalyses.
      </p>
      <p className="mt-2 text-sm text-gray-600 print:hidden">
        Een account valt onder Gouda Nieuwe Markt als het een boeking heeft in {GOUDA_STALLINGEN.join(" of ")}.      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Selectie
          <select
            value={scope}
            onChange={(event) => {
              if (isSaldoAnalyseScope(event.target.value)) setScope(event.target.value);
            }}
            disabled={loading}
            className="h-10 rounded border border-gray-300 px-2"
          >
            {SALDO_ANALYSE_SCOPES.map((value) => (
              <option key={value} value={value}>
                {SALDO_ANALYSE_SCOPE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Berekening
          <select
            value={berekening}
            onChange={(event) => {
              if (isSaldoBerekening(event.target.value)) setBerekening(event.target.value);
            }}
            disabled={loading}
            className="h-10 rounded border border-gray-300 px-2"
          >
            {SALDO_BEREKENINGEN.map((value) => (
              <option key={value} value={value}>
                {SALDO_BEREKENING_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Testaccounts
          <select
            value={testaccounts}
            onChange={(event) => {
              if (isSaldoAnalyseTestaccounts(event.target.value)) setTestaccounts(event.target.value);
            }}
            disabled={loading}
            className="h-10 rounded border border-gray-300 px-2"
          >
            {SALDO_ANALYSE_TESTACCOUNTS.map((value) => (
              <option key={value} value={value}>
                {SALDO_ANALYSE_TESTACCOUNTS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <Button
          onClick={() => void load()}
          disabled={loading}
          className="h-10 px-4"
          style={{ backgroundColor: "#3B82F6" }}
        >
          {loading ? "Bezig…" : "Genereer analyse"}
        </Button>
        {report && (
          <>
            <button type="button" className={exportPdfButtonClass} onClick={() => downloadJson(report)}>
              Export JSON
            </button>
            <button
              type="button"
              className={exportPdfButtonClass}
              onClick={() =>
                stampAndPrint(exportFilename(report), footerRef.current)
              }
            >
              Export PDF
            </button>
          </>
        )}
      </div>

      {error && (
        <p className="mt-6 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      )}

      {report && (
        <>
          <p className="mt-6 text-sm text-gray-600">
            <span className="font-semibold text-gray-900">
              {SALDO_ANALYSE_SCOPE_LABELS[report.scope]}, {SALDO_ANALYSE_TESTACCOUNTS_LABELS[report.testaccounts].toLowerCase()},{" "}
              {SALDO_BEREKENING_LABELS[report.berekening].toLowerCase()}
            </span>
            . Data
            opgehaald {new Date(report.generatedAt).toLocaleString("nl-NL")} in{" "}
            {(report.durationMs / 1000).toFixed(1)} s.
          </p>
          <div className="mt-8 space-y-10">
            <h2 className="text-2xl font-bold text-gray-900">Eindrapport</h2>
            {report.sections
              .filter((section) => section.key.startsWith("rapport_"))
              .map((section) => (
                <Section key={section.key} section={section} />
              ))}
            <h2 className="pt-4 text-2xl font-bold text-gray-900">Detailanalyse</h2>
            {report.sections
              .filter((section) => !section.key.startsWith("rapport_") && !section.key.startsWith("pas_"))
              .map((section) => (
                <Section key={section.key} section={section} />
              ))}
            <h2 className="pt-4 text-2xl font-bold text-gray-900">Pas overzicht</h2>
            {report.sections
              .filter((section) => section.key.startsWith("pas_"))
              .map((section) => (
                <Section key={section.key} section={section} />
              ))}
          </div>
        </>
      )}
      <ReportPrintFooter ref={footerRef} />
    </div>
  );
};

export default SaldoAnalysePage;
