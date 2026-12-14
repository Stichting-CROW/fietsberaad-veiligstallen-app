import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "~/pages/api/auth/[...nextauth]";
import { loadSaldoAnalyse } from "~/server/services/test/saldo-analyse";
import {
  SALDO_ANALYSE_SCOPES,
  SALDO_ANALYSE_TESTACCOUNTS,
  SALDO_BEREKENINGEN,
  isSaldoAnalyseScope,
  isSaldoAnalyseTestaccounts,
  isSaldoBerekening,
} from "~/server/services/test/saldo-analyse-scope";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const session = await getServerSession(req, res, authOptions);
  if (!session?.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  if (!userHasRight(session.user.securityProfile, VSSecurityTopic.fietsberaad_superadmin)) {
    res.status(403).json({ error: "Access denied" });
    return;
  }

  const scope = req.query.scope ?? "zonder_gouda";
  if (!isSaldoAnalyseScope(scope)) {
    res.status(400).json({ error: `Ongeldige scope. Toegestaan: ${SALDO_ANALYSE_SCOPES.join(", ")}` });
    return;
  }

  const testaccounts = req.query.testaccounts ?? "zonder";
  if (!isSaldoAnalyseTestaccounts(testaccounts)) {
    res
      .status(400)
      .json({ error: `Ongeldige testaccounts. Toegestaan: ${SALDO_ANALYSE_TESTACCOUNTS.join(", ")}` });
    return;
  }

  const berekening = req.query.berekening ?? "coldfusion";
  if (!isSaldoBerekening(berekening)) {
    res.status(400).json({ error: `Ongeldige berekening. Toegestaan: ${SALDO_BEREKENINGEN.join(", ")}` });
    return;
  }

  try {
    const report = await loadSaldoAnalyse(scope, testaccounts, berekening);
    res.status(200).json(report);
  } catch (error) {
    console.error("[saldo-analyse]", error);
    res.status(500).json({ error: error instanceof Error ? error.message.slice(0, 300) : "Analyse mislukt" });
  }
}
