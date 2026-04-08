import { z } from "zod";

import { classifyImportRouteError } from "@/lib/api/route-errors";
import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { createFinalizeJob, runFinalizeJobInBackground } from "@/lib/server/import-jobs";

const FinalizeImportBodySchema = z.object({
  importId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = FinalizeImportBodySchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid request body.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const job = await createFinalizeJob(user.uid, parsed.data.importId);
    void runFinalizeJobInBackground(user.uid, job.jobId).catch(() => undefined);

    return Response.json(
      {
        jobId: job.jobId,
        status: job.status,
        createdAt: job.createdAt,
      },
      { status: 202 },
    );
  } catch (error) {
    const classified = classifyImportRouteError(error);

    return Response.json(
      {
        error: classified.message || "Failed to finalize import.",
      },
      { status: classified.status },
    );
  }
}
