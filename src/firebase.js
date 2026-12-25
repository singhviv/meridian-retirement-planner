import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

const env = import.meta.env || {};
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
};
const firestoreDatabaseId = env.VITE_FIRESTORE_DATABASE_ID || '(default)';

// Automatically runs in Option 2 (Multi-Tenant Cloud Sync) when Firebase env vars are set,
// or Option 3 (Local-First Browser Mode) when running locally / on static hosts without Firebase.
export const isCloudConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
);

let authInstance = null;
let dbInstance = null;

if (isCloudConfigured) {
  const app = initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  try {
    dbInstance = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firestoreDatabaseId
    );
  } catch {
    dbInstance = getFirestore(app, firestoreDatabaseId);
  }
}

export const auth = authInstance;
export const db = dbInstance;

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export function handleFirestoreError(error, operationType, path) {
  const u = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path: path ?? null,
    userId: u?.uid ?? null,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function normalizeLocalhostOrReturnUrl() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return { redirected: true, standaloneUrl };
  }
  return { redirected: false, standaloneUrl };
}

export function isEmbeddedIframe() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandalonePwa() {
  return (
    window.navigator.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)')?.matches === true
  );
}

export function isIosInAppBrowser() {
  const ua = navigator.userAgent || '';
  return isIosDevice() && /CriOS|FxiOS|EdgiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp/i.test(ua);
}

// Multi-Tenant Sign-In: any verified Google account gets their own isolated Firestore vault
export async function signInWithGoogle() {
  if (!auth) return null;
  const { redirected } = normalizeLocalhostOrReturnUrl();
  if (redirected) return null;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return {
    user: result.user,
    role: 'owner',
    displayName: result.user.displayName || result.user.email || 'User',
  };
}

export async function signOutUser() {
  if (auth) await signOut(auth);
}

export function subscribeAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
