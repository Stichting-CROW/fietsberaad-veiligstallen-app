import type { NextApiRequest, NextApiResponse } from "next";

/**
 * Relative API docs entry. Prevents the [...nextcrud] catch-all from handling this path.
 */
export default function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  res.redirect(302, "/docs/api/fms");
}
