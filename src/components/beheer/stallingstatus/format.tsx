import React from "react";
import { Chip, Tooltip } from "@mui/material";
import type { ChainStepState, QueueRowState, StallingStatus } from "~/types/stallingstatus";

const TZ = "Europe/Amsterdam";

export function formatWhen(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("nl-NL", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Time only when today, otherwise date and time. */
export function formatRecent(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const day = (d: Date) => d.toLocaleDateString("nl-NL", { timeZone: TZ });
  if (day(date) === day(new Date())) {
    return date.toLocaleTimeString("nl-NL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  }
  return formatWhen(value);
}

export function formatHour(value: string): string {
  return new Date(value).toLocaleTimeString("nl-NL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

export function formatEuro(value: number | null | undefined): string {
  if (value == null) return "—";
  return value.toLocaleString("nl-NL", { style: "currency", currency: "EUR" });
}

export function formatSeconds(value: number | null | undefined): string {
  if (value == null) return "—";
  if (value < 60) return `${value} s`;
  if (value < 3600) return `${Math.floor(value / 60)} min ${value % 60} s`;
  if (value < 86400) return `${Math.floor(value / 3600)} u ${Math.floor((value % 3600) / 60)} min`;
  return `${Math.floor(value / 86400)} d ${Math.floor((value % 86400) / 3600)} u`;
}

export function formatAge(value: string | null | undefined): string {
  if (!value) return "—";
  return formatSeconds(Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000)));
}

const STATUS_COLOR: Record<StallingStatus, "error" | "warning" | "success"> = {
  fout: "error",
  aandacht: "warning",
  "in orde": "success",
};

export function StatusChip({ status, reasons }: { status: StallingStatus; reasons?: string[] }) {
  const label = reasons && reasons.length > 0 && status !== "in orde" ? `${status} (${reasons.length})` : status;
  const chip = <Chip size="small" color={STATUS_COLOR[status]} label={label} />;
  if (!reasons || reasons.length === 0) return chip;
  return (
    <Tooltip title={reasons.join(", ")}>
      <span>{chip}</span>
    </Tooltip>
  );
}

const QUEUE_COLOR: Record<QueueRowState, "default" | "success" | "error"> = {
  wacht: "default",
  verwerkt: "success",
  fout: "error",
};

export function QueueChip({ state }: { state: QueueRowState }) {
  return <Chip size="small" variant="outlined" color={QUEUE_COLOR[state]} label={state} />;
}

export const CHAIN_COLOR: Record<ChainStepState, string> = {
  klaar: "#15803d",
  fout: "#b91c1c",
  wacht: "#b45309",
  aandacht: "#b45309",
  "geen verkeer": "#6b7280",
};

/** Semicolon separated with decimal comma, as Excel in nl-NL expects. */
export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const cell = (value: string | number) => {
    const text = typeof value === "number" ? String(value).replace(".", ",") : value;
    return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [header, ...rows].map((row) => row.map(cell).join(";")).join("\r\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
