import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { analysisJsonSchema, analysisSchema, type Analysis } from "./schema";
import { buildSystemInstruction, buildUserContent } from "./prompt";

export type GeminiUsage = { model: string; promptTokens: number; outputTokens: number; totalTokens: number };

export class AnalysisError extends Error {
  constructor(
    message: string,
    readonly usage: GeminiUsage[],
    readonly kind: "config" | "rejected" | "api",
  ) {
    super(message);
  }
}

let client: GoogleGenAI | null = null;
const getClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new AnalysisError("GEMINI_API_KEY is not set", [], "config");
  client ??= new GoogleGenAI({ apiKey });
  return client;
};

// Proposed, awaiting confirmation (open item 11).
export const geminiModel = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

/**
 * One structured-output call. Invalid JSON or a schema failure is retried once, then thrown.
 * Free text from the model never leaves this function without passing the Zod schema.
 */
export async function analyseWithGemini(input: Parameters<typeof buildUserContent>[0]): Promise<{ analysis: Analysis; usage: GeminiUsage[] }> {
  const ai = getClient();
  const model = geminiModel();
  const usage: GeminiUsage[] = [];
  let lastError = "";

  for (let attempt = 1; attempt <= 2; attempt++) {
    let res;
    try {
      res = await ai.models.generateContent({
        model,
        contents: buildUserContent(input),
        config: {
          systemInstruction: buildSystemInstruction(),
          responseMimeType: "application/json",
          responseJsonSchema: analysisJsonSchema,
          temperature: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
    } catch (err) {
      throw new AnalysisError(`Gemini request failed: ${err instanceof Error ? err.message : "unknown"}`, usage, "api");
    }

    const u = res.usageMetadata;
    const promptTokens = u?.promptTokenCount ?? 0;
    const outputTokens = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0);
    usage.push({ model, promptTokens, outputTokens, totalTokens: u?.totalTokenCount ?? promptTokens + outputTokens });

    try {
      const parsed = analysisSchema.safeParse(JSON.parse(res.text ?? ""));
      if (parsed.success) return { analysis: parsed.data, usage };
      lastError = `schema: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`;
    } catch {
      lastError = "model returned invalid JSON";
    }
  }
  throw new AnalysisError(`Gemini output rejected twice (${lastError})`, usage, "rejected");
}
