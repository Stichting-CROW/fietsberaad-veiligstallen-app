import type { NextApiRequest, NextApiResponse } from "next";

/**
 * Compatibility redirect: the docs start at the overview.
 * Occupies this path so [...nextcrud] does not handle it.
 */
export default function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  res.redirect(302, "/docs/api");
}
