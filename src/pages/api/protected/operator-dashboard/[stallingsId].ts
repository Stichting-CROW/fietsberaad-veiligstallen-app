import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "~/pages/api/auth/[...nextauth]";
import { getStallingstatusDetail } from "~/server/services/stallingstatus/detail";
import { resolveStallingstatusScope } from "~/server/services/stallingstatus/scope";
import { verloopWindow } from "~/types/stallingstatus";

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

  const stallingsId = typeof req.query.stallingsId === "string" ? req.query.stallingsId : "";
  try {
    const detail = stallingsId
      ? await getStallingstatusDetail(resolved.scope, stallingsId, verloopWindow(req.query.hours))
      : null;
    if (!detail) {
      res.status(404).json({ error: "Stalling niet gevonden" });
      return;
    }
    res.status(200).json(detail);
  } catch (error) {
    console.error("[operator-dashboard/detail]", error);
    res.status(500).json({ error: "Stallingstatus kon niet worden opgehaald" });
  }
}
