// Every channel is normalised to this shape before it reaches the pipeline. Only "phone" (Vaani)
// is built; WhatsApp and the web form can be added later as further adapters producing the same type.
export type EnquirySource = "phone" | "whatsapp" | "webform";

export type NormalizedEnquiry = {
  source: EnquirySource;
  /** The provider's id, e.g. Vaani's call_id. Idempotency key. */
  externalId: string;
  fromNumber: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  durationS: number | null;
  answeredInS: number | null;
  transcript: string | null;
  /** Provider-reported cost, if any, in the provider's own unit. */
  providerCost: { quantity: number; unit: string } | null;
  raw: Record<string, unknown>;
};
