import { handleApi } from "@/server/api/handler";
import { logoutAll, clearedSessionCookie } from "@/server/auth/service";

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const result = await logoutAll(request);
    return Response.json(
      { message: result.message },
      {
        headers: {
          "Cache-Control": "no-store",
          "Set-Cookie": clearedSessionCookie(),
        },
      },
    );
  });
}
