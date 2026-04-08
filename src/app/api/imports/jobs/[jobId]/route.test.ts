import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/server-auth", () => ({
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("@/lib/server/import-jobs", () => ({
  getFinalizeJob: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getFinalizeJob } from "@/lib/server/import-jobs";

import { GET } from "./route";

function buildRequest(): Request {
  return new Request("http://localhost/api/imports/jobs/job_123", {
    method: "GET",
  });
}

describe("GET /api/imports/jobs/[jobId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for auth failures", async () => {
    vi.mocked(requireAuthenticatedUser).mockRejectedValue(new Error("Missing Firebase ID token."));

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ jobId: "job_123" }),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: "Missing Firebase ID token.",
    });
  });

  it("returns 404 when job is missing", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(getFinalizeJob).mockResolvedValue(null);

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ jobId: "job_123" }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({
      error: "Import job not found.",
    });
  });

  it("returns job payload for the authenticated user", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(getFinalizeJob).mockResolvedValue({
      jobId: "job_123",
      uid: "test-user",
      importId: "import_123",
      status: "running",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:01:00.000Z",
      startedAt: "2026-01-01T00:00:10.000Z",
      finishedAt: null,
      datasetId: null,
      summary: null,
      errorMessage: null,
    });

    const response = await GET(buildRequest(), {
      params: Promise.resolve({ jobId: "job_123" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      jobId: "job_123",
      status: "running",
      importId: "import_123",
    });
  });
});
