"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";

import { getClientAuth, hasFirebaseClientConfig } from "@/lib/firebase/client";

export interface ClientAuthState {
  loading: boolean;
  user: User | null;
  idToken: string | null;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
}

function setAuthCookie(token: string | null): void {
  if (typeof document === "undefined") {
    return;
  }

  if (!token) {
    document.cookie = "firebase_id_token=; Max-Age=0; path=/; SameSite=Lax";
    return;
  }

  document.cookie = `firebase_id_token=${encodeURIComponent(token)}; Max-Age=3600; path=/; SameSite=Lax`;
}

export function useClientAuth(): ClientAuthState {
  const [loading, setLoading] = useState(hasFirebaseClientConfig);
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    hasFirebaseClientConfig ? null : "Missing NEXT_PUBLIC_FIREBASE_* client env vars.",
  );

  useEffect(() => {
    if (!hasFirebaseClientConfig) {
      return;
    }

    const auth = getClientAuth();

    const unsubscribe = onIdTokenChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIdToken(null);
        setAuthCookie(null);
        setLoading(false);
        return;
      }

      const token = await nextUser.getIdToken();
      setIdToken(token);
      setAuthCookie(token);
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const wrapAction = useCallback(async (action: () => Promise<void>) => {
    try {
      setError(null);
      await action();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Authentication failed.";
      setError(message);
      throw cause;
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!hasFirebaseClientConfig) {
      return;
    }

    await wrapAction(async () => {
      const auth = getClientAuth();
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    });
  }, [wrapAction]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!hasFirebaseClientConfig) {
        return;
      }

      await wrapAction(async () => {
        const auth = getClientAuth();
        await signInWithEmailAndPassword(auth, email, password);
      });
    },
    [wrapAction],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!hasFirebaseClientConfig) {
        return;
      }

      await wrapAction(async () => {
        const auth = getClientAuth();
        await createUserWithEmailAndPassword(auth, email, password);
      });
    },
    [wrapAction],
  );

  const signOutUser = useCallback(async () => {
    if (!hasFirebaseClientConfig) {
      return;
    }

    await wrapAction(async () => {
      const auth = getClientAuth();
      await signOut(auth);
      setIdToken(null);
      setAuthCookie(null);
    });
  }, [wrapAction]);

  return useMemo(
    () => ({
      loading,
      user,
      idToken,
      error,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      signOutUser,
    }),
    [error, idToken, loading, signInWithEmail, signInWithGoogle, signOutUser, signUpWithEmail, user],
  );
}
