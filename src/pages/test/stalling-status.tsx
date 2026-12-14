import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import FietsberaadSuperadminAccessDenied from "~/components/beheer/common/FietsberaadSuperadminAccessDenied";
import { useFietsenstallingtypen } from "~/hooks/useFietsenstallingtypen";
import {
  ReportPrintFooter,
  ReportPrintStyles,
  exportPdfButtonClass,
  reportFilename,
  stampAndPrint,
} from "~/components/beheer/reports/reportPrint";
import type { StallingStatusReport, StallingStatusRow } from "~/server/services/test/stalling-status";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";
import { formatDateTimeNl } from "~/utils/datetime-nl";

type SortKey = "dataOwnerName" | "title" | "lastParking" | "parkingCount" | "lastFinancial" | "activeSubscriptions" | "operators";

const STALLING_STATUS_TYPE_ALL = "all";
const STALLING_STATUS_TYPE_DEFAULT = "bewaakt";

const TEXT_COLUMNS: SortKey[] = ["dataOwnerName", "title", "operators"];

const sortValue: Record<SortKey, (row: StallingStatusRow) => string | number> = {
  dataOwnerName: (row) => row.dataOwnerName,
  title: (row) => row.title,
  lastParking: (row) => row.lastParking ?? "",
  parkingCount: (row) => row.parkingCount,
  lastFinancial: (row) => row.lastFinancial ?? "",
  activeSubscriptions: (row) => row.activeSubscriptions,
  operators: (row) => row.operators.map((operator) => `${operator.name} ${operator.scope}`).join(", "),
};

