import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import {
  Alert,
  Box,
  Button,
  Paper,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Typography,
} from "@mui/material";
import Chart from "~/components/beheer/reports/Chart";
import { LoadingSpinner } from "../common/LoadingSpinner";
import type { StallingstatusDetail } from "~/types/stallingstatus";
import {
  CHAIN_COLOR,
  QueueChip,
  StatusChip,
  downloadCsv,
  formatAge,
  formatEuro,
  formatHour,
  formatSeconds,
  formatWhen,
} from "./format";

const TABS = ["Verloop", "Fouten", "Afgewezen", "Transacties", "Bezetting", "Financieel", "Dagtotalen"] as const;

function Empty({ colSpan, text = "Geen gegevens." }: { colSpan: number; text?: string }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan}>
        <Typography variant="body2" color="text.secondary">
          {text}
        </Typography>
      </TableCell>
    </TableRow>
  );
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 2, rowGap: 0.5 }}>
      {items.map(([label, value]) => (
        <React.Fragment key={label}>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography variant="body2">{value}</Typography>
        </React.Fragment>
      ))}
    </Box>
  );
}

function ChainStrip({ detail }: { detail: StallingstatusDetail }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, display: "flex", gap: 1, flexWrap: "wrap", alignItems: "stretch" }}>
      {detail.chain.map((step, i) => (
        <React.Fragment key={step.key}>
          {i > 0 && <Box sx={{ alignSelf: "center", color: "text.secondary" }}>›</Box>}
          <Box sx={{ flex: "1 1 160px", borderLeft: `4px solid ${CHAIN_COLOR[step.state]}`, pl: 1.5 }}>
            <Typography variant="subtitle2">
              {step.label} <span style={{ fontWeight: 400 }}>{formatWhen(step.lastAt)}</span>
            </Typography>
            <Typography variant="body2">{step.detail}</Typography>
            <Typography variant="caption" sx={{ color: CHAIN_COLOR[step.state] }}>
              {step.state}
            </Typography>
          </Box>
        </React.Fragment>
      ))}
    </Paper>
  );
}

function ConfigBlock({ detail }: { detail: StallingstatusDetail }) {
  const { config } = detail;
  return (
    <Paper variant="outlined" sx={{ p: 2, display: "flex", gap: 4, flexWrap: "wrap" }}>
      <Box sx={{ minWidth: 260 }}>
        <Typography variant="subtitle2" gutterBottom>
          Instellingen
        </Typography>
        <Facts
          items={[
            ["Bron stallingskosten", config.bronStallingskosten === "FMS" ? "FMS (extern)" : "VeiligStallen (intern)"],
            ["Tariefregels", config.tariefregels > 0 ? `${config.tariefregels}` : "geen"],
            ["Bron bezetting", config.bronBezettingsdata ?? "—"],
            ["Open vandaag", config.openingstijdenVandaag],
          ]}
        />
      </Box>
      <Box sx={{ minWidth: 300 }}>
        <Typography variant="subtitle2" gutterBottom>
          Secties
        </Typography>
        {config.sections.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Geen secties.
          </Typography>
        ) : (
          config.sections.map((s) => (
            <Typography key={s.externalId || s.titel} variant="body2" sx={{ opacity: s.actief ? 1 : 0.6 }}>
              {s.titel} · {s.externalId || "geen extern id"} · capaciteit {s.capaciteit ?? "—"}
              {s.actief ? "" : " · niet actief"}
            </Typography>
          ))
        )}
      </Box>
      <Box sx={{ minWidth: 300 }}>
        <Typography variant="subtitle2" gutterBottom>
          API-logins met toegang
        </Typography>
        {config.logins.length === 0 ? (
          <Typography variant="body2" color="error">
            Geen login heeft toegang tot deze stalling.
          </Typography>
        ) : (
          config.logins.map((l, i) => (
            <Typography key={`${l.login}-${i}`} variant="body2">
              {l.name} ({l.login || "geen login"}) · {l.permits} · {l.scope}
            </Typography>
          ))
        )}
      </Box>
    </Paper>
  );
}

