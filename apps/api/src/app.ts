import type { AiProvider } from "@documind/ai";
import type { Db, Vault } from "@documind/db";
import type { ApiError, DocumentJob, Health, PublicConfig } from "@documind/shared";
import type { Storage } from "@documind/storage";
import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { ZodError } from "zod";
import { ALLOWED_AUTH_ROUTES, CLIENT_IP_HEADER, type Auth } from "./auth.ts";
import { HttpError, notFound } from "./errors.ts";
import type { Limits } from "./limits.ts";
import { accountRoutes } from "./routes/account.ts";
import { documentRoutes, fieldRoutes } from "./routes/documents.ts";
import { explanationRoutes } from "./routes/explanations.ts";
import { folderRoutes } from "./routes/folders.ts";
import { friendRoutes } from "./routes/friends.ts";
import { meRoutes } from "./routes/me.ts";
import { radarRoute, reminderRoutes } from "./routes/reminders.ts";
import { documentShareRoutes, sharedRoutes } from "./routes/shares.ts";
import { threadRoutes } from "./routes/threads.ts";
import { requireUser } from "./session.ts";

export interface AppDeps {
  db: Db;
  auth: Auth;
  storage: Storage;
  ai: AiProvider;
  vault: Vault;
  enqueue: (job: DocumentJob) => Promise<void>;
  limits: Limits;
  trustProxyHops: number;
  publicConfig: PublicConfig;
  webOrigin: string;
  checkDatabase: () => Promise<unknown>;
  checkRedis: () => Promise<unknown>;
  checkStorage: () => Promise<unknown>;
  onError: (error: unknown) => void;
}

const CHECK_TIMEOUT_MS = 2000;

/** True if the check succeeds in time. A hanging service counts as down. */
async function passes(check: () => Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), CHECK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([check().then(() => true), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.set("trust proxy", deps.trustProxyHops);
  app.use(helmet());
  app.use(cors({ origin: deps.webOrigin, credentials: true }));
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  // Must come before express.json(): Better Auth reads the request body itself.
  const authHandler = toNodeHandler(deps.auth);
  app.use("/api/auth", (req, res) => {
    if (!ALLOWED_AUTH_ROUTES.has(`${req.method} ${req.path}`)) throw notFound();
    // Overwrites anything the client sent, so rate limits cannot be dodged.
    req.headers[CLIENT_IP_HEADER] = req.ip ?? "";
    return authHandler(req, res);
  });

  app.use(express.json({ limit: "100kb" }));

  app.get("/health", async (_req, res) => {
    const [database, redis, storage] = await Promise.all([
      passes(deps.checkDatabase),
      passes(deps.checkRedis),
      passes(deps.checkStorage),
    ]);
    const healthy = database && redis && storage;
    const body: Health = {
      status: healthy ? "ok" : "degraded",
      checks: { database, redis, storage },
    };
    res.status(healthy ? 200 : 503).json(body);
  });

  app.get("/api/v1/config", (_req, res) => {
    res.json(deps.publicConfig);
  });

  const api = express.Router();
  api.use(requireUser(deps.auth));
  api.use("/me", meRoutes(deps.db));
  api.use("/folders", folderRoutes(deps));
  api.use("/documents", documentRoutes(deps));
  api.use("/documents", explanationRoutes(deps));
  api.use("/documents", documentShareRoutes(deps));
  api.use("/shared", sharedRoutes(deps));
  api.use("/friends", friendRoutes(deps));
  api.use("/fields", fieldRoutes(deps));
  api.use("/radar", radarRoute(deps.db));
  api.use("/reminders", reminderRoutes(deps.db));
  api.use("/threads", threadRoutes(deps));
  api.use("/account", accountRoutes(deps));
  app.use("/api/v1", api);

  app.use(() => {
    throw notFound();
  });

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const send = (status: number, code: string, message: string) => {
      const body: ApiError = { error: { code, message } };
      res.status(status).json(body);
    };
    if (error instanceof HttpError) return send(error.status, error.code, error.message);
    if (error instanceof ZodError) {
      return send(400, "invalid_input", error.issues[0]?.message ?? "Check the form.");
    }
    const status = Number(error?.status);
    if (status >= 400 && status < 500) {
      return send(status, "bad_request", "The request could not be read.");
    }
    deps.onError(error);
    send(500, "internal_error", "Something went wrong. Please try again.");
  };
  app.use(handleError);

  return app;
}
