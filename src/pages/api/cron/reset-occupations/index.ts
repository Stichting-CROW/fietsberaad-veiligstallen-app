import type { NextApiRequest, NextApiResponse } from "next";
import { resetOccupations } from "~/server/services/fms/reset-occupations";

/**
 * Recomputes fietsenstalling_sectie.Bezetting for FMS stallingen.
 * Refuses the call when CRON_SECRET is not set. The other cron routes still
 * accept a call without a token; closing those is a separate fix.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    res.status(405).json({ message: "Method not allowed" });
    return;
  }
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    res.status(503).json({ message: "CRON_SECRET is not configured" });
    return;
  }
  const token = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : null;
  if (token !== expected) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  try {
    const result = await resetOccupations();
    res.status(200).json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(500).json({ ok: false, message });
  }
}
