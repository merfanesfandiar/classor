import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

export type Database = ReturnType<typeof createDb>;

export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString, max: 10 });
  return drizzle(pool, { schema });
}

let instance: Database | null = null;

/**
 * Only src/server/data/** may import this module (enforced by ESLint
 * no-restricted-imports). Everything else goes through the scoped data layer.
 */
export function getDb(): Database {
  instance ??= createDb(process.env.DATABASE_URL ?? "");
  return instance;
}
