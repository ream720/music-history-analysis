import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnv = { ...process.env };

async function loadConfigModule() {
  vi.resetModules();
  return import("../../../firebase.config");
}

describe("firebase public config", () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("builds env-backed public config", async () => {
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "test-api-key";
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "test.firebaseapp.com";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project";
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "test.firebasestorage.app";
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID = "123456";
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:123456:web:abcdef";

    const config = await loadConfigModule();

    expect(config.firebasePublicConfig).toMatchObject({
      apiKey: "test-api-key",
      authDomain: "test.firebaseapp.com",
      projectId: "test-project",
      storageBucket: "test.firebasestorage.app",
      messagingSenderId: "123456",
      appId: "1:123456:web:abcdef",
    });
    expect(config.hasFirebasePublicConfig).toBe(true);
    expect(config.firebasePublicStorageBucket).toBe("test.firebasestorage.app");
  });

  it("marks config missing when required env vars are absent", async () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "test.firebaseapp.com";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project";
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "test.firebasestorage.app";
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID = "123456";
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:123456:web:abcdef";

    const config = await loadConfigModule();

    expect(config.hasFirebasePublicConfig).toBe(false);
  });
});
