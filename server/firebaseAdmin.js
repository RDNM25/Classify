import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const app = getApps()[0] || initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || 'demo-tugasnih-admin' });

export const adminAuth = getAuth(app);
export const db = getFirestore(app);
export const serverTimestamp = () => new Date();
