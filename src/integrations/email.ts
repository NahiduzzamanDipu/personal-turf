import { loadIntegration } from "./registry";
import { recordApiCall } from "./http";
import { randomUUID } from "node:crypto";

export interface EmailProviderInterface {
  readonly name: string;
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

export async function getEmailProvider(): Promise<EmailProviderInterface | null> {
  const i = await loadIntegration("email.smtp");
  if (!i?.isEnabled || !i.config.host || !i.config.from) return null;
  const nodemailer = await import("nodemailer");
  const port = Number(i.config.port || 587);
  const transport = nodemailer.createTransport({
    host: i.config.host,
    port,
    secure: port === 465,
    auth: i.config.user ? { user: i.config.user, pass: i.secrets.pass } : undefined,
    connectionTimeout: i.timeoutMs,
  });
  return {
    name: "SMTP",
    async send({ to, subject, text }) {
      const started = Date.now();
      try {
        await transport.sendMail({ from: i.config.from, to, subject, text });
        await recordApiCall("email.smtp", { action: "send", method: "SMTP", endpoint: `smtp://${i.config.host}:${port}`, statusCode: 250, durationMs: Date.now() - started, success: true, requestId: randomUUID(), retryCount: 0 });
      } catch (e: any) {
        await recordApiCall("email.smtp", { action: "send", method: "SMTP", endpoint: `smtp://${i.config.host}:${port}`, statusCode: null, durationMs: Date.now() - started, success: false, error: String(e?.message ?? e), requestId: randomUUID(), retryCount: 0 });
        throw e;
      }
    },
  };
}
