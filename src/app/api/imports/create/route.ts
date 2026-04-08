import { z } from "zod";

import { classifyImportRouteError } from "@/lib/api/route-errors";
import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { createImportSession } from "@/lib/server/pipeline";

const CreateImportBodySchema = z.object({
  files: z
    .array(
      z.object({
        name: z.string().min(1),
        size: z.number().int().nonnegative(),
        contentType: z.string().min(1),
      }),
    )
    .min(1),
});

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const parsed = CreateImportBodySchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: "Invalid request body.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const manifest = await createImportSession(user.uid, parsed.data.files);

    return Response.json({
      importId: manifest.importId,
      uploadTargets: manifest.uploadTargets,
      createdAt: manifest.createdAt,
    });
  } catch (error) {
    const classified = classifyImportRouteError(error);

    return Response.json(
      {
        error: classified.message || "Failed to create import session.",
      },
      { status: classified.status },
    );
  }
}
