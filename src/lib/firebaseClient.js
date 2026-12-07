import { getApp, getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || (import.meta.env.DEV ? 'demo-tugasnih-api-key' : ''),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || (import.meta.env.DEV ? 'demo-tugasnih-admin.firebaseapp.com' : ''),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || (import.meta.env.DEV ? 'demo-tugasnih-admin' : ''),
  appId: import.meta.env.VITE_FIREBASE_APP_ID || (import.meta.env.DEV ? '1:123456789:web:tugasnihlocal' : ''),
};

if (import.meta.env.PROD && Object.values(firebaseConfig).some((value) => !value)) {
  throw new Error('Firebase web app settings are missing. Add the VITE_FIREBASE_* variables in Vercel.');
}

if (import.meta.env.PROD && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
  throw new Error('Firebase Emulator connections must be disabled for production builds.');
}

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

if (import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true' && !auth.emulatorConfig) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}
