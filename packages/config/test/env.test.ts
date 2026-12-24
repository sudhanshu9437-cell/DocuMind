import { describe, expect, it } from "vitest";
import { parseEnv, testInboxUrl } from "../src/env.ts";

const valid = {
  NODE_ENV: "test",
  APP_NAME: "DocuMind",
  APP_URL: "http://localhost:3000",
  API_URL: "http://localhost:4000",
  API_PORT: "4000",
  DATABASE_URL: "postgres://dev:dev@localhost:5432/documind",
  REDIS_URL: "redis://localhost:6379",
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  EMAIL_FROM: "DocuMind <no-reply@documind.local>",
  S3_ENDPOINT: "http://localhost:8333",
  S3_BUCKET: "documind-dev",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  AI_PROVIDER: "local",
  AUTH_SECRET: "dev-only-secret-not-for-production-use",
  TRUST_PROXY_HOPS: "0",
};

describe("parseEnv", () => {
  it("accepts valid settings and converts the port to a number", () => {
    expect(parseEnv(valid).API_PORT).toBe(4000);
  });

  it.each(Object.keys(valid))("refuses to start when %s is missing", (key) => {
    expect(() => parseEnv({ ...valid, [key]: undefined })).toThrow(key);
  });

  it("refuses the example secret in production", () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: "production" })).toThrow("AUTH_SECRET");
  });

  it("needs the SMTP user and password together", () => {
    expect(() => parseEnv({ ...valid, SMTP_USER: "me@gmail.com" })).toThrow("SMTP_PASSWORD");
    expect(parseEnv({ ...valid, SMTP_USER: "me@gmail.com", SMTP_PASSWORD: "x" }).SMTP_USER).toBe(
      "me@gmail.com",
    );
  });

  it("needs the Google client ID and secret together", () => {
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_ID: "id" })).toThrow("GOOGLE_CLIENT_SECRET");
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_SECRET: "x" })).toThrow("GOOGLE_CLIENT_ID");
    expect(
      parseEnv({ ...valid, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "x" }).GOOGLE_CLIENT_ID,
    ).toBe("id");
  });

  it("only points to the test inbox when emails are not really delivered", () => {
    const dev = {
      NODE_ENV: "development",
      EMAIL_PROVIDER: "smtp",
      SMTP_HOST: "localhost",
    } as const;
    expect(testInboxUrl(dev)).toBe("http://localhost:8025");
    expect(testInboxUrl({ ...dev, SMTP_HOST: "smtp.gmail.com" })).toBeNull();
    expect(testInboxUrl({ ...dev, NODE_ENV: "production" })).toBeNull();
  });

  it("needs a key for the chosen AI and email services", () => {
    expect(() => parseEnv({ ...valid, AI_PROVIDER: "gemini" })).toThrow("AI_API_KEY");
    expect(() => parseEnv({ ...valid, EMAIL_PROVIDER: "resend" })).toThrow("RESEND_API_KEY");
  });

  it("does not leak a bad value in the error", () => {
    expect.assertions(2);
    try {
      parseEnv({ ...valid, DATABASE_URL: "mysql://user:s3cret@host/db" });
    } catch (error) {
      expect(String(error)).toContain("DATABASE_URL");
      expect(String(error)).not.toContain("s3cret");
    }
  });
});
