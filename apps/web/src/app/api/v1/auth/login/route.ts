import { handleApi, parseJsonBody } from "@/server/api/handler";
import { login, sessionCookie } from "@/server/auth/service";
import { credentialsSchema } from "@/server/auth/validation";

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const input = await parseJsonBody(request, credentialsSchema);
    const result = await login(request, input.email, input.password);
    return Response.json(
      { message: result.message, user: result.user ?? null },
      {
        headers: {
          "Cache-Control": "no-store",
          ...(result.cookie
            ? { "Set-Cookie": sessionCookie(result.cookie) }
            : {}),
        },
      },
    );
  });
}