function VerloopTab({ detail }: { detail: StallingstatusDetail }) {
  const { hours, operatorDelay, processingDelay } = detail.verloop;
  const series = [
    { name: "Ontvangen berichten", data: hours.map((h) => h.ontvangen) },
    { name: "Check-ins", data: hours.map((h) => h.checkins) },
    { name: "Check-outs", data: hours.map((h) => h.checkouts) },
    { name: "Opwaarderingen", data: hours.map((h) => h.opwaarderingen) },
    { name: "Fietskoppelingen", data: hours.map((h) => h.koppelingen) },
    { name: "Check-ins + check-outs vorige week", data: hours.map((h) => h.vorigeWeek) },
  ];
  const options = {
    chart: { id: "stallingstatus-verloop", toolbar: { show: false }, animations: { enabled: false } },
    xaxis: { categories: hours.map((h) => formatHour(h.hourStart)) },
    yaxis: { min: 0, forceNiceScale: true, labels: { formatter: (v: number) => String(Math.round(v)) } },
    stroke: { width: [2, 2, 2, 2, 2, 2], dashArray: [0, 0, 0, 0, 0, 6], curve: "straight" },
    colors: ["#0369a1", "#15803d", "#b45309", "#7c3aed", "#db2777", "#9ca3af"],
    legend: { position: "top" },
    tooltip: { shared: true },
  };
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Typography variant="body2" color="text.secondary">
        Afgelopen 24 uur per uur. Open vandaag: {detail.config.openingstijdenVandaag}. De grijze stippellijn is hetzelfde
        uur een week eerder.
      </Typography>
      <Chart type="line" options={options} series={series} height={320} />
      <Box sx={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <Box>
          <Typography variant="subtitle2" gutterBottom>
            Vertraging bij de exploitant
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
            Ontvangen min tijdstip van de gebeurtenis, berichten van de afgelopen 24 uur.
          </Typography>
          <Facts
            items={[
              ["Berichten", operatorDelay.count],
              ["Mediaan", formatSeconds(operatorDelay.medianSec)],
              ["95%", formatSeconds(operatorDelay.p95Sec)],
              ["Maximum", formatSeconds(operatorDelay.maxSec)],
              ["Tijdstip in de toekomst", operatorDelay.future],
            ]}
          />
        </Box>
        <Box>
          <Typography variant="subtitle2" gutterBottom>
            Verwerking in de wachtrij
          </Typography>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
            Verwerkt min ontvangen, berichten van de afgelopen 24 uur.
          </Typography>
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
        </Box>
      </Box>
    </Box>
  );
}

function FoutenTab({ detail }: { detail: StallingstatusDetail }) {
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Wachtrij</TableCell>
          <TableCell>Melding</TableCell>
          <TableCell align="right">Aantal</TableCell>
          <TableCell>Eerste</TableCell>
          <TableCell>Laatste</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {detail.fouten.map((f) => (
          <TableRow key={`${f.queue}-${f.pattern}`}>
            <TableCell>{f.queue}</TableCell>
            <TableCell sx={{ maxWidth: 600, wordBreak: "break-word" }}>{f.example}</TableCell>
            <TableCell align="right">{f.count}</TableCell>
            <TableCell>{formatWhen(f.firstAt)}</TableCell>
            <TableCell>{formatWhen(f.lastAt)}</TableCell>
          </TableRow>
        ))}
        {detail.fouten.length === 0 && <Empty colSpan={5} text="Geen wachtrijfouten in de afgelopen 7 dagen." />}
      </TableBody>
    </Table>
  );
}

function AfgewezenTab({ detail }: { detail: StallingstatusDetail }) {
  const { perStatus, rows } = detail.afgewezen;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Typography variant="body2" color="text.secondary">
        Aanroepen die de API weigerde voordat er iets in de wachtrij kwam (verkeerde login, onvoldoende rechten, ongeldige
        gegevens, verwijderd endpoint).
        {perStatus.length > 0
          ? ` Afgelopen 24 uur: ${perStatus.map((p) => `${p.count}× ${p.status}`).join(", ")}.`
          : " Afgelopen 24 uur: geen."}
      </Typography>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Tijdstip</TableCell>
            <TableCell>Status</TableCell>
            <TableCell>Login</TableCell>
            <TableCell>Aanroep en melding</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={`${r.at}-${i}`}>
              <TableCell>{formatWhen(r.at)}</TableCell>
              <TableCell>{r.status ?? "—"}</TableCell>
              <TableCell>{r.login ?? "—"}</TableCell>
              <TableCell sx={{ maxWidth: 700, wordBreak: "break-word" }}>{r.text.replace(/^\d{3} /, "")}</TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && <Empty colSpan={4} text="Geen geweigerde aanroepen." />}
        </TableBody>
      </Table>
    </Box>
  );
}

