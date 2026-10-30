import * as admin from "firebase-admin";

let adminApp: admin.app.App | null = null;
let adminDb: admin.firestore.Firestore | null = null;
let adminStorage: admin.storage.Storage | null = null;

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
let privateKey = process.env.FIREBASE_PRIVATE_KEY;

if (privateKey) {
  // Handle literal newlines from env strings
  privateKey = privateKey.replace(/\\n/g, "\n");
}

if (projectId && clientEmail && privateKey) {
  try {
    if (admin.apps.length === 0) {
      adminApp = admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey,
        }),
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
      });
    } else {
      adminApp = admin.apps[0]!;
    }
    adminDb = admin.firestore(adminApp);
    adminStorage = admin.storage(adminApp);
  } catch (error) {
    console.warn("[Firebase Admin] Failed to initialize Admin SDK:", error);
  }
} else {
  // Informative log during development/demo execution
  // console.log("[Firebase Admin] Credentials not configured. Operating in In-Memory / Demo Store mode.");
}

export function getAdminFirestore(): admin.firestore.Firestore | null {
  return adminDb;
}

export function getAdminStorage(): admin.storage.Storage | null {
  return adminStorage;
}

export function isFirebaseConfigured(): boolean {
  return adminDb !== null;
}
