import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Tab, Tabs } from "@mui/material";
import { FiArrowLeft, FiDownload, FiEdit2, FiRefreshCw } from "react-icons/fi";
import Chart from "~/components/beheer/reports/Chart";
import { LoadingSpinner } from "../common/LoadingSpinner";
import { Button, buttonClassName } from "~/components/common/Button";
import { PageHeader } from "~/components/common/PageHeader";
import { Table, type Column } from "~/components/common/Table";
import { VERLOOP_WINDOWS, verloopWindow, type StallingstatusDetail, type VerloopWindow } from "~/types/stallingstatus";
import {
  CHAIN_COLOR,
  ErrorMessage,
  QueueChip,
  StatusChip,
  downloadCsv,
  formatAge,
  formatChartHour,
  formatEuro,
  formatSeconds,
  formatWhen,
} from "./format";

const TABS = ["Verloop", "Fouten", "Afgewezen", "Transacties", "Bezetting", "Financieel", "Dagtotalen"] as const;

type Detail = StallingstatusDetail;
type TransactieRow = Detail["transacties"]["recent"][number];
type OpenVisitRow = Detail["transacties"]["openWithoutExternalId"][number];
type ErrorRow = Detail["fouten"][number];
type RejectedRow = Detail["afgewezen"]["rows"][number];
type SectionRow = Detail["bezetting"]["sections"][number];
type FinancialRow = Detail["financieel"]["transactions"][number];
type BetalingRow = Detail["financieel"]["betalingen"][number];
type KoppelingRow = Detail["financieel"]["koppelingen"][number];
type DayRow = Detail["dagtotalen"][number];

const cardClassName = "rounded-lg border border-gray-200 bg-white p-4";
const wrapClassName = "max-w-xl break-words";
const nowrap = "whitespace-nowrap";
const numeric = "text-right whitespace-nowrap";

