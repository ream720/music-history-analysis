import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/server-auth", () => ({
  requireAuthenticatedUser: vi.fn(),
}));

vi.mock("@/lib/server/pipeline", () => ({
  createImportSession: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/auth/server-auth";
import { createImportSession } from "@/lib/server/pipeline";

import { POST } from "./route";

function buildRequest(body: unknown): Request {
  return new Request("http://localhost/api/imports/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/imports/create", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 for auth failures", async () => {
    vi.mocked(requireAuthenticatedUser).mockRejectedValue(new Error("Missing Firebase ID token."));

    const response = await POST(
      buildRequest({
        files: [{ name: "Streaming_History_0.json", size: 100, contentType: "application/json" }],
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
    vi.mocked(createImportSession).mockRejectedValue(new Error("The specified bucket does not exist."));

    const response = await POST(
      buildRequest({
        files: [{ name: "Streaming_History_0.json", size: 100, contentType: "application/json" }],
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: "The specified bucket does not exist.",
    });
  });
});
