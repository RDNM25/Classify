import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { randomBytes } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const firebaseProjectId = process.env.FIREBASE_PROJECT_ID || 'classify-63510';
const firebaseCredentialJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const firebaseCredentialPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.resolve('serviceAccountKey.json');
const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!firebaseCredentialJson && !process.env.FIREBASE_SERVICE_ACCOUNT_PATH) throw new Error('Save the Firebase Admin JSON as serviceAccountKey.json or set FIREBASE_SERVICE_ACCOUNT_PATH in .env.local.');
if (!supabaseUrl || !supabaseKey) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.');

const firebaseCredential = firebaseCredentialJson
  ? JSON.parse(firebaseCredentialJson)
  : JSON.parse(await readFile(firebaseCredentialPath, 'utf8'));
if (firebaseCredential.project_id && firebaseCredential.project_id !== firebaseProjectId) {
  throw new Error(`The Firebase service-account project (${firebaseCredential.project_id}) does not match FIREBASE_PROJECT_ID (${firebaseProjectId}).`);
}
const firebaseApp = getApps()[0] || initializeApp({ projectId: firebaseProjectId, credential: cert(firebaseCredential) });
const firestore = getFirestore(firebaseApp);
const firebaseAuth = getAuth(firebaseApp);
const remappedUids = new Map();
const resetLinks = [];
const recordCounts = {};
const migratedSchools = new Set();
let skippedAuthUsers = 0;

function encodeValue(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return { __classifyType: 'bytes', base64: value.toString('base64') };
  if (Array.isArray(value)) return value.map(encodeValue);
  if (value && typeof value === 'object') {
    if (typeof value.latitude === 'number' && typeof value.longitude === 'number') return { __classifyType: 'geopoint', latitude: value.latitude, longitude: value.longitude };
    if (typeof value.path === 'string') return { __classifyType: 'reference', path: value.path };
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encodeValue(item)]));
  }
  return value;
}

function remapUidFields(value, key = '') {
  if (typeof value === 'string' && ['authUid', 'actorUid', 'recordedBy', 'updatedBy', 'createdBy', 'uid'].includes(key)) {
    return remappedUids.get(value) || value;
  }
  if (Array.isArray(value)) return value.map((item) => remapUidFields(item));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([childKey, item]) => [childKey, remapUidFields(item, childKey)]));
  return value;
}

