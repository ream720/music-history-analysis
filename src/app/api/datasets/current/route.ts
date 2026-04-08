import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getCurrentDatasetState } from "@/lib/server/pipeline";

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const state = await getCurrentDatasetState(user.uid);

    return Response.json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch dataset state.";

    return Response.json(
      {
        error: message,
      },
      { status: 401 },
    );
  }
}
