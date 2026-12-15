import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage, type Storage } from "firebase-admin/storage";

let adminApp: App | null = null;
let adminDb: Firestore | null = null;
let adminStorage: Storage | null = null;

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
let privateKey = process.env.FIREBASE_PRIVATE_KEY;

if (privateKey) {
  // Handle literal newlines from env strings
  privateKey = privateKey.replace(/\\n/g, "\n");
}

if (projectId && clientEmail && privateKey) {
  try {
    const existingApps = getApps();
    if (existingApps.length === 0) {
      adminApp = initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey,
        }),
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
      });
    } else {
      adminApp = existingApps[0]!;
    }
    adminDb = getFirestore(adminApp);
    adminStorage = getStorage(adminApp);
  } catch (error) {
    console.warn("[Firebase Admin] Failed to initialize Admin SDK:", error);
  }
}

export function getAdminFirestore(): Firestore | null {
  return adminDb;
}

export function getAdminStorage(): Storage | null {
  return adminStorage;
}

export function isFirebaseConfigured(): boolean {
  return adminDb !== null;
}
