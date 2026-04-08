const CLIENT_ERROR_MESSAGES = new Set([
  "No JSON files were provided.",
  "Import manifest not found.",
  "No uploaded JSON files found for this import.",
]);

function isAuthError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = (error as Error & { code?: string }).code;
  if (typeof code === "string" && code.startsWith("auth/")) {
    return true;
  }

  const message = error.message.toLowerCase();
  return message.includes("firebase id token") || message.includes("id token");
}

export function classifyImportRouteError(error: unknown): { status: number; message: string } {
  const message = error instanceof Error ? error.message : "Request failed.";

  if (isAuthError(error)) {
    return {
      status: 401,
      message,
    };
  }

  if (CLIENT_ERROR_MESSAGES.has(message)) {
    return {
      status: 400,
      message,
    };
  }

  return {
    status: 500,
    message,
  };
}
