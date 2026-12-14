/**
 * FMS v4 calls the API refused before anything reached a queue. Accepted calls are logged by the
 * write service; without this an operator with a wrong password or a malformed payload leaves no trace.
 * Stored in webservice_log with method "rejected" (see the stallingstatus dashboard, tab Afgewezen).
 */
import type { NextApiResponse } from "next";
import { parseBasicAuth } from "./fms-auth";

export const REJECTED_CALL_METHOD = "rejected";

const LOGGED_WRITE_STATUSES = new Set([400, 401, 403, 405, 410]);

export type RejectedCallEntry = {
  bikeparkID: string;
  logtekst: string;
  login: string | null;
};

/** Null when the call is not a refused call on one stalling. Never includes the password. */
export function rejectedCallEntry(input: {
  method: string | undefined;
  path: string[];
  status: number;
  message: string;
  authorization: string | undefined;
}): RejectedCallEntry | null {
  const { path, status } = input;
  if (path[1] !== "locations" || !path[2]) return null;

  const method = (input.method ?? "").toUpperCase();
  const isWrite = method === "POST" || method === "PUT";
  if (isWrite ? !LOGGED_WRITE_STATUSES.has(status) : !(method === "GET" && status === 401)) return null;

  const subPath = path.slice(3).join("/") || "/";
  const message = input.message.trim() || "(geen melding)";
  return {
    bikeparkID: path[2].slice(0, 10),
    logtekst: `${status} ${method} ${subPath}: ${message}`.slice(0, 2000),
    login: parseBasicAuth(input.authorization)?.username.slice(0, 100) || null,
  };
}

/** Records the `message` of the JSON body the handler sends, for the log entry. */
export function captureResponseMessage(res: NextApiResponse): () => string {
  let message = "";
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (body && typeof body === "object" && "message" in body) {
      const value = (body as { message: unknown }).message;
      if (typeof value === "string") message = value;
    }
    return originalJson(body);
  }) as typeof res.json;
  return () => message;
}
