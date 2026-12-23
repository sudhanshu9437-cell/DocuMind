import { webEnv } from "@documind/config/web";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: webEnv.NEXT_PUBLIC_API_URL,
  plugins: [emailOTPClient()],
});

/** The browser's time zone, for example "Asia/Kolkata". */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
