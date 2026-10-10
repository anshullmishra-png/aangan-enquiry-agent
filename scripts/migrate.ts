// Applies ./drizzle migrations to Neon (DATABASE_URL), or to the local PGlite dev database.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

async function main() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-http");
    const { migrate } = await import("drizzle-orm/neon-http/migrator");
    await migrate(drizzle({ client: neon(url) }), { migrationsFolder: "drizzle" });
    console.log("Migrations applied to Neon.");
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const client = new PGlite(process.env.PGLITE_DIR ?? ".pglite");
    await migrate(drizzle({ client }), { migrationsFolder: "drizzle" });
    await client.close();
    console.log("No DATABASE_URL: migrations applied to the local PGlite database in .pglite/.");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
