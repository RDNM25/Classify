import dotenv from 'dotenv';
if (!process.env.VERCEL && process.env.FIREBASE_TARGET !== 'production') {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_PROJECT_ID || (process.env.VERCEL ? '' : 'demo-tugasnih-admin');
const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const credential = serviceAccountJson
  ? cert(JSON.parse(serviceAccountJson))
  : process.env.GOOGLE_APPLICATION_CREDENTIALS
    ? applicationDefault()
    : undefined;

if (process.env.VERCEL && (!projectId || !credential)) {
  throw new Error('Set FIREBASE_PROJECT_ID and FIREBASE_SERVICE_ACCOUNT_JSON in Vercel before serving API requests.');
}

const app = getApps()[0] || initializeApp({
  projectId,
  ...(credential ? { credential } : {}),
});

export const adminAuth = getAuth(app);
export const db = getFirestore(app);
export const serverTimestamp = () => new Date();
