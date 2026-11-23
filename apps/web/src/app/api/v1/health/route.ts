import { handleApi } from "@/server/api/handler";
import { databaseHealthy } from "@/server/data/health";
import { getRedis } from "@/server/auth/rate-limit";

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const [database, redis] = await Promise.all([
      databaseHealthy(),
      getRedis()
        .ping()
        .then(() => true)
        .catch(() => false),
    ]);
    const ok = database && redis;
    return Response.json(
      {
        status: ok ? "ok" : "degraded",
        database: database ? "ok" : "error",
        redis: redis ? "ok" : "error",
      },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  });
}
