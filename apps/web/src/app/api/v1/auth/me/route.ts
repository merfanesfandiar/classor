import { handleApi } from "@/server/api/handler";
import { currentUser } from "@/server/auth/service";

export async function GET(request: Request): Promise<Response> {
  return handleApi(request, async () => {
    const user = await currentUser(request);
    return Response.json(
      { user: { id: user.id, email: user.email, createdAt: user.createdAt } },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