async function supabaseRequest(pathname, { method = 'GET', body, authAdmin = false, query = '' } = {}) {
  const prefix = authAdmin ? '/auth/v1/admin' : '/rest/v1';
  const response = await fetch(supabaseUrl + prefix + pathname + (query ? '?' + query : ''), {
    method,
    headers: {
      apikey: supabaseKey,
      Authorization: 'Bearer ' + supabaseKey,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(method === 'POST' && !authAdmin ? { Prefer: 'resolution=merge-duplicates,return=minimal' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error('Supabase request failed (' + response.status + '): ' + (result?.message || result?.msg || result?.details || 'unknown error'));
  return result;
}

async function listFirebaseUsers() {
  const users = [];
  let pageToken;
  do {
    const result = await firebaseAuth.listUsers(1000, pageToken);
    users.push(...result.users);
    pageToken = result.pageToken;
  } while (pageToken);
  return users;
}

async function listSupabaseUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const result = await supabaseRequest('/users', { authAdmin: true, query: `page=${page}&per_page=1000` });
    const pageUsers = Array.isArray(result?.users) ? result.users : [];
    users.push(...pageUsers);
    if (pageUsers.length < 1000) return users;
  }
}

async function countSupabaseRows(table) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}?select=id&limit=1`, {
    headers: {
      apikey: supabaseKey,
      Authorization: 'Bearer ' + supabaseKey,
      Prefer: 'count=exact',
      Range: '0-0',
      'Range-Unit': 'items',
    },
  });
  if (!response.ok) throw new Error(`Could not verify Supabase table ${table} (${response.status}).`);
  const count = response.headers.get('content-range')?.match(/\/(\d+)$/)?.[1];
  if (count === undefined) throw new Error(`Supabase did not return an exact row count for ${table}.`);
  return Number(count);
}

async function collectSchoolRecords(schoolId, collectionRef, collectionPath, records) {
  const snapshot = await collectionRef.get();
  for (const document of snapshot.docs) {
    const data = encodeValue(document.data());
    records.push({ school_id: schoolId, collection: collectionPath, id: document.id, data });
    recordCounts[collectionPath] = (recordCounts[collectionPath] || 0) + 1;
    const subcollections = await document.ref.listCollections();
    for (const subcollection of subcollections) {
      await collectSchoolRecords(schoolId, subcollection, collectionPath + '/' + subcollection.id, records);
    }
  }
}

async function migrateUsers(users, allSchoolRows) {
  const memberByAuthUid = new Map();
  for (const row of allSchoolRows) {
    if (row.collection !== 'members') continue;
    const member = row.data;
    if (member.authUid) memberByAuthUid.set(member.authUid, { role: member.role, schoolId: row.school_id });
  }

  const existingUsers = await listSupabaseUsers();
  const existingByEmail = new Map(existingUsers.filter((user) => user.email).map((user) => [user.email.toLowerCase(), user]));
  const existingByFirebaseUid = new Map(existingUsers
    .filter((user) => user.user_metadata?.migrated_from_firebase_uid)
    .map((user) => [user.user_metadata.migrated_from_firebase_uid, user]));

  for (const sourceUser of users) {
    const profile = memberByAuthUid.get(sourceUser.uid);
    const sourceRole = sourceUser.customClaims?.role || profile?.role || '';
    const role = ['student', 'teacher', 'school-admin'].includes(sourceRole) ? sourceRole : 'unassigned';
    const schoolId = sourceUser.customClaims?.schoolId || profile?.schoolId || '';
    const email = sourceUser.email;
    if (!email) { skippedAuthUsers += 1; continue; }

    const metadata = {
      user_metadata: {
        full_name: sourceUser.displayName || email,
        migrated_from_firebase_uid: sourceUser.uid,
      },
      app_metadata: { provider: 'email', providers: ['email'], role, schoolId },
    };
    let user = existingByFirebaseUid.get(sourceUser.uid);
    const emailMatch = existingByEmail.get(email.toLowerCase());
    if (!user && emailMatch) {
      if (emailMatch.user_metadata?.migrated_from_firebase_uid !== sourceUser.uid) {
        throw new Error(`Supabase already has an unrelated account for ${email}. Resolve that account before migrating.`);
      }
      user = emailMatch;
    }
    if (user) {
      user = await supabaseRequest('/users/' + encodeURIComponent(user.id || user.uid), {
        method: 'PUT', authAdmin: true,
        body: {
          ...metadata,
          email,
          email_confirm: true,
          ban_duration: sourceUser.disabled ? '876000h' : 'none',
        },
      });
    } else {
      user = await supabaseRequest('/users', {
        method: 'POST', authAdmin: true,
        body: {
          email,
          password: randomBytes(36).toString('base64url'),
          email_confirm: true,
          ban_duration: sourceUser.disabled ? '876000h' : 'none',
          ...metadata,
        },
      });
    }
    const supabaseUserId = user.id || user.uid;
    if (!supabaseUserId) throw new Error(`Supabase did not return an id for ${email}.`);
    remappedUids.set(sourceUser.uid, supabaseUserId);
    const link = await supabaseRequest('/generate_link', {
      method: 'POST', authAdmin: true,
      body: {
        type: 'recovery',
        email,
        options: { redirectTo: process.env.SUPABASE_AUTH_REDIRECT_URL || 'https://classify.rdnm.my.id/' },
      },
    });
    const actionLink = link.action_link || link.properties?.action_link || '';
    if (!actionLink) throw new Error(`Supabase did not return a recovery link for ${email}.`);
    resetLinks.push({ email, actionLink });
  }
  return remappedUids.size;
}

async function writeSchoolRecords(rows) {
  const pageSize = 100;
  for (let offset = 0; offset < rows.length; offset += pageSize) {
    const batch = rows.slice(offset, offset + pageSize).map((row) => ({ ...row, data: remapUidFields(row.data), updated_at: new Date().toISOString() }));
    await supabaseRequest('/school_records', { method: 'POST', body: batch, query: 'on_conflict=school_id,collection,id' });
  }
}

async function main() {
  const rows = [];
  const rootCollections = await firestore.listCollections();
  for (const rootCollection of rootCollections) {
    const documents = await rootCollection.get();
    if (rootCollection.id === 'schools') {
      for (const schoolDocument of documents.docs) {
        migratedSchools.add(schoolDocument.id);
        await supabaseRequest('/schools', {
          method: 'POST',
          body: { id: schoolDocument.id, data: encodeValue(schoolDocument.data()), updated_at: new Date().toISOString() },
          query: 'on_conflict=id',
        });
        const collections = await schoolDocument.ref.listCollections();
        for (const collection of collections) await collectSchoolRecords(schoolDocument.id, collection, collection.id, rows);
      }
      continue;
    }
    const rootSchoolId = '__firebase_root__';
    if (!migratedSchools.has(rootSchoolId)) {
      await supabaseRequest('/schools', {
        method: 'POST',
        body: { id: rootSchoolId, data: { name: 'Firebase root collection migration' }, updated_at: new Date().toISOString() },
        query: 'on_conflict=id',
      });
      migratedSchools.add(rootSchoolId);
    }
    await collectSchoolRecords(rootSchoolId, rootCollection, rootCollection.id, rows);
  }

  const users = await listFirebaseUsers();
  await migrateUsers(users, rows);
  await writeSchoolRecords(rows);

  const [supabaseSchoolRows, supabaseRecordRows, supabaseAuthUsers] = await Promise.all([
    countSupabaseRows('schools'), countSupabaseRows('school_records'), listSupabaseUsers(),
  ]);
  if (supabaseSchoolRows < migratedSchools.size || supabaseRecordRows < rows.length || supabaseAuthUsers.length < remappedUids.size) {
    throw new Error('The imported row counts did not match the source counts; Firebase data is still untouched.');
  }

  const outputDirectory = path.resolve('.migration-output');
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(path.join(outputDirectory, 'password-reset-links.json'), JSON.stringify(resetLinks, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({
    firebaseProjectId,
    source: { schools: migratedSchools.size, firestoreRecords: rows.length, authUsers: users.length },
    supabase: { schools: supabaseSchoolRows, firestoreRecords: supabaseRecordRows, authUsers: supabaseAuthUsers.length },
    importedAuthUsers: remappedUids.size,
    skippedAuthUsers,
    recordsByCollection: recordCounts,
    passwordResetLinksFile: '.migration-output/password-reset-links.json',
  }, null, 2));
}

main().catch((error) => {
  console.error('Firebase to Supabase migration stopped:', error.message);
  process.exitCode = 1;
});