function SectionTitle({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="mb-2">
      <h2 className="text-base font-semibold text-gray-900">{children}</h2>
      {note && <p className="mt-0.5 text-sm text-gray-500">{note}</p>}
    </div>
  );
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {items.map(([label, value]) => (
        <React.Fragment key={label}>
          <dt className="text-gray-500">{label}</dt>
          <dd className="text-gray-900">{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

function ChainStrip({ detail }: { detail: Detail }) {
  return (
    <div className={`${cardClassName} flex flex-wrap items-stretch gap-2`}>
      {detail.chain.map((step, i) => (
        <React.Fragment key={step.key}>
          {i > 0 && <div className="self-center text-gray-400">›</div>}
          <div className="min-w-[160px] flex-1 pl-3" style={{ borderLeft: `4px solid ${CHAIN_COLOR[step.state]}` }}>
            <div className="text-sm font-semibold text-gray-900">
              {step.label} <span className="font-normal text-gray-600">{formatWhen(step.lastAt)}</span>
            </div>
            <div className="text-sm text-gray-700">{step.detail}</div>
            <div className="text-xs" style={{ color: CHAIN_COLOR[step.state] }}>
              {step.state}
            </div>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

function ConfigBlock({ detail }: { detail: Detail }) {
  const { config } = detail;
  return (
    <div className={`${cardClassName} flex flex-wrap gap-8`}>
      <div className="min-w-[260px]">
        <SectionTitle>Instellingen</SectionTitle>
        <Facts
          items={[
            ["Bron stallingskosten", config.bronStallingskosten === "FMS" ? "FMS (extern)" : "VeiligStallen (intern)"],
            ["Tariefregels", config.tariefregels > 0 ? `${config.tariefregels}` : "geen"],
            ["Bron bezetting", config.bronBezettingsdata ?? "—"],
            ["Open vandaag", config.openingstijdenVandaag],
          ]}
        />
      </div>
      <div className="min-w-[300px]">
        <SectionTitle>Secties</SectionTitle>
        {config.sections.length === 0 ? (
          <p className="text-sm text-gray-500">Geen secties.</p>
        ) : (
          config.sections.map((s) => (
            <p key={s.externalId || s.titel} className={`text-sm ${s.actief ? "text-gray-900" : "text-gray-500"}`}>
              {s.titel} · {s.externalId || "geen extern id"} · capaciteit {s.capaciteit ?? "—"}
              {s.actief ? "" : " · niet actief"}
            </p>
          ))
        )}
      </div>
      <div className="min-w-[300px]">
        <SectionTitle>API-logins met toegang</SectionTitle>
        {config.logins.length === 0 ? (
          <p className="text-sm text-red-700">Geen login heeft toegang tot deze stalling.</p>
        ) : (
          config.logins.map((l, i) => (
            <p key={`${l.login}-${i}`} className="text-sm text-gray-900">
              {l.name} ({l.login || "geen login"}) · {l.permits} · {l.scope}
            </p>
          ))
        )}
      </div>
    </div>
  );
}

function VerloopTab({
  detail,
  hours,
  onHours,
  loading,
}: {
  detail: Detail;
  hours: VerloopWindow;
  onHours: (hours: VerloopWindow) => void;
  loading: boolean;
}) {
  const { hours: points, operatorDelay, processingDelay, truncated, rowCap, windowHours } = detail.verloop;
  const series = [
    { name: "Ontvangen berichten", data: points.map((h) => h.ontvangen) },
    { name: "Check-ins", data: points.map((h) => h.checkins) },
    { name: "Check-outs", data: points.map((h) => h.checkouts) },
    { name: "Opwaarderingen", data: points.map((h) => h.opwaarderingen) },
    { name: "Fietskoppelingen", data: points.map((h) => h.koppelingen) },
  ];
  const options = {
    chart: { id: "stallingstatus-verloop", toolbar: { show: false }, animations: { enabled: false } },
    xaxis: {
      categories: points.map((h) => formatChartHour(h.hourStart, windowHours)),
      labels: { rotate: windowHours > 24 ? -45 : 0, hideOverlappingLabels: true },
    },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => String(Math.round(v)) } },
    stroke: { width: [2, 2, 2, 2, 2], curve: "straight" },
    colors: ["#0369a1", "#15803d", "#b45309", "#7c3aed", "#db2777"],
    legend: { position: "top" },
    tooltip: { shared: true },
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-700" htmlFor="stallingstatus-window">
          Periode
          <select
            id="stallingstatus-window"
            className="rounded border border-gray-300 bg-white px-2 py-1"
            value={hours}
            disabled={loading}
            onChange={(event) => onHours(verloopWindow(event.target.value))}
          >
            {VERLOOP_WINDOWS.map((value) => (
              <option key={value} value={value}>
                Laatste {value} uur
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-gray-500">
          Per uur. Open vandaag: {detail.config.openingstijdenVandaag}.{loading ? " Laden…" : ""}
        </p>
      </div>
      {truncated.length > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Afgekapt op {rowCap.toLocaleString("nl-NL")} rijen: {truncated.join(", ")}. De oudste uren in deze periode ontbreken.
        </p>
      )}
      <div className={cardClassName}>
        <Chart type="line" options={options} series={series} height={320} />
      </div>
      <div className="flex flex-wrap gap-8">
        <div>
          <SectionTitle note={`Ontvangen min tijdstip van de gebeurtenis, berichten van de afgelopen ${windowHours} uur.`}>
            Vertraging bij de exploitant
          </SectionTitle>
          <Facts
            items={[
              ["Berichten", operatorDelay.count],
              ["Mediaan", formatSeconds(operatorDelay.medianSec)],
              ["95%", formatSeconds(operatorDelay.p95Sec)],
              ["Maximum", formatSeconds(operatorDelay.maxSec)],
              ["Tijdstip in de toekomst", operatorDelay.future],
            ]}
          />
        </div>
        <div>
          <SectionTitle note={`Verwerkt min ontvangen, berichten van de afgelopen ${windowHours} uur.`}>
            Verwerking in de wachtrij
          </SectionTitle>
          <Facts
            items={[
              ["Verwerkt", processingDelay.count],
              ["Mediaan", formatSeconds(processingDelay.medianSec)],
              ["95%", formatSeconds(processingDelay.p95Sec)],
              ["Maximum", formatSeconds(processingDelay.maxSec)],
              ["Wachten nu", processingDelay.waiting],
              ["Oudste wachtende", processingDelay.oldestWaitingAt ? formatAge(processingDelay.oldestWaitingAt) : "—"],
            ]}
          />
        </div>
      </div>
    </div>
  );
}

function FoutenTab({ detail }: { detail: Detail }) {
  const columns: Column<ErrorRow>[] = [
    { header: "Wachtrij", accessor: "queue" },
    { header: "Melding", accessor: "example", className: wrapClassName },
    { header: "Aantal", accessor: "count", className: numeric },
    { header: "Eerste", accessor: (f) => formatWhen(f.firstAt), className: nowrap },
    { header: "Laatste", accessor: (f) => formatWhen(f.lastAt), className: nowrap },
  ];
  return <Table columns={columns} data={detail.fouten} emptyMessage="Geen wachtrijfouten in de afgelopen 7 dagen." />;
}

function AfgewezenTab({ detail }: { detail: Detail }) {
  const { perStatus, rows } = detail.afgewezen;
  const columns: Column<RejectedRow>[] = [
    { header: "Tijdstip", accessor: (r) => formatWhen(r.at), className: nowrap },
    { header: "Status", accessor: "status" },
    { header: "Login", accessor: "login" },
    { header: "Aanroep en melding", accessor: (r) => r.text.replace(/^\d{3} /, ""), className: wrapClassName },
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-gray-500">
        Aanroepen die de API weigerde voordat er iets in de wachtrij kwam (verkeerde login, onvoldoende rechten, ongeldige
        gegevens, verwijderd endpoint).
        {perStatus.length > 0
          ? ` Afgelopen 24 uur: ${perStatus.map((p) => `${p.count}× ${p.status}`).join(", ")}.`
          : " Afgelopen 24 uur: geen."}
      </p>
      <Table columns={columns} data={rows} emptyMessage="Geen geweigerde aanroepen." />
    </div>
  );
}

function TransactiesTab({ detail }: { detail: Detail }) {
  const t = detail.transacties;
  const openColumns: Column<OpenVisitRow>[] = [
    { header: "Pas", accessor: "pasId" },
    { header: "Check-in", accessor: (v) => formatWhen(v.checkin), className: nowrap },
    { header: "Sectie", accessor: "sectieId" },
    { header: "Leeftijd", accessor: (v) => formatAge(v.checkin), className: nowrap },
  ];
  const recentColumns: Column<TransactieRow>[] = [
    { header: "Ontvangen", accessor: (r) => formatWhen(r.receivedAt), className: nowrap },
    { header: "Wachtrij", accessor: (r) => <QueueChip state={r.state} />, className: nowrap },
    { header: "Externaltransactionid", accessor: "externalTransactionId", className: nowrap },
    { header: "Pas", accessor: "pasId" },
    { header: "Check-in", accessor: (r) => formatWhen(r.checkin), className: nowrap },
    { header: "Check-out", accessor: (r) => (r.checkout ? formatWhen(r.checkout) : "open"), className: nowrap },
    { header: "Stallingskosten", accessor: (r) => formatEuro(r.stallingskosten), className: numeric },
    { header: "Foutmelding", accessor: "error", className: wrapClassName },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <SectionTitle>Bezoeken controleren</SectionTitle>
        <Facts
          items={[
            ["Open bezoeken", t.checks.openVisits],
            ["Oudste open check-in", formatWhen(t.checks.oldestOpenCheckin)],
            [
              `Opnieuw verstuurde transacties (${detail.verloop.windowHours} uur)`,
              t.checks.resentIds > 0 ? `${t.checks.resentIds} (max ${t.checks.maxPosts}× hetzelfde id)` : "0",
            ],
            [`Eerste bericht was al een check-out (${detail.verloop.windowHours} uur)`, t.checks.checkoutWithoutCheckin],
          ]}
        />
      </div>

      <div>
        <SectionTitle note="Bezoeken die via de oude API zijn gestart. Een v4-check-out met dezelfde pas en check-in sluit ze; wat overblijft moet handmatig worden uitgecheckt of via een controle.">
          Open bezoeken zonder externaltransactionid ({t.openWithoutExternalIdTotal})
        </SectionTitle>
        <Table columns={openColumns} data={t.openWithoutExternalId} emptyMessage="Geen gegevens." />
      </div>

      <div>
        <SectionTitle>Recente managed transacties</SectionTitle>
        <Table columns={recentColumns} data={t.recent} emptyMessage="Nog geen managed transacties ontvangen." />
      </div>
    </div>
  );
}

function BezettingTab({ detail }: { detail: Detail }) {
  const columns: Column<SectionRow>[] = [
    { header: "Sectie", accessor: "titel" },
    { header: "Extern id", accessor: "externalId" },
    { header: "Bezetting", accessor: "bezetting", className: numeric },
    { header: "Capaciteit", accessor: "capaciteit", className: numeric },
    { header: "Open bezoeken", accessor: "openVisits", className: numeric },
    {
      header: "Verschil",
      accessor: (s) => <span className={s.verschil !== 0 ? "font-medium text-amber-700" : undefined}>{s.verschil}</span>,
      className: "text-right",
    },
    {
      header: "Laatst gemelde bezetting",
      accessor: (s) =>
        s.lastReported
          ? `${formatWhen(s.lastReported.at)} · ${s.lastReported.source ?? "?"} · ${s.lastReported.occupation ?? "—"}`
          : "—",
    },
    {
      header: "Laatste inventarisatie",
      accessor: (s) =>
        s.lastInventory ? (
          <span className="inline-flex items-center gap-2">
            {formatWhen(s.lastInventory.at)} <QueueChip state={s.lastInventory.state} />
          </span>
        ) : (
          "—"
        ),
    },
  ];
  return <Table columns={columns} data={detail.bezetting.sections} emptyMessage="Geen secties met een extern id." />;
}

function FinancieelTab({ detail }: { detail: Detail }) {
  const f = detail.financieel;
  const transactionColumns: Column<FinancialRow>[] = [
    { header: "Datum", accessor: (r) => formatWhen(r.at), className: nowrap },
    { header: "Code", accessor: "code" },
    { header: "Bedrag", accessor: (r) => formatEuro(r.amount), className: numeric },
    { header: "Account", accessor: "accountId" },
    { header: "Transactie", accessor: "transactionId" },
  ];
  const betalingColumns: Column<BetalingRow>[] = [
    { header: "Ontvangen", accessor: (r) => formatWhen(r.receivedAt), className: nowrap },
    { header: "Pas", accessor: "passId" },
    { header: "Bedrag", accessor: (r) => formatEuro(r.amount), className: numeric },
    { header: "Status", accessor: (r) => <QueueChip state={r.state} />, className: nowrap },
    { header: "Foutmelding", accessor: "error", className: wrapClassName },
  ];
  const koppelingColumns: Column<KoppelingRow>[] = [
    { header: "Ontvangen", accessor: (r) => formatWhen(r.receivedAt), className: nowrap },
    { header: "Pas", accessor: "passId" },
    { header: "Fiets", accessor: "barcode" },
    { header: "Status", accessor: (r) => <QueueChip state={r.state} />, className: nowrap },
    { header: "Foutmelding", accessor: "error", className: wrapClassName },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-8">
        <div>
          <SectionTitle>Afgelopen 7 dagen</SectionTitle>
          <Facts
            items={[
              ["Stallingskosten (uitgecheckt)", formatEuro(f.totals.stallingskosten)],
              ["Betaald in de stalling", formatEuro(f.totals.betaaldInStalling)],
              ["Opwaarderingen ontvangen en verwerkt", formatEuro(f.totals.opwaarderingenOntvangen)],
              ["Opwaarderingen wachtend", formatEuro(f.totals.opwaarderingenWacht)],
              ["Opwaarderingen in fout", formatEuro(f.totals.opwaarderingenFout)],
            ]}
          />
        </div>
        <div>
          <SectionTitle>Geboekt in financialtransactions (7 dagen)</SectionTitle>
          {f.totals.geboekt.length === 0 ? (
            <p className="text-sm text-gray-500">Niets geboekt.</p>
          ) : (
            <Facts items={f.totals.geboekt.map((g) => [g.code, `${g.count}× · ${formatEuro(g.amount)}`])} />
          )}
        </div>
      </div>

      <div>
        <SectionTitle>Financiële transacties (30 dagen)</SectionTitle>
        <Table columns={transactionColumns} data={f.transactions} emptyMessage="Geen gegevens." />
      </div>

      <div>
        <SectionTitle>Opwaarderingen die wachten of in fout staan</SectionTitle>
        <Table columns={betalingColumns} data={f.betalingen} emptyMessage="Geen gegevens." />
      </div>

      <div>
        <SectionTitle>Fietskoppelingen die wachten of in fout staan</SectionTitle>
        <Table columns={koppelingColumns} data={f.koppelingen} emptyMessage="Geen gegevens." />
      </div>
    </div>
  );
}

function DagtotalenTab({ detail }: { detail: Detail }) {
  const header = ["Dag", "Ontvangen", "Check-ins", "Check-outs", "Fouten", "Afgewezen", "Opwaarderingen", "Opwaardering bedrag", "Stallingskosten"];
  const csvRows = detail.dagtotalen.map((d) => [
    d.day,
    d.ontvangen,
    d.checkins,
    d.checkouts,
    d.fouten,
    d.afgewezen,
    d.opwaarderingen,
    d.opwaarderingBedrag,
    d.stallingskosten,
  ]);
  const columns: Column<DayRow>[] = [
    {
      header: "Dag",
      accessor: (d) =>
        new Date(`${d.day}T12:00:00Z`).toLocaleDateString("nl-NL", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }),
    },
    { header: "Ontvangen", accessor: "ontvangen", className: numeric },
    { header: "Check-ins", accessor: "checkins", className: numeric },
    { header: "Check-outs", accessor: "checkouts", className: numeric },
    { header: "Fouten", accessor: "fouten", className: numeric },
    { header: "Afgewezen", accessor: "afgewezen", className: numeric },
    { header: "Opwaarderingen", accessor: "opwaarderingen", className: numeric },
    { header: "Opwaardering bedrag", accessor: (d) => formatEuro(d.opwaarderingBedrag), className: numeric },
    { header: "Stallingskosten", accessor: (d) => formatEuro(d.stallingskosten), className: numeric },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Button
          variant="secondary"
          size="sm"
          icon={FiDownload}
          onClick={() => downloadCsv(`stallingstatus-${detail.stalling.stallingsId}-dagtotalen.csv`, header, csvRows)}
        >
          Download CSV
        </Button>
      </div>
      <Table columns={columns} data={detail.dagtotalen} emptyMessage="Geen gegevens." />
    </div>
  );
}

const StallingstatusDetailComponent: React.FC<{ stallingsId: string }> = ({ stallingsId }) => {
  const { data: session } = useSession();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState(0);
  const [hours, setHours] = useState<VerloopWindow>(24);
  const requestRef = useRef(0);

  const load = useCallback(async (windowHours: VerloopWindow) => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/protected/operator-dashboard/${encodeURIComponent(stallingsId)}?hours=${windowHours}`,
      );
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
      if (request !== requestRef.current) return;
      setDetail(body as Detail);
    } catch (e) {
      if (request !== requestRef.current) return;
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [stallingsId]);

  useEffect(() => {
    void load(hours);
  }, [load, hours]);

  const canEdit = !!detail?.stalling.siteId && detail.stalling.siteId === session?.user?.activeContactId;

  return (
    <div>
      <Link href="/beheer/stallingstatus" className="mb-4 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
        <FiArrowLeft className="h-4 w-4" aria-hidden />
        Stallingstatus
      </Link>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {loading && !detail && <LoadingSpinner message="Stalling laden" />}
      {detail && (
        <>
          <PageHeader
            title={
              <span className="inline-flex flex-wrap items-center gap-3">
                {detail.stalling.title}
                <StatusChip status={detail.stalling.status} reasons={detail.stalling.reasons} />
              </span>
            }
            description={
              <>
                {[detail.stalling.plaats, detail.stalling.stallingsId, detail.stalling.exploitant].filter(Boolean).join(" · ")}
                {detail.stalling.reasons.length > 0 ? ` · ${detail.stalling.reasons.join(", ")}` : ""}
                {!detail.stalling.hasV4Traffic ? " · nog geen v4-verkeer" : ""}
              </>
            }
            actions={
              <>
                {canEdit && (
                  <Link href={`/beheer/fietsenstallingen/${detail.stalling.id}`} className={buttonClassName("secondary")}>
                    <FiEdit2 className="h-4 w-4" aria-hidden />
                    Stalling bewerken
                  </Link>
                )}
                <Button variant="secondary" icon={FiRefreshCw} onClick={() => void load(hours)} disabled={loading}>
                  Vernieuwen
                </Button>
              </>
            }
          />

          <div className="flex flex-col gap-4">
            <ConfigBlock detail={detail} />
            <ChainStrip detail={detail} />

            <Tabs value={tab} onChange={(_, value: number) => setTab(value)} variant="scrollable">
              {TABS.map((label) => (
                <Tab key={label} label={label} />
              ))}
            </Tabs>
            <div>
              {tab === 0 && <VerloopTab detail={detail} hours={hours} onHours={setHours} loading={loading} />}
              {tab === 1 && <FoutenTab detail={detail} />}
              {tab === 2 && <AfgewezenTab detail={detail} />}
              {tab === 3 && <TransactiesTab detail={detail} />}
              {tab === 4 && <BezettingTab detail={detail} />}
              {tab === 5 && <FinancieelTab detail={detail} />}
              {tab === 6 && <DagtotalenTab detail={detail} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default StallingstatusDetailComponent;
