import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { createSmtpProvider } from "../src/index.ts";

it("delivers an email to Mailpit", async () => {
  const to = `${randomUUID()}@example.com`;
  const provider = createSmtpProvider({
    host: "localhost",
    port: 1025,
    from: "Test <t@test.local>",
  });
  await provider.send({ to, subject: "Hello", text: "Body text" });

  const query = encodeURIComponent(`to:${to}`);
  const res = await fetch(`http://localhost:8025/api/v1/search?query=${query}`);
  const { messages } = (await res.json()) as { messages: { Subject: string; Snippet: string }[] };
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ Subject: "Hello", Snippet: "Body text" });
});

it("refuses to send a password without encryption", async () => {
  // Mailpit has no TLS here, so logging in must fail instead of leaking the password.
  const provider = createSmtpProvider({
    host: "localhost",
    port: 1025,
    from: "t@test.local",
    user: "u",
    password: "p",
  });
  await expect(provider.send({ to: "a@b.c", subject: "x", text: "x" })).rejects.toThrow(/TLS/i);
});

it("reports a failure when the mail server is unreachable", async () => {
  const provider = createSmtpProvider({ host: "localhost", port: 1, from: "t@test.local" });
  await expect(provider.send({ to: "a@b.c", subject: "x", text: "x" })).rejects.toThrow();
});
