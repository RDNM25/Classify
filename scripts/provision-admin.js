import { cert, applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

if (process.env.FIREBASE_TARGET !== 'production') {
  throw new Error('Set FIREBASE_TARGET=production to prevent accidental emulator provisioning.');
}

const projectId = process.env.FIREBASE_PROJECT_ID;
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const schoolId = process.env.ADMIN_SCHOOL_ID?.trim() || 'classify-school';
const schoolName = process.env.SCHOOL_NAME?.trim();
const serviceAccountJson = process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON;

if (!projectId || !email || !schoolName) {
  throw new Error('Set FIREBASE_PROJECT_ID, ADMIN_EMAIL, and SCHOOL_NAME.');
}

const credential = serviceAccountJson ? cert(JSON.parse(serviceAccountJson)) : applicationDefault();
const app = getApps().find((candidate) => candidate.name === 'classify-admin-provisioner')
  || initializeApp({ projectId, credential }, 'classify-admin-provisioner');
const auth = getAuth(app);
const db = getFirestore(app);

let user;
try {
  user = await auth.getUserByEmail(email);
} catch (error) {
  if (error.code === 'auth/user-not-found') {
    throw new Error(`Create ${email} in Firebase Authentication first, then run this command again.`);
  }
  throw error;
}

await auth.setCustomUserClaims(user.uid, {
  ...user.customClaims,
  role: 'school-admin',
  schoolId,
});

await db.collection('schools').doc(schoolId).set({
  name: schoolName,
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });

console.log(`Granted school-admin access to ${email} for schools/${schoolId}.`);
console.log('Ask the admin to sign out and back in so Firebase Auth refreshes the custom claim.');
