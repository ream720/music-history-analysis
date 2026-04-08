import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getExploreData } from "@/lib/server/pipeline";

interface RouteContext {
  params: Promise<{
    entity: string;
  }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { entity } = await context.params;

    if (entity !== "tracks" && entity !== "artists" && entity !== "genres") {
      return Response.json(
        {
          error: `Unsupported entity: ${entity}`,
        },
        { status: 400 },
      );
    }

    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 50);

    const response = await getExploreData(user.uid, entity, q, offset, limit);
    return Response.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch explore data.";

    return Response.json(
      {
        error: message,
      },
      { status: 401 },
    );
  }
}
