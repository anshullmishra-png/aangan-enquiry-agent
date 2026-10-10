import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export type DB = NeonHttpDatabase<typeof schema>;

// Neon is the source of truth. Without DATABASE_URL in local development only, we fall back to an
// embedded Postgres (PGlite) in ./.pglite so the app can be run and inspected before Neon exists.
// It is never used in production.

const g = globalThis as unknown as { __aanganDb?: Promise<DB> };

async function create(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) return drizzle({ client: neon(url), schema });

  if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
    throw new Error("DATABASE_URL is not set");
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const client = new PGlite(process.env.PGLITE_DIR ?? ".pglite");
  return drizzlePglite({ client, schema }) as unknown as DB;
}

export function getDb(): Promise<DB> {
  g.__aanganDb ??= create();
  return g.__aanganDb;
}

export const usingLocalDb = () => !process.env.DATABASE_URL;

export { schema };
