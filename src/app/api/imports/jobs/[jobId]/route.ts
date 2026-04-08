import { classifyImportRouteError } from "@/lib/api/route-errors";
import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getFinalizeJob } from "@/lib/server/import-jobs";

interface RouteContext {
  params: Promise<{
    jobId: string;
  }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const user = await requireAuthenticatedUser(request);
    const { jobId } = await context.params;
    const job = await getFinalizeJob(user.uid, jobId);

    if (!job) {
      return Response.json(
        {
          error: "Import job not found.",
        },
        { status: 404 },
      );
    }

    return Response.json(job);
  } catch (error) {
    const classified = classifyImportRouteError(error);
    return Response.json(
      {
        error: classified.message || "Failed to load import job status.",
      },
      { status: classified.status },
    );
  }
}
