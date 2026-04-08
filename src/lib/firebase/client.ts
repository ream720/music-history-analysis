import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";

import { firebasePublicConfig, hasFirebasePublicConfig } from "../../../firebase.config";

export const hasFirebaseClientConfig = hasFirebasePublicConfig;

function getClientApp() {
  if (!hasFirebaseClientConfig) {
    throw new Error("Firebase client config is missing. Set NEXT_PUBLIC_FIREBASE_* env vars.");
  }

  return getApps().length > 0 ? getApp() : initializeApp(firebasePublicConfig);
}

export function getClientAuth() {
  return getAuth(getClientApp());
}

export function getClientStorage() {
  return getStorage(getClientApp());
}
