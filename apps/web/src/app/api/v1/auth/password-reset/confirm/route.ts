import { handleApi, parseJsonBody } from "@/server/api/handler";
import { confirmPasswordReset, sessionCookie } from "@/server/auth/service";
import { resetConfirmSchema } from "@/server/auth/validation";

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const input = await parseJsonBody(request, resetConfirmSchema);
    const result = await confirmPasswordReset(input.token, input.password);
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.cookie) headers["Set-Cookie"] = sessionCookie(result.cookie);
    return Response.json({ message: result.message }, { headers });
  });
}
