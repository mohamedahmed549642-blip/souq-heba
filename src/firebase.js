import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getStorage, ref, uploadString, getDownloadURL } from 'firebase/storage';
import { getAuth } from 'firebase/auth';

// Main Firebase project: souq-heba-eu (EU region) — used for Auth and Firestore
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyD4jCZT5zemkMWCNMPpvbMwCv8_T8-Adeo",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "souq-heba-eu.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "souq-heba-eu",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "souq-heba-eu.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "480020996229",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:480020996229:web:0bb06a2c91be7fd1a289ec"
};

// Legacy project (souq-heba, US) — kept ONLY for Firebase Storage:
// existing product photos live in its bucket, so uploads keep targeting it
const legacyStorageConfig = {
  apiKey: "AIzaSyBkmyVjSnofyWpAqGUISmwdAyOZmKhuSsw",
  authDomain: "souq-heba.firebaseapp.com",
  projectId: "souq-heba",
  storageBucket: "souq-heba.firebasestorage.app",
  messagingSenderId: "629249309572",
  appId: "1:629249309572:web:85fce5f90bba9e848d7bd1"
};

// Check if Firebase credentials are provided
export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let app = null;
let db = null;
let storage = null;
let auth = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().find(a => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
    db = getFirestore(app);
    auth = getAuth(app);
    // Storage stays on the legacy souq-heba bucket (existing photos + rules live there)
    const legacyApp =
      getApps().find(a => a.name === 'legacy-storage') ||
      initializeApp(legacyStorageConfig, 'legacy-storage');
    storage = getStorage(legacyApp);
  } catch (error) {
    console.warn('⚠️ Firebase initialization warning:', error);
  }
}

/**
 * Upload an image (data URL base64) to Firebase Storage
 * Returns public download URL if successful, or null on fallback
 */
export const uploadImageToFirebase = async (base64Data, filename) => {
  if (!storage) return null;
  try {
    const ext = filename ? filename.split('.').pop() || 'jpg' : 'jpg';
    const fileRef = ref(storage, `products/photo_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.${ext}`);
    await uploadString(fileRef, base64Data, 'data_url');
    const downloadURL = await getDownloadURL(fileRef);
    return downloadURL;
  } catch (err) {
    console.warn('Firebase Storage upload failed, falling back to local server:', err);
    return null;
  }
};

export { app, db, storage, auth };
export default app;
