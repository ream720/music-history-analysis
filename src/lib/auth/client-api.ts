"use client";

const API_REQUEST_ACTIVITY_EVENT = "spotify-farewell:api-request-activity";

let pendingApiRequestCount = 0;

function emitApiRequestActivity(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<{ pendingCount: number }>(API_REQUEST_ACTIVITY_EVENT, {
      detail: {
        pendingCount: pendingApiRequestCount,
      },
    }),
  );
}

function beginApiRequest(): void {
  pendingApiRequestCount += 1;
  emitApiRequestActivity();
}

function endApiRequest(): void {
  pendingApiRequestCount = Math.max(0, pendingApiRequestCount - 1);
  emitApiRequestActivity();
}

export function subscribeToApiRequestActivity(listener: (pendingCount: number) => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ pendingCount?: number }>;
    listener(custom.detail?.pendingCount ?? 0);
  };

  window.addEventListener(API_REQUEST_ACTIVITY_EVENT, handler as EventListener);
  listener(pendingApiRequestCount);

  return () => {
    window.removeEventListener(API_REQUEST_ACTIVITY_EVENT, handler as EventListener);
  };
}

export async function apiFetch<T>(
  input: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  beginApiRequest();
  try {
    const response = await fetch(input, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });

    const payload = await response.json();

    if (!response.ok) {
      const message =
        typeof payload?.error === "string"
          ? payload.error
          : `Request failed with status ${response.status}`;
      throw new Error(message);
    }

    return payload as T;
  } finally {
    endApiRequest();
  }
}
