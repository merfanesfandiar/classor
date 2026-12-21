import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  PROCESSING_INTERNAL_URL: z.url(),
  PROCESSING_INTERNAL_TOKEN: z.string().min(32),
  // Per-user LLM token cap across all lectures; 0 = unlimited. Enforced by the
  // web app from usage_records before each generation request.
  LLM_TOKEN_BUDGET_PER_USER: z.coerce.number().int().min(0).default(0),
  // Optional; only the dev seed script reads it. Never a real credential.
  SEED_PASSWORD: z.string().min(8).optional(),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

let cached: Env | null = null;

/** Validated once, at boot. The app refuses to start on invalid config. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
