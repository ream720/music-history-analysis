import type { NextRequest } from "next/server";

import { getAdminAuthOrThrow, hasFirebaseAdminConfig } from "@/lib/firebase/admin";

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
}

function getBearerToken(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  if (!authorization) {
    return null;
  }

  const [scheme, token] = authorization.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null;
  }

  return token;
}

function getCookieToken(request: NextRequest | Request): string | null {
  if ("cookies" in request && typeof request.cookies.get === "function") {
    return request.cookies.get("firebase_id_token")?.value ?? null;
  }

  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  const cookies = cookieHeader.split(";").map((entry) => entry.trim());
  for (const cookie of cookies) {
    if (cookie.startsWith("firebase_id_token=")) {
      return decodeURIComponent(cookie.slice("firebase_id_token=".length));
    }
  }

  return null;
}

export async function requireAuthenticatedUser(request: NextRequest | Request): Promise<AuthenticatedUser> {
  const devUid = request.headers.get("x-dev-uid");
  if (!hasFirebaseAdminConfig && process.env.NODE_ENV !== "production" && devUid) {
    return {
      uid: devUid,
      email: null,
    };
  }

  const token = getBearerToken(request) ?? getCookieToken(request);
  if (!token) {
    throw new Error("Missing Firebase ID token.");
  }

  const auth = getAdminAuthOrThrow();
  const decoded = await auth.verifyIdToken(token);

  return {
    uid: decoded.uid,
    email: decoded.email ?? null,
  };
}
