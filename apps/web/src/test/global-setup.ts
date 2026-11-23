import { Pool } from "pg";
import { runMigrations } from "../server/db/migrate.ts";
import { testDatabaseUrl } from "./db.ts";

function isDuplicateDatabaseError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "42P04"
  );
}

export default async function setup(): Promise<void> {
  const testUrl = testDatabaseUrl();
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = "/postgres";
  const pool = new Pool({ connectionString: adminUrl.toString() });
  try {
    await pool.query("CREATE DATABASE classor_test");
  } catch (error) {
    if (!isDuplicateDatabaseError(error)) throw error;
  } finally {
    await pool.end();
  }
  await runMigrations(testUrl);
}
