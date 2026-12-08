import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { getFirebaseAdminAuth } from '../server/firebaseAdmin.js';
import { db, FieldValue } from '../server/supabaseStore.js';
import { buildDemoData } from './demo-data.js';

const email = 'admin@tugasnih.local';
const password = 'TugasNih2026!';
const schoolId = 'demo-school';
const auth = getFirebaseAdminAuth();

let user;
try {
  user = await auth.getUserByEmail(email);
} catch {
  user = await auth.createUser({ email, password, displayName: 'Admin Sekolah Demo', emailVerified: true });
}
await auth.setCustomUserClaims(user.uid, { role: 'school-admin', schoolId });

const sample = buildDemoData({ actorUid: user.uid });
const school = db.collection('schools').doc(schoolId);
const marker = school.collection('_system').doc('sample-data-v1');

if (!(await marker.get()).exists) {
  await school.set({ ...sample.school, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  const batch = db.batch();
  Object.entries(sample.collections).forEach(([collection, records]) => {
    records.forEach((record) => {
      const { id, ...data } = record;
      batch.create(school.collection(collection).doc(id), data);
    });
  });
  batch.create(marker, {
    version: 1,
    seededAt: FieldValue.serverTimestamp(),
    recordCounts: Object.fromEntries(Object.entries(sample.collections).map(([name, records]) => [name, records.length])),
  });
  await batch.commit();
}

console.log('Firebase Auth Emulator is ready.');
console.log('Demo school data is stored in the connected Supabase database.');
