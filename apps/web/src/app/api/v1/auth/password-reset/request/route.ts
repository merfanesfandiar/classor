import { handleApi, parseJsonBody } from "@/server/api/handler";
import { requestPasswordReset } from "@/server/auth/service";
import { resetRequestSchema } from "@/server/auth/validation";

export async function POST(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const input = await parseJsonBody(request, resetRequestSchema);
    const result = await requestPasswordReset(request, input.email);
    return Response.json(
      { message: result.message },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
