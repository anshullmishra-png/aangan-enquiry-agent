import { Resend } from "resend";

// Front-desk email via Resend. Recipient is always FRONT_DESK_EMAIL; this module has no way to
// address anyone else, so it can never email a caller.

export const resendConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM && process.env.FRONT_DESK_EMAIL);

let client: Resend | null = null;

export class EmailError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export async function sendFrontDeskEmail(email: { subject: string; text: string; html: string }, idempotencyKey: string): Promise<{ id: string }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  const to = process.env.FRONT_DESK_EMAIL;
  if (!key || !from || !to) throw new EmailError("RESEND_API_KEY, RESEND_FROM and FRONT_DESK_EMAIL must be set", false);
  client ??= new Resend(key);
  const { data, error } = await client.emails.send({ from, to: [to], subject: email.subject, text: email.text, html: email.html }, { idempotencyKey });
  if (error || !data) {
    const status = error?.statusCode ?? null;
    // 429 and network failures are worth retrying; validation and testing-mode errors are not.
    throw new EmailError(`Resend ${status ?? "network"} ${error?.name ?? ""}: ${error?.message ?? "no response"}`.trim(), status === null || status === 429 || status >= 500);
  }
  return { id: data.id };
}
