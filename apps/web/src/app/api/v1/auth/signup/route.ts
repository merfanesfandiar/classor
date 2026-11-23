import { handleApi, parseJsonBody } from "@/server/api/handler";
import { signup, sessionCookie } from "@/server/auth/service";
import { signupSchema } from "@/server/auth/validation";

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const input = await parseJsonBody(request, signupSchema);
    const result = await signup(request, input.email, input.password);
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.cookie) headers["Set-Cookie"] = sessionCookie(result.cookie);
    return Response.json(
      { message: result.message, user: result.user ?? null },
      { headers },
    );
  });
}
