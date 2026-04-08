import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/server-auth", () => ({
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("@/lib/server/import-jobs", () => ({
  getLatestFinalizeJob: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { getLatestFinalizeJob } from "@/lib/server/import-jobs";

import { GET } from "./route";

function buildRequest(): Request {
  return new Request("http://localhost/api/imports/jobs/latest", {
    method: "GET",
  });
}

describe("GET /api/imports/jobs/latest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for auth failures", async () => {
    vi.mocked(requireAuthenticatedUser).mockRejectedValue(new Error("Missing Firebase ID token."));

    const response = await GET(buildRequest());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: "Missing Firebase ID token.",
    });
  });

  it("returns null job when no latest job exists", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(getLatestFinalizeJob).mockResolvedValue(null);

    const response = await GET(buildRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      job: null,
    });
  });

  it("returns latest job payload", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      uid: "test-user",
      email: null,
    });
    vi.mocked(getLatestFinalizeJob).mockResolvedValue({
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

    const response = await GET(buildRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      job: {
        jobId: "job_123",
        status: "running",
      },
    });
  });
});
