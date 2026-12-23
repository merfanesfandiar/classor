import { sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";

export async function databaseHealthy(): Promise<boolean> {
  try {
    await getDb().execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}
