import { runMigrations } from "../src/server/db/migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error(
    "DATABASE_URL is required. Copy apps/web/.env.example to apps/web/.env.",
  );
  process.exit(1);
}
await runMigrations(url);
console.log("Migrations applied.");
