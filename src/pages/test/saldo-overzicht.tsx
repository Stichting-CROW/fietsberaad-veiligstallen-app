import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Button } from "~/components/Button";
import { FMS_NEGATIEVE_SALDOS_URL, fmsAccountUrl } from "~/utils/fms-legacy-urls";
import type { SaldoOverzicht, SaldoOverzichtRow } from "~/server/services/test/saldo-overzicht";
import {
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

function money(amount: number): string {
  return `€ ${amount.toFixed(2)}`;
}

function typeCounts(row: SaldoOverzichtRow): string {
  if (row.transactiesPerType.length === 0) return "—";
  return row.transactiesPerType.map((item) => `${item.code}: ${item.count}`).join(", ");
}

type SortKey =
  | "gebruiker"
  | "accountID"
  | "email"
  | "saldo"
  | "saldoOpgeslagen"
  | "gat1"
  | "transacties"
  | "gemeenten";

const sortValue: Record<SortKey, (row: SaldoOverzichtRow) => string | number> = {
  // Accounts that cannot log in sort below every amount.
  gebruiker: (row) => row.gebruiker ?? -1e12,
  accountID: (row) => row.accountID,
  email: (row) => row.email ?? "",
  saldo: (row) => row.saldo,
  saldoOpgeslagen: (row) => row.saldoOpgeslagen,
  gat1: (row) => row.gat1,
  transacties: (row) => row.transactiesPerType.reduce((sum, item) => sum + item.count, 0),
  gemeenten: (row) => row.gemeenten.join(", "),
};

function compareRows(key: SortKey, a: SaldoOverzichtRow, b: SaldoOverzichtRow): number {
  const left = sortValue[key](a);
  const right = sortValue[key](b);
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), "nl");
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
    <th className={`px-3 py-2 font-medium text-gray-600 ${align === "right" ? "text-right" : "text-left"}`}>
      <button type="button" className="hover:text-gray-900" onClick={() => onSort(column)}>
        {label}
        <span className="ml-1 text-xs">{active ? (sort.desc ? "▼" : "▲") : "↕"}</span>
      </button>
    </th>
  );
}

