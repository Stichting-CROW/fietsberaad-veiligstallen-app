import type { NextApiRequest, NextApiResponse } from "next";

/** Keeps /api/docs/help off the nextcrud catch-all, which answers 500. */
export default function handle(_req: NextApiRequest, res: NextApiResponse) {
  res.status(404).json({ error: "Not found" });
}
