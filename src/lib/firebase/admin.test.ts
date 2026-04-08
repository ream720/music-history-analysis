import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnv = { ...process.env };

async function loadAdminModule() {
  vi.resetModules();
  return import("./admin");
}

describe("firebase admin config resolution", () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("prefers FIREBASE_STORAGE_BUCKET over shared public bucket", async () => {
    process.env.FIREBASE_STORAGE_BUCKET = "server-bucket.appspot.com";
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "public-bucket.firebasestorage.app";
    process.env.FIREBASE_PROJECT_ID = "server-project";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "public-project";

    const admin = await loadAdminModule();

    expect(admin.resolvedFirebaseStorageBucket).toBe("server-bucket.appspot.com");
  });

  it("falls back to shared public bucket when FIREBASE_STORAGE_BUCKET is unset", async () => {
    delete process.env.FIREBASE_STORAGE_BUCKET;
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "public-bucket.firebasestorage.app";
    process.env.FIREBASE_PROJECT_ID = "server-project";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "public-project";

    const admin = await loadAdminModule();

    expect(admin.resolvedFirebaseStorageBucket).toBe("public-bucket.firebasestorage.app");
  });
});
