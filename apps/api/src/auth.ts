import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { schema, type Db } from "@documind/db";
import { DEFAULT_TIME_ZONE, isTimeZone } from "@documind/shared";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";

export const CODE_MINUTES = 5;
export const CLIENT_IP_HEADER = "x-client-ip";

/** Better Auth offers many more routes. Everything not listed here returns 404. */
export const ALLOWED_AUTH_ROUTES = new Set([
  "POST /email-otp/send-verification-otp",
  "POST /sign-in/email-otp",
  "GET /get-session",
  "POST /sign-out",
]);

export interface AuthDeps {
  db: Db;
  secret: string;
  apiUrl: string;
  webOrigin: string;
  sendCode: (email: string, code: string) => Promise<void>;
  /** Returns false when this email has requested too many codes. */
  allowCode: (email: string) => Promise<boolean>;
  onError: (error: unknown) => void;
}

export function createAuth(deps: AuthDeps) {
  // Better Auth hides errors from sendVerificationOTP and reports success. Remember the
  // failure here so the "after" hook can tell the user the truth.
  const failedEmails = new Set<string>();

  return betterAuth({
    secret: deps.secret,
    baseURL: deps.apiUrl,
    trustedOrigins: [deps.webOrigin],
    telemetry: { enabled: false },
    database: drizzleAdapter(deps.db, {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
        rateLimit: schema.rateLimits,
      },
    }),
    advanced: {
      // Better Auth silently turns these checks off in test runs. Keep them on everywhere.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    rateLimit: { enabled: true, storage: "database" },
    user: {
      additionalFields: {
        language: { type: "string", input: false, defaultValue: "en" },
        // The browser sends this at first login. Invalid values are replaced below.
        timezone: { type: "string", required: false, defaultValue: DEFAULT_TIME_ZONE },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const timezone = String(user.timezone ?? "");
            return {
              data: {
                ...user,
                name: user.name.trim().slice(0, 80),
                image: null,
                timezone: isTimeZone(timezone) ? timezone : DEFAULT_TIME_ZONE,
              },
            };
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await deps.db
              .insert(schema.auditEvents)
              .values({ userId: session.userId, event: "login" });
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/email-otp/send-verification-otp") return;
        if (ctx.body?.type !== "sign-in" || typeof ctx.body.email !== "string") {
          throw new APIError("BAD_REQUEST", { message: "Enter a valid email address." });
        }
        if (!(await deps.allowCode(ctx.body.email))) {
          throw new APIError("TOO_MANY_REQUESTS", {
            message: "Too many codes requested. Please try again in 15 minutes.",
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/email-otp/send-verification-otp") return;
        if (failedEmails.delete(String(ctx.body?.email).toLowerCase())) {
          throw new APIError("SERVICE_UNAVAILABLE", {
            message: "We could not send the email. Please try again.",
          });
        }
      }),
    },
    plugins: [
      emailOTP({
        expiresIn: CODE_MINUTES * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        rateLimit: { window: 60, max: 5 },
        sendVerificationOTP: async ({ email, otp }) => {
          try {
            await deps.sendCode(email, otp);
          } catch (error) {
            deps.onError(error);
            failedEmails.add(email.toLowerCase());
          }
        },
      }),
    ],
  });
}
export type Auth = ReturnType<typeof createAuth>;
