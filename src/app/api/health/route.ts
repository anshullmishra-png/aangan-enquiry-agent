import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, usingLocalDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let db = false;
  try {
    await (await getDb()).execute(sql`select 1`);
    db = true;
  } catch {
    db = false;
  }
  return NextResponse.json({ ok: db, db, local_db: usingLocalDb() }, { status: db ? 200 : 503 });
}
