import { createDb, type Database } from "../server/db/client.ts";

/** Integration tests run against a dedicated database on the dev Postgres instance. */
export function testDatabaseUrl(): string {
  const base = process.env.DATABASE_URL;
  if (!base) {
    throw new Error("DATABASE_URL must be set. Run: docker compose up -d");
  }
  const url = new URL(base);
  url.pathname = "/classor_test";
  return url.toString();
}

export function testDb(): Database {
  return createDb(testDatabaseUrl());
}

export function applyTestDatabaseUrl(): void {
  process.env.DATABASE_URL = testDatabaseUrl();
}
