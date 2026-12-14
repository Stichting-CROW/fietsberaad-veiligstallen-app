import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "~/pages/api/auth/[...nextauth]";
import { getStallingstatusOverview } from "~/server/services/stallingstatus/overview";
import { resolveStallingstatusScope } from "~/server/services/stallingstatus/scope";

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method Not Allowed" });
    return;
  }

  const resolved = await resolveStallingstatusScope(await getServerSession(req, res, authOptions));
  if ("error" in resolved) {
    res.status(resolved.status).json({ error: resolved.error });
    return;
  }

  const exploitantId = typeof req.query.exploitantId === "string" && req.query.exploitantId ? req.query.exploitantId : undefined;
  try {
    res.status(200).json(await getStallingstatusOverview(resolved.scope, exploitantId));
  } catch (error) {
    console.error("[operator-dashboard/overview]", error);
    res.status(500).json({ error: "Stallingstatus kon niet worden opgehaald" });
  }
}
