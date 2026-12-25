import type { Me } from "@documind/shared";
import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler, Response } from "express";
import type { Auth } from "./auth.ts";
import { HttpError } from "./errors.ts";

/** Blocks requests without a valid session. Handlers then use currentUser(res). */
export function requireUser(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new HttpError(401, "unauthorized", "Please log in.");
    const { id, username, email, name, language, timezone } = session.user;
    res.locals.user = { id, username, email, name, language, timezone };
    next();
  };
}

export function currentUser(res: Response): Me {
  const user = res.locals.user as Me | undefined;
  if (!user) throw new Error("currentUser() was used on a route without requireUser()");
  return user;
}
