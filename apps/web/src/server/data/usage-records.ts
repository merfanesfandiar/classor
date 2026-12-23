import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.ts";
import { type UsageRecord, usageRecords } from "../db/schema.ts";

export interface UserTokenTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export async function createUsageRecord(
  userId: string,
  purpose: string,
  model: string,
  gateway: string,
  inputTokens: number,
  outputTokens: number,
  estimatedCostUsd: number,
): Promise<UsageRecord> {
  const [record] = await getDb()
    .insert(usageRecords)
    .values({
      userId,
      purpose,
      model,
      gateway,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
    })
    .returning();
  if (!record) throw new Error("insert returned no row");
  return record;
}

export async function listUsageRecordsForUser(
  userId: string,
): Promise<UsageRecord[]> {
  return getDb()
    .select()
    .from(usageRecords)
    .where(eq(usageRecords.userId, userId))
    .orderBy(usageRecords.createdAt);
}

/** Sum of all tokens ever consumed by this user across lectures. */
export async function sumUserTokens(userId: string): Promise<UserTokenTotals> {
  const [row] = await getDb()
    .select({
      inputTokens: sql<string>`coalesce(sum(${usageRecords.inputTokens}), 0)`,
      outputTokens: sql<string>`coalesce(sum(${usageRecords.outputTokens}), 0)`,
    })
    .from(usageRecords)
    .where(eq(usageRecords.userId, userId));
  const inputTokens = Number(row?.inputTokens ?? 0);
  const outputTokens = Number(row?.outputTokens ?? 0);
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}