function TransactiesTab({ detail }: { detail: StallingstatusDetail }) {
  const t = detail.transacties;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Bezoeken controleren
        </Typography>
        <Facts
          items={[
            ["Open bezoeken", t.checks.openVisits],
            ["Oudste open check-in", formatWhen(t.checks.oldestOpenCheckin)],
            ["Opnieuw verstuurde transacties (24 uur)", t.checks.resentIds > 0 ? `${t.checks.resentIds} (max ${t.checks.maxPosts}× hetzelfde id)` : "0"],
            ["Eerste bericht was al een check-out (24 uur)", t.checks.checkoutWithoutCheckin],
          ]}
        />
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Open bezoeken zonder externaltransactionid ({t.openWithoutExternalIdTotal})
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1 }}>
          Bezoeken die via de oude API zijn gestart. Een v4-check-out met dezelfde pas en check-in sluit ze; wat overblijft
          moet handmatig worden uitgecheckt of via een controle.
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Pas</TableCell>
              <TableCell>Check-in</TableCell>
              <TableCell>Sectie</TableCell>
              <TableCell>Leeftijd</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {t.openWithoutExternalId.map((v) => (
              <TableRow key={v.id}>
                <TableCell>{v.pasId}</TableCell>
                <TableCell>{formatWhen(v.checkin)}</TableCell>
                <TableCell>{v.sectieId ?? "—"}</TableCell>
                <TableCell>{formatAge(v.checkin)}</TableCell>
              </TableRow>
            ))}
            {t.openWithoutExternalId.length === 0 && <Empty colSpan={4} />}
          </TableBody>
        </Table>
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Recente managed transacties
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Ontvangen</TableCell>
              <TableCell>Wachtrij</TableCell>
              <TableCell>Externaltransactionid</TableCell>
              <TableCell>Pas</TableCell>
              <TableCell>Check-in</TableCell>
              <TableCell>Check-out</TableCell>
              <TableCell align="right">Stallingskosten</TableCell>
              <TableCell>Foutmelding</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {t.recent.map((r) => (
              <TableRow key={r.queueId}>
                <TableCell>{formatWhen(r.receivedAt)}</TableCell>
                <TableCell>
                  <QueueChip state={r.state} />
                </TableCell>
                <TableCell>{r.externalTransactionId}</TableCell>
                <TableCell>{r.pasId ?? "—"}</TableCell>
                <TableCell>{formatWhen(r.checkin)}</TableCell>
                <TableCell>{r.checkout ? formatWhen(r.checkout) : "open"}</TableCell>
                <TableCell align="right">{formatEuro(r.stallingskosten)}</TableCell>
                <TableCell sx={{ maxWidth: 400, wordBreak: "break-word" }}>{r.error ?? ""}</TableCell>
              </TableRow>
            ))}
            {t.recent.length === 0 && <Empty colSpan={8} text="Nog geen managed transacties ontvangen." />}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}

function BezettingTab({ detail }: { detail: StallingstatusDetail }) {
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Sectie</TableCell>
          <TableCell>Extern id</TableCell>
          <TableCell align="right">Bezetting</TableCell>
          <TableCell align="right">Capaciteit</TableCell>
          <TableCell align="right">Open bezoeken</TableCell>
          <TableCell align="right">Verschil</TableCell>
          <TableCell>Laatst gemelde bezetting</TableCell>
          <TableCell>Laatste inventarisatie</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {detail.bezetting.sections.map((s) => (
          <TableRow key={s.externalId}>
            <TableCell>{s.titel}</TableCell>
            <TableCell>{s.externalId}</TableCell>
            <TableCell align="right">{s.bezetting}</TableCell>
            <TableCell align="right">{s.capaciteit ?? "—"}</TableCell>
            <TableCell align="right">{s.openVisits}</TableCell>
            <TableCell align="right" sx={{ color: s.verschil !== 0 ? "warning.main" : undefined }}>
              {s.verschil}
            </TableCell>
            <TableCell>
              {s.lastReported
                ? `${formatWhen(s.lastReported.at)} · ${s.lastReported.source ?? "?"} · ${s.lastReported.occupation ?? "—"}`
                : "—"}
            </TableCell>
            <TableCell>
              {s.lastInventory ? (
                <>
                  {formatWhen(s.lastInventory.at)} <QueueChip state={s.lastInventory.state} />
                </>
              ) : (
                "—"
              )}
            </TableCell>
          </TableRow>
        ))}
        {detail.bezetting.sections.length === 0 && <Empty colSpan={8} text="Geen secties met een extern id." />}
      </TableBody>
    </Table>
  );
}

