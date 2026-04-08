import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/server/pipeline", () => ({
  finalizeImportSession: vi.fn(),
}));

import type { DatasetSummary } from "@/lib/types";
import { finalizeImportSession } from "@/lib/server/pipeline";
import {
  createFinalizeJob,
  getFinalizeJob,
  getLatestFinalizeJob,
  runFinalizeJobInBackground,
} from "@/lib/server/import-jobs";

class MemoryStore {
  private readonly values = new Map<string, unknown>();

  async getJson<T>(storagePath: string): Promise<T | null> {
    return this.values.has(storagePath) ? (this.values.get(storagePath) as T) : null;
  }

  async putJson(storagePath: string, value: unknown): Promise<void> {
    this.values.set(storagePath, value);
  }

  async list(prefix: string): Promise<string[]> {
    return [...this.values.keys()]
      .filter((key) => key.startsWith(prefix))
      .sort((a, b) => a.localeCompare(b));
  }
}

function summaryFixture(): DatasetSummary {
  return {
    datasetId: "ds_123",
    importId: "imp_123",
    createdAt: "2026-01-01T00:00:00.000Z",
    totalRows: 10,
    trackRows: 10,
    videoRows: 0,
    episodeRows: 0,
    audiobookRows: 0,
    unknownRows: 0,
    meaningfulRows: 8,
    invalidRows: 0,
    firstTs: "2025-01-01T00:00:00.000Z",
    lastTs: "2025-01-02T00:00:00.000Z",
    totalMsPlayed: 9999,
    uniqueTracks: 3,
    uniqueArtists: 2,
    uniqueGenres: 2,
    yearBreakdown: [{ year: 2025, rows: 10, hoursPlayed: 2.77 }],
  };
}

describe("import jobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates and completes finalize job asynchronously", async () => {
    const store = new MemoryStore();
    const uid = "user_123";
    const importId = "imp_123";

    vi.mocked(finalizeImportSession).mockResolvedValue({
      datasetId: "ds_123",
      summary: summaryFixture(),
    });

    const job = await createFinalizeJob(uid, importId, store as never);
    await runFinalizeJobInBackground(uid, job.jobId, store as never);

    const saved = await getFinalizeJob(uid, job.jobId, store as never);

    expect(saved?.status).toBe("succeeded");
    expect(saved?.datasetId).toBe("ds_123");
    expect(saved?.summary?.totalRows).toBe(10);
    expect(saved?.finishedAt).not.toBeNull();
  });

  it("marks finalize job as failed when pipeline throws", async () => {
    const store = new MemoryStore();
    const uid = "user_456";
    const importId = "imp_456";

    vi.mocked(finalizeImportSession).mockRejectedValue(new Error("No uploaded JSON files found for this import."));

    const job = await createFinalizeJob(uid, importId, store as never);
    await runFinalizeJobInBackground(uid, job.jobId, store as never);

    const saved = await getFinalizeJob(uid, job.jobId, store as never);

    expect(saved?.status).toBe("failed");
    expect(saved?.datasetId).toBeNull();
    expect(saved?.errorMessage).toContain("No uploaded JSON files");
    expect(saved?.finishedAt).not.toBeNull();
  });

  it("returns the latest finalize job by createdAt", async () => {
    const store = new MemoryStore();
    const uid = "user_789";

    await createFinalizeJob(uid, "imp_old", store as never);
    await new Promise((resolve) => setTimeout(resolve, 2));
    const newest = await createFinalizeJob(uid, "imp_new", store as never);

    const latest = await getLatestFinalizeJob(uid, store as never);

    expect(latest?.jobId).toBe(newest.jobId);
    expect(latest?.importId).toBe("imp_new");
  });
});
