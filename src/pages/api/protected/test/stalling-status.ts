import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "~/pages/api/auth/[...nextauth]";
import { loadStallingStatus, resolveStallingStatusType, type StallingStatusReport } from "~/server/services/test/stalling-status";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";

export type { StallingStatusReport };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<StallingStatusReport | { error: string }>
) {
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

  try {
    const rawType = req.query.type;
    const stallingType = await resolveStallingStatusType(Array.isArray(rawType) ? rawType[0] : rawType);
    if ("error" in stallingType) {
      res.status(400).json({ error: stallingType.error });
      return;
    }
    const report = await loadStallingStatus(stallingType);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(report);
  } catch (error) {
    console.error("[stalling-status]", error);
    res.status(500).json({ error: "Rapport laden mislukt" });
  }
}
