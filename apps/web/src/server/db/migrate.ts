import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client.ts";

export async function runMigrations(connectionString: string): Promise<void> {
  const db = createDb(connectionString);
  await migrate(db, {
    migrationsFolder: new URL("../../../drizzle", import.meta.url).pathname,
  });
}