function FinancieelTab({ detail }: { detail: StallingstatusDetail }) {
  const f = detail.financieel;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <Box sx={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <Box>
          <Typography variant="subtitle2" gutterBottom>
            Afgelopen 7 dagen
          </Typography>
          <Facts
            items={[
              ["Stallingskosten (uitgecheckt)", formatEuro(f.totals.stallingskosten)],
              ["Betaald in de stalling", formatEuro(f.totals.betaaldInStalling)],
              ["Opwaarderingen ontvangen en verwerkt", formatEuro(f.totals.opwaarderingenOntvangen)],
              ["Opwaarderingen wachtend", formatEuro(f.totals.opwaarderingenWacht)],
              ["Opwaarderingen in fout", formatEuro(f.totals.opwaarderingenFout)],
            ]}
          />
        </Box>
        <Box>
          <Typography variant="subtitle2" gutterBottom>
            Geboekt in financialtransactions (7 dagen)
          </Typography>
          {f.totals.geboekt.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Niets geboekt.
            </Typography>
          ) : (
            <Facts items={f.totals.geboekt.map((g) => [g.code, `${g.count}× · ${formatEuro(g.amount)}`])} />
          )}
        </Box>
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Financiële transacties (30 dagen)
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Datum</TableCell>
              <TableCell>Code</TableCell>
              <TableCell align="right">Bedrag</TableCell>
              <TableCell>Account</TableCell>
              <TableCell>Transactie</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {f.transactions.map((r, i) => (
              <TableRow key={`${r.at}-${i}`}>
                <TableCell>{formatWhen(r.at)}</TableCell>
                <TableCell>{r.code}</TableCell>
                <TableCell align="right">{formatEuro(r.amount)}</TableCell>
                <TableCell>{r.accountId ?? "—"}</TableCell>
                <TableCell>{r.transactionId ?? "—"}</TableCell>
              </TableRow>
            ))}
            {f.transactions.length === 0 && <Empty colSpan={5} />}
          </TableBody>
        </Table>
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Opwaarderingen die wachten of in fout staan
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Ontvangen</TableCell>
              <TableCell>Pas</TableCell>
              <TableCell align="right">Bedrag</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Foutmelding</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {f.betalingen.map((r, i) => (
              <TableRow key={`${r.receivedAt}-${i}`}>
                <TableCell>{formatWhen(r.receivedAt)}</TableCell>
                <TableCell>{r.passId}</TableCell>
                <TableCell align="right">{formatEuro(r.amount)}</TableCell>
                <TableCell>
                  <QueueChip state={r.state} />
                </TableCell>
                <TableCell sx={{ maxWidth: 400, wordBreak: "break-word" }}>{r.error ?? ""}</TableCell>
              </TableRow>
            ))}
            {f.betalingen.length === 0 && <Empty colSpan={5} />}
          </TableBody>
        </Table>
      </Box>

      <Box>
        <Typography variant="subtitle2" gutterBottom>
          Fietskoppelingen die wachten of in fout staan
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Ontvangen</TableCell>
              <TableCell>Pas</TableCell>
              <TableCell>Fiets</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Foutmelding</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {f.koppelingen.map((r, i) => (
              <TableRow key={`${r.receivedAt}-${i}`}>
                <TableCell>{formatWhen(r.receivedAt)}</TableCell>
                <TableCell>{r.passId}</TableCell>
                <TableCell>{r.barcode}</TableCell>
                <TableCell>
                  <QueueChip state={r.state} />
                </TableCell>
                <TableCell sx={{ maxWidth: 400, wordBreak: "break-word" }}>{r.error ?? ""}</TableCell>
              </TableRow>
            ))}
            {f.koppelingen.length === 0 && <Empty colSpan={5} />}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}

