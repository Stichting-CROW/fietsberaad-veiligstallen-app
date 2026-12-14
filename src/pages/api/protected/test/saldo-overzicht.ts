import { type NextApiRequest, type NextApiResponse } from "next";
import { loadSaldoOverzicht, type SaldoOverzicht } from "~/server/services/test/saldo-overzicht";
import { ensurePassReportAccess } from "~/server/services/test/pass-report-shared";
import {
  SALDO_ANALYSE_SCOPES,
  SALDO_ANALYSE_TESTACCOUNTS,
  SALDO_BEREKENINGEN,
  isSaldoAnalyseScope,
  isSaldoAnalyseTestaccounts,
  isSaldoBerekening,
} from "~/server/services/test/saldo-analyse-scope";

export type { SaldoOverzicht };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<SaldoOverzicht | { error: string }>
) {
  if (!(await ensurePassReportAccess(req, res))) return;

  const scope = req.query.scope ?? "zonder_gouda";
  if (!isSaldoAnalyseScope(scope)) {
    res.status(400).json({ error: `Ongeldige scope. Toegestaan: ${SALDO_ANALYSE_SCOPES.join(", ")}` });
    return;
  }
  const testaccounts = req.query.testaccounts ?? "zonder";
  if (!isSaldoAnalyseTestaccounts(testaccounts)) {
    res.status(400).json({ error: `Ongeldige testaccounts. Toegestaan: ${SALDO_ANALYSE_TESTACCOUNTS.join(", ")}` });
    return;
  }
  const berekening = req.query.berekening ?? "coldfusion";
  if (!isSaldoBerekening(berekening)) {
    res.status(400).json({ error: `Ongeldige berekening. Toegestaan: ${SALDO_BEREKENINGEN.join(", ")}` });
    return;
  }
  const hideZero = req.query.hideZero !== "0";

  try {
    const report = await loadSaldoOverzicht({ scope, testaccounts, berekening, hideZero });
    res.status(200).json(report);
  } catch (error) {
    console.error("Error fetching saldo overzicht:", error);
    res.status(500).json({ error: "Internal server error" });
  }
}
