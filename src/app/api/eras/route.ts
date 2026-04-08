import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getErasSummary } from "@/lib/server/pipeline";

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const eras = await getErasSummary(user.uid);

    return Response.json(eras);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch eras summary.";

    return Response.json(
      {
        error: message,
      },
      { status: 401 },
    );
  }
}
