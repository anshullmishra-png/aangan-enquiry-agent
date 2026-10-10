import fs from "node:fs";
import path from "node:path";

// The rule files are the source of truth for qualification. They are read at runtime and passed to
// Gemini verbatim; their rules are deliberately not duplicated in code.
const CONTENT_DIR = path.join(process.cwd(), "content");

export const CONTENT_FILES = ["qualified.md", "services.md"] as const;

let cache: Record<string, string> | null = null;

export function loadContent(): Record<(typeof CONTENT_FILES)[number], string> {
  if (cache && process.env.NODE_ENV === "production") return cache as never;
  const out: Record<string, string> = {};
  for (const file of CONTENT_FILES) out[file] = fs.readFileSync(path.join(CONTENT_DIR, file), "utf8");
  cache = out;
  return out as never;
}