const SaldoOverzichtPage: React.FC = () => {
  const { data: session } = useSession();
  const [overzicht, setOverzicht] = useState<SaldoOverzicht | null>(null);
  const [onlyGat1, setOnlyGat1] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "saldo", desc: true });
  const rows = useMemo(() => {
    if (!overzicht) return null;
    const filtered = onlyGat1 ? overzicht.rows.filter((row) => row.gat1 > 0) : overzicht.rows;
    return [...filtered].sort((a, b) => (sort.desc ? -1 : 1) * compareRows(sort.key, a, b));
  }, [overzicht, onlyGat1, sort]);
  const handleSort = (column: SortKey) =>
    setSort((current) =>
      current.key === column
        ? { key: column, desc: !current.desc }
        : { key: column, desc: !["accountID", "email", "gemeenten"].includes(column) }
    );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<SaldoAnalyseScope>("zonder_gouda");
  const [testaccounts, setTestaccounts] = useState<SaldoAnalyseTestaccounts>("zonder");
  const [berekening, setBerekening] = useState<SaldoBerekening>("coldfusion");
  const [hideZero, setHideZero] = useState(true);

  const load = async () => {
    setLoading(true);
    setError(null);
    setOverzicht(null);
    try {
      const params = new URLSearchParams({ scope, testaccounts, berekening, hideZero: hideZero ? "1" : "0" });
      const response = await fetch(`/api/protected/test/saldo-overzicht?${params.toString()}`);
      const json = await response.json();
      if (!response.ok) {
        setError(json.error ?? "Fout bij ophalen overzicht");
        return;
      }
      setOverzicht(json as SaldoOverzicht);
    } catch {
      setError("Fout bij ophalen overzicht");
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="bg-yellow-50 border border-yellow-300 rounded-lg p-6 max-w-2xl mx-auto">
          <h3 className="text-lg font-medium text-yellow-800 mb-2">Inloggen vereist</h3>
          <p className="text-sm text-yellow-700">U moet ingelogd zijn om deze pagina te bekijken.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-none px-4 py-8">
      <div className="mb-4">
        <Link href="/test" className="text-blue-600 hover:text-blue-800 text-sm">
          ← Terug naar test menu
        </Link>
      </div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Saldo overzicht</h1>
      <p className="text-sm text-gray-600 mb-2">
        Ter vergelijking in het oude FMS:{" "}
        <a href={FMS_NEGATIEVE_SALDOS_URL} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">
          Negatieve saldo&apos;s
        </a>
        ; de link &quot;FMS&quot; per account opent de accountpagina daar. Beide tonen het opgeslagen saldo (FMS heeft een
        eigen login).
      </p>
      <p className="text-sm text-gray-600 mb-2">
        Gebruiker is het bedrag dat de burger ziet als hij inlogt: ColdFusion herberekent bij elke pagina met de
        ColdFusion-berekening, ongeacht de keuze bij Berekening. Systeemaccounts (anonieme passen) kunnen niet inloggen
        en tonen &quot;—&quot;.
      </p>
      <p className="text-sm text-gray-600 mb-6">
        Accounts met een stallingstegoed, met minstens één geslaagde financiële transactie, of met een bedrag in gat 1. De aantallen en gemeenten gaan over de lopende (niet gearchiveerde) transacties; oudere transacties dan 18 maanden zijn door de privacytaak gearchiveerd. Stallingstegoed is de ColdFusion-berekening; opgeslagen saldo is accounts.saldo en staat rood als het afwijkt.
      </p>
      <div className="mb-6 max-w-4xl rounded border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800">
        <p className="mb-2 font-semibold">Waarom stallingstegoed niet alles bevat</p>
        <p className="mb-2">
          De privacytaak van ColdFusion verplaatst boekingen ouder dan 18 maanden naar historischesaldos en haalt bij
          die boekingen het account weg. Het stallingstegoed is &quot;lopende boekingen + historischesaldos&quot;. Op
          drie manieren valt daarbij geld buiten de berekening:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <span className="font-semibold">Gat 1 (kolom, per account):</span> het account heeft geen lopende boeking
            meer. Dan telt ColdFusion historischesaldos niet mee en is het stallingstegoed € 0,00, terwijl het bedrag in
            historischesaldos nog bij het account staat. Met de berekening &quot;Historische saldi altijd meetellen&quot;
            telt dit bedrag wel mee in het stallingstegoed en is gat 1 altijd leeg.
          </li>
          <li>
            <span className="font-semibold">Gat 2 (alleen totaal):</span> gearchiveerde boekingen met Fietsberaad als
            exploitant worden niet naar historischesaldos overgezet.
          </li>
          <li>
            <span className="font-semibold">Gat 3 (alleen totaal):</span> gearchiveerde boekingen zonder exploitant
            (paidToSiteID, paidBySiteID en sourceSiteID leeg) worden om dezelfde reden niet overgezet.
          </li>
        </ul>
        <p className="mt-2">
          Bij gat 2 en 3 is het account uit de boeking verwijderd, dus ze zijn niet per account te tonen. De totalen
          gelden voor de hele database en volgen de selectie hierboven niet. Het opgeslagen saldo bevat deze bedragen
          vaak nog wel, omdat ColdFusion na het archiveren niet herberekent.
        </p>
        {overzicht && (
          <table className="mt-3 text-sm">
            <tbody>
              <tr>
                <td className="pr-4">Gat 2 (Fietsberaad)</td>
                <td className="pr-4 text-right tabular-nums">{overzicht.gat2.regels} boekingen</td>
                <td className="text-right tabular-nums">{money(overzicht.gat2.bedrag)}</td>
              </tr>
              <tr>
                <td className="pr-4">Gat 3 (geen exploitant)</td>
                <td className="pr-4 text-right tabular-nums">{overzicht.gat3.regels} boekingen</td>
                <td className="text-right tabular-nums">{money(overzicht.gat3.bedrag)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      <form
        className="mb-8 flex flex-wrap items-center gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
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
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={hideZero}
            onChange={(event) => setHideZero(event.target.checked)}
            disabled={loading}
          />
          Verberg accounts met € 0,00 stallingstegoed, opgeslagen saldo én gat 1
        </label>
        <Button disabled={loading} className="h-10 px-4" style={{ backgroundColor: "#3B82F6" }}>
          {loading ? "Bezig…" : "Toon overzicht"}
        </Button>
      </form>
      {error && <div className="mb-4 font-semibold text-red-600">{error}</div>}
      {rows && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-6">
            <h2 className="text-xl font-semibold text-gray-900">{rows.length} accounts</h2>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={onlyGat1} onChange={(event) => setOnlyGat1(event.target.checked)} />
              Alleen accounts met gat 1 &gt; € 0,00
            </label>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-gray-600">Geen accounts.</p>
          ) : (
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <SortHeader label="Gebruiker" column="gebruiker" sort={sort} onSort={handleSort} align="right" />
                    <SortHeader label="Account" column="accountID" sort={sort} onSort={handleSort} />
                    <th className="px-3 py-2 text-left font-medium text-gray-600">FMS</th>
                    <SortHeader label="E-mail" column="email" sort={sort} onSort={handleSort} />
                    <SortHeader label="Stallingstegoed" column="saldo" sort={sort} onSort={handleSort} align="right" />
                    <SortHeader
                      label="Opgeslagen saldo"
                      column="saldoOpgeslagen"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                    />
                    <SortHeader label="Gat 1" column="gat1" sort={sort} onSort={handleSort} align="right" />
                    <SortHeader label="Transacties per type" column="transacties" sort={sort} onSort={handleSort} />
                    <SortHeader label="Gemeenten" column="gemeenten" sort={sort} onSort={handleSort} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {rows.map((row) => (
                    <tr key={row.accountID}>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.gebruiker == null ? (
                          <span className="text-gray-400" title="Account kan niet inloggen (systeemaccount)">
                            —
                          </span>
                        ) : (
                          money(row.gebruiker)
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs break-all">
                        <a
                          href={`/test/account-report?accountId=${encodeURIComponent(row.accountID)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 hover:underline"
                        >
                          {row.accountID}
                        </a>
                      </td>
                      <td className="px-3 py-2">
                        <a
                          href={fmsAccountUrl(row.accountID)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-700 hover:underline"
                        >
                          FMS
                        </a>
                      </td>
                      <td className="px-3 py-2">{row.email ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(row.saldo)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${Math.abs(row.saldo - row.saldoOpgeslagen) >= 0.005 ? "text-red-700" : "text-gray-500"}`}>
                        {money(row.saldoOpgeslagen)}
                      </td>
                      <td className={`px-3 py-2 text-right tabular-nums ${row.gat1 !== 0 ? "text-amber-700" : "text-gray-400"}`}>
                        {row.gat1 !== 0 ? money(row.gat1) : "—"}
                      </td>
                      <td className="px-3 py-2">{typeCounts(row)}</td>
                      <td className="px-3 py-2">{row.gemeenten.length > 0 ? row.gemeenten.join(", ") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default SaldoOverzichtPage;
