import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  reauthenticateWithPopup,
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

export async function createHsaReceiptsDriveFolder({
  folderName = 'Meridian — HSA Receipt Shoebox',
  shareWithEmails = [],
} = {}) {
  const user = isCloudConfigured ? auth?.currentUser : null;
  if (!user) {
    return {
      fallbackOpenDrive: true,
      reason: 'Google Drive API creation requires Cloud Sync sign-in. In Demo / Local mode, create a folder in Google Drive and paste its URL here.',
    };
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  const params = { prompt: 'consent' };
  if (user.email) params.login_hint = user.email;
  provider.setCustomParameters(params);

  const result = await reauthenticateWithPopup(user, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google Drive access token was not granted. Please retry consent or paste a Drive folder URL.');
  }

  const createResp = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink,owners(emailAddress)',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: String(folderName || 'Meridian — HSA Receipt Shoebox').trim(),
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  const created = await createResp.json().catch(() => ({}));
  if (!createResp.ok || !created?.id) {
    const msg = created?.error?.message || `Google Drive API HTTP ${createResp.status}`;
    throw new Error(msg);
  }

  const ownerEmail = created?.owners?.[0]?.emailAddress || user.email || '';
  const folderUrl =
    created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`;

  const ownerLower = String(ownerEmail || '').toLowerCase();
  const targets = [...new Set((shareWithEmails || []).map((e) => String(e || '').trim().toLowerCase()))]
    .filter((e) => e && e.includes('@') && e !== ownerLower);

  const sharedWith = [];
  const shareWarnings = [];
  for (const emailAddress of targets) {
    try {
      const pResp = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(created.id)}/permissions?sendNotificationEmail=false`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            type: 'user',
            role: 'writer',
            emailAddress,
          }),
        }
      );
      if (pResp.ok) sharedWith.push(emailAddress);
      else {
        const pErr = await pResp.json().catch(() => ({}));
        shareWarnings.push(`${emailAddress}: ${pErr?.error?.message || pResp.status}`);
      }
    } catch (err) {
      shareWarnings.push(`${emailAddress}: ${err?.message || 'share failed'}`);
    }
  }

  return {
    folderId: created.id,
    folderName: created.name || folderName,
    folderUrl,
    ownerEmail,
    sharedWith,
    shareWarnings,
  };
}

export async function createExecutionBlueprintGoogleDoc({
  title = 'Meridian Retirement Execution Blueprint',
  htmlContent = '',
} = {}) {
  const user = isCloudConfigured ? auth?.currentUser : null;
  if (!user) {
    return {
      fallbackLocalExport: true,
      reason: 'In Demo / Local mode, the formatted Blueprint is copied to your clipboard — press Paste (Cmd+V / Ctrl+V) inside the new Google Doc, or download .md / .html.',
    };
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('https://www.googleapis.com/auth/drive.file');
  const params = { prompt: 'consent' };
  if (user.email) params.login_hint = user.email;
  provider.setCustomParameters(params);

  const result = await reauthenticateWithPopup(user, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Google Drive access token was not granted. Please retry or download/copy the Blueprint.');
  }

  const boundary = `meridian_bp_${Date.now()}`;
  const metadata = JSON.stringify({
    name: String(title || 'Meridian Retirement Execution Blueprint').trim(),
    mimeType: 'application/vnd.google-apps.document',
  });
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
    `${htmlContent}\r\n` +
    `--${boundary}--`;

  const resp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  const created = await resp.json().catch(() => ({}));
  if (!resp.ok || !created?.id) {
    throw new Error(created?.error?.message || `Google Drive API HTTP ${resp.status}`);
  }
  return {
    docId: created.id,
    docName: created.name || title,
    docUrl: created.webViewLink || `https://docs.google.com/document/d/${created.id}/edit`,
  };
}


