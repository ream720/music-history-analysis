import { randomUUID } from "node:crypto";

import type { ImportFinalizeJob } from "@/lib/types";
import { getObjectStore, type ObjectStore } from "@/lib/server/object-store";
import { finalizeImportSession } from "@/lib/server/pipeline";
import { importFinalizeJobPath, importJobsPrefix } from "@/lib/server/storage-paths";

const runningJobs = new Set<string>();

function newJobId(): string {
  return `job_${Date.now()}_${randomUUID().slice(0, 8)}`;
}

function jobKey(uid: string, jobId: string): string {
  return `${uid}:${jobId}`;
}

export async function createFinalizeJob(
  uid: string,
  importId: string,
  objectStore = getObjectStore(),
): Promise<ImportFinalizeJob> {
  const now = new Date().toISOString();
  const job: ImportFinalizeJob = {
    jobId: newJobId(),
    uid,
    importId,
    status: "queued",
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    datasetId: null,
    summary: null,
    errorMessage: null,
  };

  await objectStore.putJson(importFinalizeJobPath(uid, job.jobId), job);
  return job;
}

export async function getFinalizeJob(
  uid: string,
  jobId: string,
  objectStore = getObjectStore(),
): Promise<ImportFinalizeJob | null> {
  return objectStore.getJson<ImportFinalizeJob>(importFinalizeJobPath(uid, jobId));
}

function toSortableTime(iso: string | null | undefined): number {
  if (!iso) {
    return 0;
  }

  const value = new Date(iso).getTime();
  return Number.isNaN(value) ? 0 : value;
}

export async function getLatestFinalizeJob(
  uid: string,
  objectStore = getObjectStore(),
): Promise<ImportFinalizeJob | null> {
  const jobPaths = (await objectStore.list(importJobsPrefix(uid))).filter((path) => path.endsWith(".json"));
  if (jobPaths.length === 0) {
    return null;
  }

  const candidates = await Promise.all(
    jobPaths.slice(-25).map((jobPath) => objectStore.getJson<ImportFinalizeJob>(jobPath)),
  );
  const jobs = candidates.filter((job): job is ImportFinalizeJob => job !== null);
  if (jobs.length === 0) {
    return null;
  }

  return jobs.sort((a, b) => toSortableTime(b.createdAt) - toSortableTime(a.createdAt))[0];
}

async function writeJob(
  uid: string,
  jobId: string,
  nextJob: ImportFinalizeJob,
  objectStore: ObjectStore,
): Promise<void> {
  await objectStore.putJson(importFinalizeJobPath(uid, jobId), nextJob);
}

export async function runFinalizeJobInBackground(
  uid: string,
  jobId: string,
  objectStore = getObjectStore(),
): Promise<void> {
  const key = jobKey(uid, jobId);
  if (runningJobs.has(key)) {
    return;
  }

  runningJobs.add(key);

  try {
    const existing = await getFinalizeJob(uid, jobId, objectStore);
    if (!existing) {
      return;
    }

    if (existing.status === "succeeded" || existing.status === "failed") {
      return;
    }

    const startNow = new Date().toISOString();
    const running: ImportFinalizeJob = {
      ...existing,
      status: "running",
      startedAt: existing.startedAt ?? startNow,
      updatedAt: startNow,
      errorMessage: null,
    };
    await writeJob(uid, jobId, running, objectStore);

    try {
      const finalized = await finalizeImportSession(uid, existing.importId, objectStore);
      const finishNow = new Date().toISOString();
      const succeeded: ImportFinalizeJob = {
        ...running,
        status: "succeeded",
        finishedAt: finishNow,
        updatedAt: finishNow,
        datasetId: finalized.datasetId,
        summary: finalized.summary,
        errorMessage: null,
      };
      await writeJob(uid, jobId, succeeded, objectStore);
    } catch (error) {
      const finishNow = new Date().toISOString();
      const message = error instanceof Error ? error.message : "Import finalize job failed.";
      const failed: ImportFinalizeJob = {
        ...running,
        status: "failed",
        finishedAt: finishNow,
        updatedAt: finishNow,
        errorMessage: message,
      };
      await writeJob(uid, jobId, failed, objectStore);
    }
  } finally {
    runningJobs.delete(key);
  }
}
