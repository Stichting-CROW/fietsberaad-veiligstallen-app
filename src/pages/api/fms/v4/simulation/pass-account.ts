/**
 * Simulation-only: create or link a citizen account for a sleutelhanger.
 * Allowed on the local acc_docker test database, and on acceptance with SIM_ACCOUNTS_ENABLED=1
 * (then only @example.test accounts). Never on production.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { hasAnyPermit, parseBasicAuth, validateFmsAuth } from "~/server/services/fms/fms-auth";
import {
  simulationPassAccount,
  simulationPassAccountError,
  simulationRequestOrigin,
  type SimPassAccountAction,
} from "~/server/test-env/sim-pass-account";
import { simAccountsMode } from "~/server/test-env/sim-accounts-policy";

const ACTIONS = new Set<SimPassAccountAction>(["status", "create", "link"]);

function unauthorized(res: NextApiResponse, hadAuthHeader: boolean) {
  if (!hadAuthHeader) res.setHeader("WWW-Authenticate", 'Basic realm="FMSService"');
  res.status(401).json({ message: "Unauthorized" });
}

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ message: "Methode niet toegestaan" });
    return;
  }
  try {
    simAccountsMode();
  } catch {
    res.status(404).json({ message: "Not found" });
    return;
  }
  const authHeader = req.headers.authorization;
  const credentials = parseBasicAuth(authHeader);
  if (!credentials) {
    unauthorized(res, false);
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const locationId = String(body.locationId ?? "").trim();
  const citycode = String(body.citycode ?? "").trim();
  const action = String(body.action ?? "") as SimPassAccountAction;
  if (!locationId || !citycode || !ACTIONS.has(action)) {
    res.status(400).json({ message: "citycode, locationId en action zijn verplicht" });
    return;
  }
  const auth = await validateFmsAuth(credentials.username, credentials.password, locationId);
  if (!auth.ok || !hasAnyPermit(auth.permits, "operator,dataprovider.type1,dataprovider.type2")) {
    unauthorized(res, true);
    return;
  }
  try {
    const view = await simulationPassAccount({
      action,
      citycode,
      locationId,
      passCode: String(body.passCode ?? ""),
      email: body.email != null ? String(body.email) : undefined,
      origin: simulationRequestOrigin(req),
    });
    res.status(200).json(view);
  } catch (error) {
    const result = simulationPassAccountError(error);
    res.status(result.status).json({ message: result.message });
  }
}
