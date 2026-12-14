/**
 * V4 citycodes API — public owner of the shared citycodes router.
 * Legacy In/Uit, completedtransaction and subscription-sale writes return 410.
 */
import type { NextApiRequest, NextApiResponse } from "next";
import handleCitycodes from "~/server/services/fms/fms-citycodes-router";
import {
  REJECTED_CALL_METHOD,
  captureResponseMessage,
  rejectedCallEntry,
} from "~/server/services/fms/fms-rejected-call-log";
import { logFmsCall } from "~/server/services/fms/webservice-log";

const REMOVED_MESSAGE =
  "Dit endpoint is verwijderd in API v4. Gebruik POST …/managedtransactions.";
const SUBSCRIPTION_SALE_REMOVED_MESSAGE =
  "Abonnementen verkopen kan in API v4 niet meer. Abonnementen worden alleen via de website verkocht.";

function isRemovedV4SubscriptionSale(path: string[], method: string | undefined): boolean {
  return method === "POST" && path[1] === "locations" && !!path[2] && path[3] === "subscriptions" && !path[4];
}

/** Legacy In/Uit, completedtransaction, locker writes, and unused place idcodes blocked on v4. */
function isRemovedV4WritePath(path: string[], method: string | undefined): boolean {
  if (path[1] !== "locations" || !path[2]) return false;

  if (method === "POST") {
    if (path[3] === "completedtransactions" && !path[4]) return true;
    if (path[3] === "sections" && path[4]) {
      if (path[5] === "transactions" && !path[6]) return true;
      if (path[5] === "completedtransactions" && !path[6]) return true;
      if (path[5] === "places" && path[6] && path[7] === "transactions") return true;
    }
  }

  // Place-level isAllowedToUse (GET) and koppelpas (POST) — unused on v4 (Java /v1 for buurtstallingen).
  if (
    path[3] === "sections" &&
    path[4] &&
    path[5] === "places" &&
    path[6] &&
    path[7] === "idcodes"
  ) {
    return true;
  }

  // Fietskluizen writes phased out on v4 (updatePlace / updateLocker / logs / actions / place subscriptions).
  if (
    (method === "PUT" || method === "POST") &&
    path[3] === "sections" &&
    path[4] &&
    path[5] === "places" &&
    path[6]
  ) {
    const placeSub = path[7];
    if (!placeSub) return true;
    if (placeSub === "logs" || placeSub === "actions" || placeSub === "subscriptions") return true;
  }

  return false;
}

async function route(req: NextApiRequest, res: NextApiResponse, path: string[]) {
  if (isRemovedV4SubscriptionSale(path, req.method)) {
    res.status(410).json({ message: SUBSCRIPTION_SALE_REMOVED_MESSAGE, status: 0 });
    return;
  }
  if (isRemovedV4WritePath(path, req.method)) {
    res.status(410).json({ message: REMOVED_MESSAGE, status: 0 });
    return;
  }
  await handleCitycodes(req, res);
}

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  const path = (req.query.path as string[]) ?? [];
  const sentMessage = captureResponseMessage(res);
  try {
    await route(req, res, path);
  } finally {
    const entry = rejectedCallEntry({
      method: req.method,
      path,
      status: res.statusCode,
      message: sentMessage(),
      authorization: req.headers.authorization,
    });
    if (entry) void logFmsCall(REJECTED_CALL_METHOD, entry.bikeparkID, entry.logtekst, entry.login);
  }
}
