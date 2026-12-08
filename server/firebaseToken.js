import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getFirebaseAdminAuth } from './firebaseAdmin.js';

const firebaseSigningKeys = createRemoteJWKSet(new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
));

export async function verifyFirebaseIdToken(token) {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    return getFirebaseAdminAuth().verifyIdToken(token);
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required to verify Firebase sign-in tokens.');

  const { payload } = await jwtVerify(token, firebaseSigningKeys, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  });

  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Firebase ID token is missing its user ID.');
  }

  return { ...payload, uid: payload.sub };
}
