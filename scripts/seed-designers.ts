// npm run db:seed:designers [-- path/to/designers.json]
// Upserts designers by name from a seed file Nikhil supplies (default: seed/designers.json, gitignored).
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
    calendar_id: z.string().min(1).nullable(),
    active: z.boolean().default(true),
    assignment_tags: z.record(z.string(), z.unknown()).default({}),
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
    const values = {
      name: r.name,
      telegramChatId: r.telegram_chat_id,
      calendarId: r.calendar_id,
      active: r.active,
      assignmentTags: r.assignment_tags,
    };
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