function compareRows(key: SortKey, desc: boolean, a: StallingStatusRow, b: StallingStatusRow): number {
  const left = sortValue[key](a);
  const right = sortValue[key](b);
  const primary =
    typeof left === "number" && typeof right === "number"
      ? left - right
      : String(left).localeCompare(String(right), "nl");
  const directed = desc ? -primary : primary;
  if (directed !== 0) return directed;
  if (key !== "dataOwnerName") {
    const owner = a.dataOwnerName.localeCompare(b.dataOwnerName, "nl");
    if (owner !== 0) return owner;
  }
  if (key !== "title") {
    const title = a.title.localeCompare(b.title, "nl");
    if (title !== 0) return title;
  }
  return a.stallingId.localeCompare(b.stallingId);
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  column: SortKey;
  sort: { key: SortKey; desc: boolean };
  onSort: (column: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === column;
  return (
    <th className={`bg-gray-50 px-3 py-2 font-semibold text-gray-700 ${align === "right" ? "text-right" : "text-left"}`}>
      <button type="button" className="hover:text-gray-900" onClick={() => onSort(column)}>
        {label}
        <span className="ml-1 text-xs print:hidden">{active ? (sort.desc ? "▼" : "▲") : "↕"}</span>
      </button>
    </th>
  );
}

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function dateCell(value: string | null): string {
  return value ? formatDateTimeNl(value) : "";
}

function operatorsCell(row: StallingStatusRow): string {
  return row.operators.map((operator) => `${operator.name} — ${operator.scope}`).join(" | ");
}

const CSV_HEADERS = [
  "Data-eigenaar",
  "Stalling",
  "StallingsID",
  "Laatste financiële transactie",
  "Laatste stallingstransactie",
  "Stallingstransacties",
  "Actieve abonnementen",
  "Operators",
];

function statusRowsToCsv(rows: StallingStatusRow[]): string {
  const lines = [CSV_HEADERS.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.dataOwnerName,
        row.title,
        row.stallingsId ?? "",
        dateCell(row.lastFinancial),
        dateCell(row.lastParking),
        String(row.parkingCount),
        String(row.activeSubscriptions),
        operatorsCell(row),
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\r\n");
}

function downloadStatusCsv(rows: StallingStatusRow[], filename: string) {
  const blob = new Blob(["\ufeff", statusRowsToCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const StallingStatusPage: React.FC = () => {
  const { data: session, status } = useSession();
  const hasAccess = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
  const { fietsenstallingtypen } = useFietsenstallingtypen();
  const footerRef = useRef<HTMLDivElement>(null);
  const [stallingType, setStallingType] = useState(STALLING_STATUS_TYPE_DEFAULT);
  const [report, setReport] = useState<StallingStatusReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "dataOwnerName", desc: false });
  const rows = useMemo(() => {
    if (!report) return [];
    return [...report.rows].sort((a, b) => compareRows(sort.key, sort.desc, a, b));
  }, [report, sort]);
  const handleSort = (column: SortKey) =>
    setSort((current) =>
      current.key === column
        ? { key: column, desc: !current.desc }
        : { key: column, desc: !TEXT_COLUMNS.includes(column) }
    );

  useEffect(() => {
    if (!hasAccess) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReport(null);
    fetch(`/api/protected/test/stalling-status?type=${encodeURIComponent(stallingType)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as StallingStatusReport & { error?: string };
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
  }, [hasAccess, stallingType]);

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

  const filename = report
    ? reportFilename(`stalling-status ${report.stallingTypeLabel}`, new Date(report.generatedAt))
    : "stalling-status";

  return (
    <div className="w-full max-w-none px-4 py-8">
      <ReportPrintStyles />
      <style>{`
        @media print {
          .stalling-status-table { overflow: visible !important; }
          .stalling-status-table table { font-size: 8pt; }
          .stalling-status-table th,
          .stalling-status-table td { padding: 1mm 2mm; }
          .stalling-status-table tr { break-inside: avoid; }
          .stalling-status-table button { color: inherit; font: inherit; }
        }
      `}</style>
      <Link href="/test" className="text-sm text-blue-700 hover:underline print:hidden">
        ← Terug naar test menu
      </Link>
      <h1 className="mt-4 text-3xl font-bold text-gray-900">Stalling status</h1>
      <p className="mt-2 max-w-3xl text-sm text-gray-600 print:hidden">
        Stallingen met het gekozen stallingtype, het type dat op de stalling staat. Alle toont ook
        stallingen zonder type. Stallingen zonder bezoek, boeking en actief abonnement staan niet in de lijst.
        De laatste stallingstransactie is de laatste check-in of check-out, ook
        als die alleen nog in het archief staat. Het aantal stallingstransacties is de live bezoeken plus
        het archief. De laatste financiële transactie is de laatste boeking op deze stalling. Actieve
        abonnementen zijn betaald, actief, van het type abonnement, en nog niet verlopen. Een operator met
        een gemeentebreed recht staat als alle stallingen, een recht op alleen deze stalling als alleen
        deze stalling.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3 print:hidden">
        <label className="flex flex-col gap-1 text-sm text-gray-700">
          Stallingtype
          <select
            value={stallingType}
            onChange={(event) => setStallingType(event.target.value)}
            className="h-10 rounded border border-gray-300 bg-white px-2"
          >
            <option value={STALLING_STATUS_TYPE_ALL}>Alle</option>
            {fietsenstallingtypen.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>
        </label>
        {report && report.rows.length > 0 && (
          <>
            <button type="button" className={exportPdfButtonClass} onClick={() => downloadStatusCsv(rows, filename)}>
              Export CSV
            </button>
            <button
              type="button"
              className={exportPdfButtonClass}
              onClick={() => stampAndPrint(filename, footerRef.current)}
            >
              Export PDF
            </button>
          </>
        )}
      </div>
      {report && (
        <p className="mt-2 text-sm text-gray-600">
          {report.stallingTypeLabel}, {report.rows.length} stallingen, geladen{" "}
          {new Date(report.generatedAt).toLocaleString("nl-NL")}.
        </p>
      )}

      {loading && <p className="mt-6 text-gray-600">Rapport laden...</p>}
      {error && (
        <p className="mt-6 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      )}

      {report && report.rows.length === 0 && (
        <p className="mt-6 text-sm text-gray-600">Geen stallingen met bezoeken, boekingen of actieve abonnementen.</p>
      )}

      {report && report.rows.length > 0 && (
        <div className="stalling-status-table mt-6 w-full max-w-full overflow-x-auto rounded border border-gray-200">
          <table className="min-w-full divide-y divide-gray-200 text-sm">
            <thead>
              <tr>
                <SortHeader label="Data-eigenaar" column="dataOwnerName" sort={sort} onSort={handleSort} />
                <SortHeader label="Stalling" column="title" sort={sort} onSort={handleSort} />
                <SortHeader
                  label="Laatste financiële transactie"
                  column="lastFinancial"
                  sort={sort}
                  onSort={handleSort}
                />
                <SortHeader label="Laatste stallingstransactie" column="lastParking" sort={sort} onSort={handleSort} />
                <SortHeader label="Stallingstransacties" column="parkingCount" sort={sort} onSort={handleSort} align="right" />
                <SortHeader label="Actieve abonnementen" column="activeSubscriptions" sort={sort} onSort={handleSort} align="right" />
                <SortHeader label="Operators" column="operators" sort={sort} onSort={handleSort} />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((row) => (
                <tr key={row.stallingId}>
                  <td className="px-3 py-2 align-top text-gray-900">{row.dataOwnerName}</td>
                  <td className="px-3 py-2 align-top text-gray-900">
                    <div>{row.title}</div>
                    {row.stallingsId && <div className="text-xs text-gray-500">{row.stallingsId}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-gray-900">{formatDateTimeNl(row.lastFinancial)}</td>
                  <td className="whitespace-nowrap px-3 py-2 align-top text-gray-900">{formatDateTimeNl(row.lastParking)}</td>
                  <td className="px-3 py-2 align-top text-right tabular-nums text-gray-900">
                    {row.parkingCount.toLocaleString("nl-NL")}
                  </td>
                  <td className="px-3 py-2 align-top text-right tabular-nums text-gray-900">
                    {row.activeSubscriptions.toLocaleString("nl-NL")}
                  </td>
                  <td className="px-3 py-2 align-top text-gray-900">
                    {row.operators.length === 0 ? (
                      "—"
                    ) : (
                      row.operators.map((operator) => (
                        <div key={`${operator.name}-${operator.scope}`}>
                          {operator.name} — {operator.scope}
                        </div>
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ReportPrintFooter ref={footerRef} />
    </div>
  );
};

export default StallingStatusPage;