function DagtotalenTab({ detail }: { detail: StallingstatusDetail }) {
  const header = ["Dag", "Ontvangen", "Check-ins", "Check-outs", "Fouten", "Afgewezen", "Opwaarderingen", "Opwaardering bedrag", "Stallingskosten"];
  const rows = detail.dagtotalen.map((d) => [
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
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <Box>
        <Button
          variant="outlined"
          size="small"
          onClick={() => downloadCsv(`stallingstatus-${detail.stalling.stallingsId}-dagtotalen.csv`, header, rows)}
        >
          Download CSV
        </Button>
      </Box>
      <Table size="small">
        <TableHead>
          <TableRow>
            {header.map((h, i) => (
              <TableCell key={h} align={i === 0 ? "left" : "right"}>
                {h}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {detail.dagtotalen.map((d) => (
            <TableRow key={d.day}>
              <TableCell>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString("nl-NL", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</TableCell>
              <TableCell align="right">{d.ontvangen}</TableCell>
              <TableCell align="right">{d.checkins}</TableCell>
              <TableCell align="right">{d.checkouts}</TableCell>
              <TableCell align="right">{d.fouten}</TableCell>
              <TableCell align="right">{d.afgewezen}</TableCell>
              <TableCell align="right">{d.opwaarderingen}</TableCell>
              <TableCell align="right">{formatEuro(d.opwaarderingBedrag)}</TableCell>
              <TableCell align="right">{formatEuro(d.stallingskosten)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

const StallingstatusDetailComponent: React.FC<{ stallingsId: string }> = ({ stallingsId }) => {
  const { data: session } = useSession();
  const [detail, setDetail] = useState<StallingstatusDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/protected/operator-dashboard/${encodeURIComponent(stallingsId)}`);
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error?: string }).error ?? response.statusText);
      setDetail(body as StallingstatusDetail);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Onbekende fout");
    } finally {
      setLoading(false);
    }
  }, [stallingsId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canEdit = !!detail?.stalling.siteId && detail.stalling.siteId === session?.user?.activeContactId;

  return (
    <Box sx={{ p: 3, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box>
        <Link href="/beheer/stallingstatus" className="text-sm text-sky-700 hover:underline">
          ← Stallingstatus
        </Link>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      {loading && !detail && <LoadingSpinner />}
      {detail && (
        <>
          <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
            <Typography variant="h4">{detail.stalling.title}</Typography>
            <StatusChip status={detail.stalling.status} reasons={detail.stalling.reasons} />
            <Box sx={{ flexGrow: 1 }} />
            {canEdit && (
              <Button variant="text" href={`/beheer/fietsenstallingen/${detail.stalling.id}`}>
                Stalling bewerken
              </Button>
            )}
            <Button variant="outlined" onClick={() => void load()} disabled={loading}>
              Vernieuwen
            </Button>
          </Box>
          <Typography color="text.secondary">
            {[detail.stalling.plaats, detail.stalling.stallingsId, detail.stalling.exploitant].filter(Boolean).join(" · ")}
            {detail.stalling.reasons.length > 0 ? ` · ${detail.stalling.reasons.join(", ")}` : ""}
            {!detail.stalling.hasV4Traffic ? " · nog geen v4-verkeer" : ""}
          </Typography>

          <ConfigBlock detail={detail} />
          <ChainStrip detail={detail} />

          <Tabs value={tab} onChange={(_, value: number) => setTab(value)} variant="scrollable">
            {TABS.map((label) => (
              <Tab key={label} label={label} />
            ))}
          </Tabs>
          <Box>
            {tab === 0 && <VerloopTab detail={detail} />}
            {tab === 1 && <FoutenTab detail={detail} />}
            {tab === 2 && <AfgewezenTab detail={detail} />}
            {tab === 3 && <TransactiesTab detail={detail} />}
            {tab === 4 && <BezettingTab detail={detail} />}
            {tab === 5 && <FinancieelTab detail={detail} />}
            {tab === 6 && <DagtotalenTab detail={detail} />}
          </Box>
        </>
      )}
    </Box>
  );
};

export default StallingstatusDetailComponent;
