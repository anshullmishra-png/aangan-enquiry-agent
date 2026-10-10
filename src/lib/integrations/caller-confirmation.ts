// Confirmation to the caller (SMS or other). The channel is not approved (open item 6), so this is
// off by default and has no provider. Nothing is ever sent to a caller from this build.

export interface CallerConfirmationChannel {
  name: string;
  send(to: string, text: string): Promise<{ id: string }>;
}

export const callerConfirmationEnabled = () => process.env.CALLER_CONFIRMATION_ENABLED === "true";

export function getCallerConfirmationChannel(): CallerConfirmationChannel | null {
  return null;
}
