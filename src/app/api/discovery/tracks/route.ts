import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getDiscoveryByType } from "@/lib/server/pipeline";

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const discovery = await getDiscoveryByType(user.uid, "tracks");

    return Response.json(discovery);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch track discovery.";

    return Response.json(
      {
        error: message,
      },
      { status: 401 },
    );
  }
}
