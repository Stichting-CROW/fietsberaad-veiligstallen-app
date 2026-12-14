export const SALDO_ANALYSE_SCOPES = ["zonder_gouda", "gouda", "alles"] as const;
export type SaldoAnalyseScope = (typeof SALDO_ANALYSE_SCOPES)[number];

export const SALDO_ANALYSE_SCOPE_LABELS: Record<SaldoAnalyseScope, string> = {
  zonder_gouda: "Zonder Gouda Nieuwe Markt",
  gouda: "Alleen Gouda Nieuwe Markt",
  alles: "Alle accounts",
};

/** Stalling Nieuwe Markt Gouda (hidden, receives the FMS traffic) and Fietsenstalling Nieuwe Markt. */
export const GOUDA_STALLINGEN = ["2801_011", "2801_012"] as const;

export function isSaldoAnalyseScope(value: unknown): value is SaldoAnalyseScope {
  return typeof value === "string" && (SALDO_ANALYSE_SCOPES as readonly string[]).includes(value);
}

export const SALDO_ANALYSE_TESTACCOUNTS = ["zonder", "met"] as const;
export type SaldoAnalyseTestaccounts = (typeof SALDO_ANALYSE_TESTACCOUNTS)[number];

export const SALDO_ANALYSE_TESTACCOUNTS_LABELS: Record<SaldoAnalyseTestaccounts, string> = {
  zonder: "Zonder testaccounts",
  met: "Met testaccounts",
};

export const SALDO_BEREKENINGEN = ["coldfusion", "altijd_historisch"] as const;
export type SaldoBerekening = (typeof SALDO_BEREKENINGEN)[number];

export const SALDO_BEREKENING_LABELS: Record<SaldoBerekening, string> = {
  coldfusion: "ColdFusion-berekening",
  altijd_historisch: "Historische saldi altijd meetellen",
};

export function isSaldoBerekening(value: unknown): value is SaldoBerekening {
  return typeof value === "string" && (SALDO_BEREKENINGEN as readonly string[]).includes(value);
}

export function isSaldoAnalyseTestaccounts(value: unknown): value is SaldoAnalyseTestaccounts {
  return typeof value === "string" && (SALDO_ANALYSE_TESTACCOUNTS as readonly string[]).includes(value);
}
