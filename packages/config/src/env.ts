import { z } from "zod";

const url = (...protocols: string[]) =>
  z.string().refine((v) => URL.canParse(v) && protocols.includes(new URL(v).protocol), {
    message: `must be a URL starting with ${protocols.map((p) => `${p}//`).join(" or ")}`,
  });

const DEV_SECRET = "dev-only-secret-not-for-production-use";

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    APP_NAME: z.string().min(1),
    APP_URL: url("http:", "https:"),
    API_URL: url("http:", "https:"),
    API_PORT: z.coerce.number().int().min(1).max(65535),
    DATABASE_URL: url("postgres:", "postgresql:"),
    REDIS_URL: url("redis:", "rediss:"),
    EMAIL_PROVIDER: z.enum(["smtp", "resend"]),
    RESEND_API_KEY: z.string().default(""),
    SMTP_HOST: z.string().default(""),
    SMTP_PORT: z.coerce.number().int().min(0).max(65535).default(0),
    // Leave both empty for Mailpit. Real mail servers such as Gmail need them.
    SMTP_USER: z.string().default(""),
    SMTP_PASSWORD: z.string().default(""),
    EMAIL_FROM: z.string().min(3),
    S3_ENDPOINT: url("http:", "https:"),
    S3_REGION: z.string().default("auto"),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    // "local" uses built-in rules and needs no key. Tests and CI use it too.
    AI_PROVIDER: z.enum(["gemini", "local"]),
    AI_API_KEY: z.string().default(""),
    AI_MODEL: z.string().default("gemini-helium"),
    // Answers questions, and helps out when the main model is overloaded.
    AI_FAST_MODEL: z.string().default("gemini-3.5-flash-lite"),
    AI_EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    // Leave both empty to offer only email and password.
    GOOGLE_CLIENT_ID: z.string().trim().default(""),
    GOOGLE_CLIENT_SECRET: z.string().trim().default(""),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5),
  })
  .refine((e) => e.NODE_ENV !== "production" || e.AUTH_SECRET !== DEV_SECRET, {
    path: ["AUTH_SECRET"],
    message: "the example value must not be used in production",
  })
  .refine((e) => e.AI_PROVIDER !== "gemini" || e.AI_API_KEY, {
    path: ["AI_API_KEY"],
    message: "needed when AI_PROVIDER is gemini",
  })
  .refine((e) => e.EMAIL_PROVIDER !== "resend" || e.RESEND_API_KEY, {
    path: ["RESEND_API_KEY"],
    message: "needed when EMAIL_PROVIDER is resend",
  })
  .refine((e) => e.EMAIL_PROVIDER !== "smtp" || (e.SMTP_HOST && e.SMTP_PORT), {
    path: ["SMTP_HOST"],
    message: "SMTP_HOST and SMTP_PORT are needed when EMAIL_PROVIDER is smtp",
  })
  .refine((e) => Boolean(e.SMTP_USER) === Boolean(e.SMTP_PASSWORD), {
    path: ["SMTP_PASSWORD"],
    message: "set both SMTP_USER and SMTP_PASSWORD, or neither",
  })
  .refine((e) => Boolean(e.GOOGLE_CLIENT_ID) === Boolean(e.GOOGLE_CLIENT_SECRET), {
    path: ["GOOGLE_CLIENT_SECRET"],
    message: "set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither",
  });
export type Env = z.infer<typeof envSchema>;

/**
 * Local emails are caught by Mailpit and never reach a real inbox. Returns where to read
 * them, or null when emails are really delivered.
 */
export function testInboxUrl(
  settings: Pick<Env, "NODE_ENV" | "EMAIL_PROVIDER" | "SMTP_HOST">,
): string | null {
  const local =
    settings.EMAIL_PROVIDER === "smtp" && ["localhost", "127.0.0.1"].includes(settings.SMTP_HOST);
  return local && settings.NODE_ENV !== "production" ? "http://localhost:8025" : null;
}

/** Validates settings. Errors name the variable but never print its value. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
  throw new Error(
    `Invalid environment settings:\n${lines.join("\n")}\nCopy .env.example to .env and fill in the missing values.`,
  );
}
