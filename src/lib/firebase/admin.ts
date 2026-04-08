import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";

import { firebasePublicProjectId, firebasePublicStorageBucket } from "../../../firebase.config";

const projectId = process.env.FIREBASE_PROJECT_ID ?? firebasePublicProjectId;
const storageBucket = process.env.FIREBASE_STORAGE_BUCKET ?? firebasePublicStorageBucket;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

export const resolvedFirebaseProjectId = projectId;
export const resolvedFirebaseStorageBucket = storageBucket;

export const hasFirebaseAdminConfig = Boolean(projectId || (clientEmail && privateKey));

function initializeAdminApp() {
  if (!hasFirebaseAdminConfig) {
    return null;
  }

  if (getApps().length > 0) {
    return getApp();
  }

  if (projectId && clientEmail && privateKey) {
    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
      storageBucket,
    });
  }

  return initializeApp({
    projectId,
    storageBucket,
  });
}

export function getAdminAuthOrThrow() {
  const app = initializeAdminApp();
  if (!app) {
    throw new Error("Firebase Admin is not configured.");
  }

  return getAuth(app);
}

export function getAdminStorageOrThrow() {
  const app = initializeAdminApp();
  if (!app) {
    throw new Error("Firebase Admin is not configured.");
  }

  return getStorage(app);
}
