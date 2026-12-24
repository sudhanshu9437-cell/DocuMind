import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestApp } from "./helpers.ts";

let healthy: TestApp;
let database: () => Promise<unknown> = async () => {};
let redis: () => Promise<unknown> = async () => {};
beforeAll(async () => {
  healthy = await createTestApp({ checkDatabase: () => database(), checkRedis: () => redis() });
});
afterAll(() => healthy.database.drop());

describe("GET /health", () => {
  it("is ok when all services answer", async () => {
    const res = await request(healthy.app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "ok",
      checks: { database: true, redis: true, storage: true },
    });
  });

  it("returns 503 and names the failing service", async () => {
    database = () => Promise.reject(new Error("down"));
    const res = await request(healthy.app).get("/health");
    database = async () => {};
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: "degraded",
      checks: { database: false, redis: true, storage: true },
    });
  });

  it("treats a hanging service as down", async () => {
    redis = () => new Promise(() => {});
    const res = await request(healthy.app).get("/health");
    redis = async () => {};
    expect(res.status).toBe(503);
    expect(res.body.checks.redis).toBe(false);
  });
});

it("tells the login page where test emails go", async () => {
  const res = await request(healthy.app).get("/api/v1/config").expect(200);
  expect(res.body).toEqual({
    testInboxUrl: "http://localhost:8025",
    aiEnabled: false,
    googleEnabled: true,
  });
});

describe("errors and headers", () => {
  it("returns the standard error shape for unknown routes", async () => {
    const res = await request(healthy.app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("returns 400 for broken JSON", async () => {
    const res = await request(healthy.app)
      .post("/health")
      .set("Content-Type", "application/json")
      .send("{broken");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("bad_request");
  });

  it("only allows the web app's origin", async () => {
    const res = await request(healthy.app).get("/health").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
  });
});
