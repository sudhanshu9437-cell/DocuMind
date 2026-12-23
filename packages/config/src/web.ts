import { z } from "zod";

// Next.js replaces NEXT_PUBLIC_* at build time, so it must be written out in full here.
// Only public values belong in this file: it is sent to the browser.
export const webEnv = z
  .object({ NEXT_PUBLIC_API_URL: z.url() })
  .parse({ NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL });

/** The product name. Change it here and in APP_NAME when the final name is chosen. */
export const APP_NAME = "DocuMind";
