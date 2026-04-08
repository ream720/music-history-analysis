import { classifyImportRouteError } from "@/lib/api/route-errors";
import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getLatestFinalizeJob } from "@/lib/server/import-jobs";

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const job = await getLatestFinalizeJob(user.uid);
    return Response.json({ job });
  } catch (error) {
    const classified = classifyImportRouteError(error);
    return Response.json(
      {
        error: classified.message || "Failed to load latest import job.",
      },
      { status: classified.status },
    );
  }
}
