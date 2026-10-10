// npm run db:seed:settings [-- path/to/settings.json]
// Writes cost rates and consultation rules into the settings table. Keys that are missing or still
// null in the file are skipped and reported, so nothing is guessed.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import fs from "node:fs";
import { settingSchemas, setSetting, type SettingKey } from "@/lib/settings";

const file = process.argv[2] ?? "seed/settings.json";

async function main() {
  if (!fs.existsSync(file)) {
    console.log(`No settings file at ${file}. Copy seed/settings.example.json to ${file} and fill it in.`);
    return;
  }
  const input = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  for (const key of Object.keys(settingSchemas) as SettingKey[]) {
    const parsed = settingSchemas[key].safeParse(input[key]);
    if (!parsed.success) {
      console.log(`skip  ${key}: ${input[key] === undefined ? "not in file" : "incomplete (" + parsed.error.issues.map((i) => i.path.join(".") || "value").join(", ") + ")"}`);
      continue;
    }
    await setSetting(key, parsed.data as never);
    console.log(`set   ${key}`);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
