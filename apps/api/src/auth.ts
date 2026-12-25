import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { schema, type Db } from "@documind/db";
import {
  DEFAULT_TIME_ZONE,
  isTimeZone,
  PASSWORD_MAX,
  PASSWORD_MIN,
  newUsername,
} from "@documind/shared";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import { emailOTP } from "better-auth/plugins";
import { and, eq, ne } from "drizzle-orm";

export const CODE_MINUTES = 5;
export const CLIENT_IP_HEADER = "x-client-ip";

/** Better Auth offers many more routes. Everything not listed here returns 404. */
export const ALLOWED_AUTH_ROUTES = new Set([
  "POST /email-otp/send-verification-otp",
  "POST /sign-in/email-otp", // sign up and forgotten password: a code plus a new password
  "POST /sign-in/email",
  "POST /sign-in/social",
  "GET /callback/google",
  "GET /get-session",
  "POST /sign-out",
]);

export interface AuthDeps {
  db: Db;
  secret: string;
  apiUrl: string;
  webOrigin: string;
  /** Without this, only email and password work. */
  google?: { clientId: string; clientSecret: string };
  sendCode: (email: string, code: string) => Promise<void>;
  /** Returns false when this email has requested too many codes. */
  allowCode: (email: string) => Promise<boolean>;
  /** Returns false when there were too many password attempts for this email. */
  allowPassword: (email: string) => Promise<boolean>;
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
    // The browser must come through Google's own page, so ID tokens are not accepted directly.
    socialProviders: deps.google
      ? { google: { ...deps.google, disableIdTokenSignIn: true, prompt: "select_account" } }
      : {},
    // Better Auth's own sign-up stays off. It saves a password before the email address is proven,
    // so a stranger could prepare an account for someone else's address.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    account: { updateAccountOnSignIn: false }, // Google's tokens are not kept, see below
    onAPIError: { errorURL: `${deps.webOrigin}/login` },
    user: {
      // Without this, someone could claim an email address that is not theirs, and later get
      // into the account of its real owner.
      validateUserInfo: ({ user, source }) =>
        source.method === "oauth" && user.emailVerified !== true
          ? { error: "email_not_verified" }
          : undefined,
      additionalFields: {
        username: { type: "string", required: false, input: false }, // set below
        language: { type: "string", input: false, defaultValue: "en" },
        // The browser sends this at first login. Invalid values are replaced below.
        timezone: { type: "string", required: false, defaultValue: DEFAULT_TIME_ZONE },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // With Google, the time zone travels in the login state instead of the request.
            const timezone = String((await getOAuthState())?.timezone ?? user.timezone ?? "");
            return {
              data: {
                ...user,
                name: user.name.trim().slice(0, 80),
                username: newUsername(user.name),
                image: null,
                timezone: isTimeZone(timezone) ? timezone : DEFAULT_TIME_ZONE,
              },
            };
          },
        },
      },
      account: {
        create: {
          // We only need to know who logged in, so do not store access to the Google account.
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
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
        if (ctx.path === "/sign-in/email") {
          if (!(await deps.allowPassword(String(ctx.body?.email)))) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message: "Too many attempts. Please try again in 15 minutes.",
            });
          }
          return;
        }
        if (ctx.path === "/sign-in/email-otp") {
          // Checked before the code is used up.
          const password: unknown = ctx.body?.password;
          if (
            typeof password !== "string" ||
            password.length < PASSWORD_MIN ||
            password.length > PASSWORD_MAX
          ) {
            throw new APIError("BAD_REQUEST", {
              message: `Use a password with at least ${PASSWORD_MIN} characters.`,
            });
          }
          return;
        }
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
        if (ctx.path === "/sign-in/email-otp") {
          const login = ctx.context.newSession; // only set when the code was right
          if (!login) return;
          const userId = login.user.id;
          const { internalAdapter } = ctx.context;
          const password = await ctx.context.password.hash(String(ctx.body.password));
          const accounts = await internalAdapter.findAccounts(userId);
          if (accounts.some((account) => account.providerId === "credential")) {
            await internalAdapter.updatePassword(userId, password);
          } else {
            await internalAdapter.linkAccount({
              userId,
              providerId: "credential",
              accountId: userId,
              password,
            });
          }
          // A new password logs out every other device.
          const { sessions } = schema;
          await deps.db
            .delete(sessions)
            .where(and(eq(sessions.userId, userId), ne(sessions.token, login.session.token)));
          return;
        }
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
