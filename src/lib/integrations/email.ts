// Front-desk email for non-hot verdicts. The provider is not chosen yet (open item 5): until it is,
// the composed email is recorded in pipeline_events and nothing is sent.

export type OutgoingEmail = { to: string | null; subject: string; text: string };

export interface EmailProvider {
  name: string;
  send(email: OutgoingEmail & { to: string }): Promise<{ id: string }>;
}

export function getEmailProvider(): EmailProvider | null {
  // Add the chosen provider here and select it with EMAIL_PROVIDER.
  return null;
}
