/** Pages in the old ColdFusion FMS backend. FMS has its own login. */
const FMS_SECURE = "https://fms.veiligstallen.nl/secure/index.cfm";

/** Account detail; "Huidig stallingstegoed" there is the stored accounts.saldo, not recalculated. */
export function fmsAccountUrl(accountID: string): string {
  return `${FMS_SECURE}?module=accounts&view=&mode=edit&itemID=${encodeURIComponent(accountID)}`;
}

/** Accounts with a negative stored saldo. */
export const FMS_NEGATIEVE_SALDOS_URL = `${FMS_SECURE}?module=accounts&view=&mode=creditors`;
