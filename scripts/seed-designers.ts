// npm run db:seed:designers [-- path/to/designers.json]
// Upserts designers by name from a seed file Nikhil supplies (default: seed/designers.json, gitignored).
// calendly_user_uri maps the host Calendly assigns to the designer's Telegram chat.
// We never invent designer data; with no file, this does nothing.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import fs from "node:fs";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

const file = process.argv[2] ?? "seed/designers.json";

const designerSeed = z.array(
  z.object({
    name: z.string().min(1),
    telegram_chat_id: z.string().min(1).nullable(),
    calendly_user_uri: z.string().startsWith("https://api.calendly.com/users/").nullable(),
    active: z.boolean().default(true),
  }),
);

async function main() {
  if (!fs.existsSync(file)) {
    console.log(`No seed file at ${file}. Nothing seeded. See README "Designer seed file" for the format.`);
    return;
  }
  const rows = designerSeed.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  const db = await getDb();
  for (const r of rows) {
    const values = { name: r.name, telegramChatId: r.telegram_chat_id, calendlyUserUri: r.calendly_user_uri, active: r.active };
    const [existing] = await db.select().from(schema.designers).where(eq(schema.designers.name, r.name));
    if (existing) await db.update(schema.designers).set(values).where(eq(schema.designers.id, existing.id));
    else await db.insert(schema.designers).values(values);
  }
  console.log(`Seeded ${rows.length} designer(s).`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
