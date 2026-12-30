import { onVercel } from "@documind/config/platform";
import type { NextApiRequest, NextApiResponse } from "next";

// Express reads the request itself. An explanation can take Gemini two tries of 45 seconds.
export const config = { api: { bodyParser: false, externalResolver: true }, maxDuration: 120 };

/** On Vercel the API runs here. Elsewhere it is its own server, see apps/api. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!onVercel) return res.status(404).end();
  // Loaded on the first request, because the build has no database settings.
  const { backend } = await import("@/server/backend");
  if (req.url === "/api/health") req.url = "/health";
  // Next.js adds the matched "path" to the query. Without its version, Express reads the real one.
  delete (req as Partial<NextApiRequest>).query;
  backend.app(req, res);
}
