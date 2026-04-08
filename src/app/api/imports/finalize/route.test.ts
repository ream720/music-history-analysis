import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/server-auth", () => ({
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("@/lib/server/import-jobs", () => ({
  createFinalizeJob: vi.fn(),
  runFinalizeJobInBackground: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { createFinalizeJob, runFinalizeJobInBackground } from "@/lib/server/import-jobs";

import { POST } from "./route";

function buildRequest(body: unknown): Request {
  return new Request("http://localhost/api/imports/finalize", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/imports/finalize", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(runFinalizeJobInBackground).mockResolvedValue(undefined);
  });

  it("returns 401 for auth failures", async () => {
    vi.mocked(requireAuthenticatedUser).mockRejectedValue(new Error("Missing Firebase ID token."));

    const response = await POST(
      buildRequest({
        importId: "import_123",
      }),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: "Missing Firebase ID token.",
    });
  });

  it("returns 500 for setup/storage failures with a clear message", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(createFinalizeJob).mockRejectedValue(new Error("The specified bucket does not exist."));

    const response = await POST(
      buildRequest({
        importId: "import_123",
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: "The specified bucket does not exist.",
    });
  });

  it("returns 202 and starts background finalize job", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(createFinalizeJob).mockResolvedValue({
      jobId: "job_123",
      uid: "test-user",
      importId: "import_123",
      status: "queued",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      startedAt: null,
      finishedAt: null,
      datasetId: null,
      summary: null,
      errorMessage: null,
    });

    const response = await POST(
      buildRequest({
        importId: "import_123",
      }),
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toMatchObject({
      jobId: "job_123",
      status: "queued",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(runFinalizeJobInBackground).toHaveBeenCalledWith("test-user", "job_123");
  });
});
