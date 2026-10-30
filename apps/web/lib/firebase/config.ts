import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getFirestore, Firestore } from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";
import { getAuth, Auth } from "firebase/auth";

const clientConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let clientApp: FirebaseApp | null = null;
let clientDb: Firestore | null = null;
let clientStorage: FirebaseStorage | null = null;
let clientAuth: Auth | null = null;

// Only initialize if mandatory project ID is present
if (clientConfig.projectId && clientConfig.apiKey) {
  try {
    clientApp = getApps().length > 0 ? getApp() : initializeApp(clientConfig);
    clientDb = getFirestore(clientApp);
    clientStorage = getStorage(clientApp);
    clientAuth = getAuth(clientApp);
  } catch (err) {
    console.warn("[Firebase Client] Initialisation error:", err);
  }
}

export { clientApp, clientDb, clientStorage, clientAuth };
