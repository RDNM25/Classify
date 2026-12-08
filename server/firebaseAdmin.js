import dotenv from 'dotenv';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}

let cachedAuth;

export function getFirebaseAdminAuth() {
  if (cachedAuth) return cachedAuth;

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || (process.env.VERCEL ? '' : 'demo-tugasnih-admin');
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON;
  const credential = serviceAccountJson
    ? cert(JSON.parse(serviceAccountJson))
    : process.env.GOOGLE_APPLICATION_CREDENTIALS
      ? applicationDefault()
      : undefined;

  if (process.env.VERCEL && (!projectId || !credential)) {
    throw new Error('Firebase Admin credentials are required only for Firebase account management.');
  }

  const app = getApps().find((candidate) => candidate.name === 'classify-auth-admin')
    || initializeApp({ projectId, ...(credential ? { credential } : {}) }, 'classify-auth-admin');
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export const adminAuth = new Proxy({}, {
  get(_target, property) {
    const auth = getFirebaseAdminAuth();
    const value = auth[property];
    return typeof value === 'function' ? value.bind(auth) : value;
  },
});
