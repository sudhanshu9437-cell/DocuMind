import { createTransport } from "nodemailer";

export interface Email {
  to: string;
  subject: string;
  text: string;
  /** Lets the email service drop a repeated send of the same message. */
  idempotencyKey?: string;
}
export interface EmailProvider {
  send(email: Email): Promise<void>;
}

export function createSmtpProvider(options: {
  host: string;
  port: number;
  from: string;
  user?: string;
  password?: string;
}): EmailProvider {
  const transport = createTransport({
    host: options.host,
    port: options.port,
    secure: options.port === 465,
    // Never send a password over an unencrypted connection.
    ...(options.user && {
      auth: { user: options.user, pass: options.password },
      requireTLS: true,
    }),
    connectionTimeout: 10_000,
    socketTimeout: 10_000,
  });
  return {
    send: async ({ to, subject, text }) => {
      await transport.sendMail({ from: options.from, to, subject, text });
    },
  };
}

export function createResendProvider(options: { apiKey: string; from: string }): EmailProvider {
  return {
    send: async (email) => {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
          ...(email.idempotencyKey && { "Idempotency-Key": email.idempotencyKey }),
        },
        body: JSON.stringify({
          from: options.from,
          to: [email.to],
          subject: email.subject,
          text: email.text,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Resend refused the email (${res.status})`);
    },
  };
}

export function createEmailProvider(env: {
  EMAIL_PROVIDER: "smtp" | "resend";
  RESEND_API_KEY: string;
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  EMAIL_FROM: string;
}): EmailProvider {
  if (env.EMAIL_PROVIDER === "resend") {
    return createResendProvider({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM });
  }
  return createSmtpProvider({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    from: env.EMAIL_FROM,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
  });
}
