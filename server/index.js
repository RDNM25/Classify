import dotenv from 'dotenv';
if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}
import express from 'express';
import { db, FieldValue, supabase } from './supabaseStore.js';
import { supabaseAuth } from './supabaseAdmin.js';
import { buildDemoData } from '../scripts/demo-data.js';

const app = express();
const port = Number(process.env.API_PORT || 8787);
app.use(express.json({ limit: '5mb' }));

const productionDemoSchoolId = 'demo-school';
let productionDemoSchoolReady;
const holidayCache = new Map();

async function seedProductionDemoSchool() {
  const sample = buildDemoData({ actorUid: 'classify-production-demo' });
  const school = db.collection('schools').doc(productionDemoSchoolId);
  const seedMarker = school.collection('_system').doc('sample-data-v1');
  if ((await seedMarker.get()).exists) return;
  const entries = Object.entries(sample.collections).flatMap(([collection, records]) => records.map((record) => {
    const { id, ...data } = record;
    return { ref: school.collection(collection).doc(id), data };
  }));

  await school.set({ ...sample.school, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  const batch = db.batch();
  entries.forEach((entry) => batch.create(entry.ref, entry.data));
  batch.create(seedMarker, {
    version: 1,
    seededAt: FieldValue.serverTimestamp(),
    recordCounts: Object.fromEntries(Object.entries(sample.collections).map(([name, records]) => [name, records.length])),
  });
  await batch.commit();
}

function ensureProductionDemoSchool() {
  if (!productionDemoSchoolReady) {
    productionDemoSchoolReady = seedProductionDemoSchool().catch((error) => {
      productionDemoSchoolReady = undefined;
      throw error;
    });
  }
  return productionDemoSchoolReady;
}

app.get('/api/health', async (_req, res, next) => {
  const firebaseProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  const productionDemo = Boolean(process.env.VERCEL && firebaseProjectId === 'classify-63510');
  try {
    await db.healthCheck();
    if (productionDemo) await ensureProductionDemoSchool();
    res.json({ ok: true, mode: 'supabase', demoDataReady: Boolean(productionDemo) });
  } catch (error) { next(error); }
});

app.use((req, _res, next) => {
  const rewrittenUrl = new URL(req.url, 'http://localhost');
  if (req.method === 'PATCH' && rewrittenUrl.pathname === '/api/me' && rewrittenUrl.searchParams.get('__classify_route') === 'school') {
    rewrittenUrl.pathname = '/api/school';
    rewrittenUrl.searchParams.delete('__classify_route');
  }

  const memberId = rewrittenUrl.searchParams.get('__classify_member_id');
  const memberAction = rewrittenUrl.searchParams.get('__classify_member_action');
  if (rewrittenUrl.pathname === '/api/members' && memberId && !memberId.includes('/')) {
    rewrittenUrl.pathname = `/api/members/${encodeURIComponent(memberId)}${memberAction === 'account' ? '/account' : ''}`;
    rewrittenUrl.searchParams.delete('__classify_member_id');
    rewrittenUrl.searchParams.delete('__classify_member_action');
  }

  const apiResource = rewrittenUrl.pathname.match(/^\/api\/(members|classes|attendance|payments|events|calendar-notes)$/)?.[1];
  const recordId = rewrittenUrl.searchParams.get('__classify_record_id');
  if (apiResource && recordId && !recordId.includes('/')) {
    rewrittenUrl.pathname = `/api/${apiResource}/${encodeURIComponent(recordId)}`;
    rewrittenUrl.searchParams.delete('__classify_record_id');
  }
  req.url = `${rewrittenUrl.pathname}${rewrittenUrl.search}`;
  next();
});

async function requireSchoolAdmin(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Silakan masuk untuk melanjutkan.' });

  try {
    const claims = await supabaseAuth.getUser(token);
    if (claims.role !== 'school-admin' || !claims.schoolId) {
      return res.status(403).json({ error: 'Akses khusus administrator sekolah.' });
    }
    if (process.env.VERCEL && claims.schoolId === productionDemoSchoolId) await ensureProductionDemoSchool();
    req.admin = { uid: claims.uid, email: claims.email, schoolId: claims.schoolId };
    next();
  } catch {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' });
  }
}

app.use('/api', (req, res, next) => req.path === '/health' ? next() : requireSchoolAdmin(req, res, next));

// Vercel routes the backup URLs through the existing resource functions to stay
// within the Hobby plan's serverless-function limit. Restore the original API
// paths when that rewrite target reaches this Express app.
app.use((req, _res, next) => {
  const aliases = {
    '/api/resources/backup': '/api/backup',
    '/api/resources/backup/restore': '/api/backup/restore',
  };
  const originalPath = req.path;
  const aliasedPath = aliases[originalPath];
  if (aliasedPath) req.url = `${aliasedPath}${req.url.slice(originalPath.length)}`;
  next();
});

const schoolRef = (req, collection) => db.collection('schools').doc(req.admin.schoolId).collection(collection);
const asRecord = (doc) => ({ id: doc.id, ...doc.data() });
const writeAudit = (req, action, entity, entityId, detail = {}) => schoolRef(req, 'auditLogs').add({
  actorUid: req.admin.uid,
  actorEmail: req.admin.email || '',
  action,
  entity,
  entityId,
  detail,
  createdAt: FieldValue.serverTimestamp(),
});
const cleanString = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const weekdays = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const semesters = ['Ganjil', 'Genap'];
const eventTypes = ['Kegiatan sekolah', 'Rapat', 'Akademik', 'Tugas', 'Ujian', 'Ekstrakurikuler', 'Libur', 'Pengumuman'];
const resourceCollections = {
  subjects: 'subjects',
  schedules: 'schedules',
  assignments: 'assignments',
  grades: 'grades',
  uniforms: 'uniforms',
  duties: 'duties',
};

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseDate(value) {
  if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value;
  if (value && typeof value.toDate === 'function') return parseDate(value.toDate());
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function validTime(value) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

async function memberReference(req, id, role) {
  const snapshot = await schoolRef(req, 'members').doc(id).get();
  if (!snapshot.exists || snapshot.data().role !== role || snapshot.data().status === 'inactive') {
    throw badRequest(role === 'teacher' ? 'Pilih guru yang aktif.' : 'Pilih siswa yang aktif.');
  }
  return { id: snapshot.id, ...snapshot.data() };
}

async function createMemberAuthAccount(req, email, fullName, role) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email yang valid diperlukan untuk membuat akun masuk.');
  let account;
  try {
    account = await supabaseAuth.createUser({ email, displayName: fullName, role, schoolId: req.admin.schoolId });
    return { authUid: account.uid, setupLink: account.setupLink };
  } catch (error) {
    if (account) await supabaseAuth.deleteUser(account.uid).catch(() => {});
    if (error.code === 'auth/email-already-exists') throw badRequest('Email ini sudah memiliki akun.');
    throw error;
  }
}

async function classReference(req, id) {
  const snapshot = await schoolRef(req, 'classes').doc(id).get();
  if (!snapshot.exists || snapshot.data().status === 'inactive') throw badRequest('Pilih kelas yang aktif.');
  return { id: snapshot.id, ...snapshot.data() };
}

async function subjectReference(req, id) {
  const snapshot = await schoolRef(req, 'subjects').doc(id).get();
  if (!snapshot.exists || snapshot.data().status === 'inactive') throw badRequest('Pilih mata pelajaran yang aktif.');
  return { id: snapshot.id, ...snapshot.data() };
}

function normalizeResource(resource, body) {
  const text = (field, max = 120) => cleanString(body[field], max);
  const semester = text('semester', 12) || 'Ganjil';
  const academicYear = text('academicYear', 20) || '2026/2027';
  if (!semesters.includes(semester)) throw badRequest('Pilih semester ganjil atau genap.');

  if (resource === 'subjects') {
    const name = text('name', 100);
    if (!name) throw badRequest('Nama mata pelajaran wajib diisi.');
    return { name, code: text('code', 20), grade: text('grade', 30), teacherId: text('teacherId', 80), semester, academicYear };
  }
  if (resource === 'schedules') {
    const record = {
      subjectId: text('subjectId', 80), classId: text('classId', 80), teacherId: text('teacherId', 80),
      dayOfWeek: text('dayOfWeek', 16), startTime: text('startTime', 5), endTime: text('endTime', 5),
      semester, academicYear, location: text('location', 100),
    };
    if (!record.subjectId || !record.classId || !record.teacherId || !weekdays.includes(record.dayOfWeek) || !validTime(record.startTime) || !validTime(record.endTime) || record.startTime >= record.endTime) {
      throw badRequest('Lengkapi mapel, kelas, guru, hari, dan rentang waktu jadwal.');
    }
    return record;
  }
  if (resource === 'assignments') {
    const workMode = text('workMode', 24).toLocaleLowerCase('id-ID');
    const record = {
      title: text('title', 120), type: text('type', 20).toLocaleLowerCase('id-ID'), subjectId: text('subjectId', 80),
      classId: text('classId', 80), teacherId: text('teacherId', 80), dueAt: parseDate(body.dueAt),
      maxScore: Number(body.maxScore || 100), description: text('description', 1000), semester, academicYear,
      ...(workMode ? { workMode } : {}),
    };
    if (!record.title || !['tugas', 'ujian'].includes(record.type) || !record.subjectId || !record.classId || !record.dueAt || !Number.isFinite(record.maxScore) || record.maxScore <= 0 || (workMode && !['individual', 'group'].includes(workMode))) {
      throw badRequest('Lengkapi nama, jenis, mapel, kelas, batas waktu, dan nilai maksimal.');
    }
    return record;
  }
  if (resource === 'grades') {
    const record = {
      studentId: text('studentId', 80), subjectId: text('subjectId', 80), assessmentName: text('assessmentName', 120),
      score: Number(body.score), maxScore: Number(body.maxScore || 100), date: parseDate(body.date), semester, academicYear,
    };
    if (!record.studentId || !record.subjectId || !record.assessmentName || !record.date || !Number.isFinite(record.score) || !Number.isFinite(record.maxScore) || record.score < 0 || record.maxScore <= 0 || record.score > record.maxScore) {
      throw badRequest('Nilai harus berada dalam rentang 0 hingga nilai maksimal.');
    }
    return record;
  }
  if (resource === 'uniforms') {
    const record = { name: text('name', 80), day: text('day', 30), description: text('description', 240), notes: text('notes', 500) };
    if (!record.name || !record.day) throw badRequest('Nama seragam dan hari pemakaian wajib diisi.');
    return record;
  }
  if (resource === 'duties') {
    const record = { classId: text('classId', 80), dayOfWeek: text('dayOfWeek', 16), studentNames: text('studentNames', 500), notes: text('notes', 500) };
    if (!record.classId || !weekdays.includes(record.dayOfWeek) || !record.studentNames) throw badRequest('Pilih kelas, hari, dan petugas piket.');
    return record;
  }
  throw badRequest('Jenis data tidak didukung.');
}

async function resolveResourceReferences(req, resource, record) {
  const resolved = { ...record };
  if (['schedules', 'assignments'].includes(resource)) {
    const classRecord = await classReference(req, record.classId);
    const subject = await subjectReference(req, record.subjectId);
    resolved.className = classRecord.name;
    resolved.subjectName = subject.name;
    if (record.teacherId) {
      const teacher = await memberReference(req, record.teacherId, 'teacher');
      resolved.teacherName = teacher.fullName;
    } else resolved.teacherName = '';
  }
  if (resource === 'subjects' && record.teacherId) {
    resolved.teacherName = (await memberReference(req, record.teacherId, 'teacher')).fullName;
  }
  if (resource === 'grades') {
    const [student, subject] = await Promise.all([
      memberReference(req, record.studentId, 'student'), subjectReference(req, record.subjectId),
    ]);
    resolved.studentName = student.fullName;
    resolved.classId = student.classId || '';
    resolved.className = student.classId ? (await classReference(req, student.classId)).name : '';
    resolved.subjectName = subject.name;
  }
  if (resource === 'duties') {
    const classRecord = await classReference(req, record.classId);
    resolved.className = classRecord.name;
  }
  return resolved;
}

function normalizeSchoolSettings(body) {
  const patch = {};
  for (const [field, max] of Object.entries({ name: 120, city: 80, academicYear: 20 })) {
    if (Object.hasOwn(body, field)) {
      patch[field] = cleanString(body[field], max);
      if (['name', 'academicYear'].includes(field) && !patch[field]) throw badRequest('Nama sekolah dan tahun ajaran wajib diisi.');
    }
  }
  if (Object.hasOwn(body, 'semester')) {
    const semester = cleanString(body.semester, 12);
    if (!semesters.includes(semester)) throw badRequest('Pilih semester ganjil atau genap.');
    patch.semester = semester;
  }
  if (Object.hasOwn(body, 'schoolDays')) {
    patch.schoolDays = [...new Set(Array.isArray(body.schoolDays) ? body.schoolDays.filter((day) => weekdays.includes(day)) : [])];
    if (!patch.schoolDays.length) throw badRequest('Pilih minimal satu hari sekolah.');
  }
  for (const field of ['startTime', 'endTime', 'breakStart', 'breakEnd']) {
    if (Object.hasOwn(body, field)) {
      if (body[field] && !validTime(body[field])) throw badRequest('Gunakan format waktu yang valid.');
      patch[field] = cleanString(body[field], 5);
    }
  }
  if (Object.hasOwn(body, 'recessPeriods')) {
    if (!Array.isArray(body.recessPeriods) || body.recessPeriods.length > 6) throw badRequest('Maksimal enam waktu istirahat dapat disimpan.');
    const startTime = patch.startTime || body.startTime;
    const endTime = patch.endTime || body.endTime;
    if (startTime && endTime && startTime >= endTime) throw badRequest('Jam pulang harus setelah jam masuk.');
    patch.recessPeriods = body.recessPeriods.map((period) => {
      if (!period || typeof period !== 'object' || Array.isArray(period) || !validTime(period.start) || !validTime(period.end) || period.start >= period.end) {
        throw badRequest('Periksa waktu mulai dan selesai setiap istirahat.');
      }
      if ((startTime && period.start < startTime) || (endTime && period.end > endTime)) throw badRequest('Istirahat harus berada dalam jam sekolah.');
      return { start: period.start, end: period.end };
    }).sort((a, b) => a.start.localeCompare(b.start));
    if (patch.recessPeriods.some((period, index) => index > 0 && period.start < patch.recessPeriods[index - 1].end)) throw badRequest('Waktu istirahat tidak boleh saling bertumpuk.');
    patch.breakStart = patch.recessPeriods[0]?.start || '';
    patch.breakEnd = patch.recessPeriods[0]?.end || '';
  }
  if (!Object.keys(patch).length) throw badRequest('Tidak ada pengaturan yang diubah.');
  return patch;
}

app.get('/api/me', async (req, res, next) => {
  try {
    const school = await db.collection('schools').doc(req.admin.schoolId).get();
    res.json({ uid: req.admin.uid, email: req.admin.email, schoolId: req.admin.schoolId, school: school.exists ? school.data() : null });
  } catch (error) { next(error); }
});

app.get('/api/audit-logs', async (req, res, next) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 200)) : 100;
    const snapshot = await schoolRef(req, 'auditLogs').orderBy('createdAt', 'desc').limit(limit).get();
    res.json({ logs: snapshot.docs.map(asRecord) });
  } catch (error) { next(error); }
});

app.patch('/api/school', async (req, res, next) => {
  try {
    const patch = normalizeSchoolSettings(req.body || {});
    patch.updatedAt = FieldValue.serverTimestamp();
    const schoolRef = db.collection('schools').doc(req.admin.schoolId);
    await schoolRef.set(patch, { merge: true });
    await writeAudit(req, 'update', 'school', req.admin.schoolId, { fields: Object.keys(patch).filter((field) => field !== 'updatedAt') });
    const updated = await schoolRef.get();
    res.json({ school: updated.data() });
  } catch (error) { next(error); }
});

app.get('/api/dashboard', async (req, res, next) => {
  try {
    const now = new Date();
    const [studentsSnap, teachersSnap, classesSnap, attendanceSnap, paymentsSnap, eventsSnap, assignmentsSnap] = await Promise.all([
      schoolRef(req, 'members').where('role', '==', 'student').get(),
      schoolRef(req, 'members').where('role', '==', 'teacher').get(),
      schoolRef(req, 'classes').get(),
      schoolRef(req, 'attendance').orderBy('date', 'desc').get(),
      schoolRef(req, 'payments').orderBy('createdAt', 'desc').get(),
      schoolRef(req, 'events').where('startsAt', '>=', now).orderBy('startsAt', 'asc').limit(100).get(),
      schoolRef(req, 'assignments').where('dueAt', '>=', now).orderBy('dueAt', 'asc').limit(100).get(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const activeStudentIds = new Set(studentsSnap.docs.filter((doc) => doc.data().status !== 'inactive').map((doc) => doc.id));
    const attendance = attendanceSnap.docs.map(asRecord);
    const activeStudentCount = activeStudentIds.size;
    const activeTeacherCount = teachersSnap.docs.filter((doc) => doc.data().status !== 'inactive').length;
    const todayAttendance = attendance.filter((item) => item.date === today && activeStudentIds.has(item.studentId));
    const byDay = new Map();
    attendance.forEach((item) => {
      if (!activeStudentIds.has(item.studentId)) return;
      const entry = byDay.get(item.date) || { date: item.date, hadir: 0, izin: 0, sakit: 0, alpa: 0 };
      entry[item.status] = (entry[item.status] || 0) + 1;
      byDay.set(item.date, entry);
    });
    const payments = paymentsSnap.docs.map(asRecord);
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const summarizePayments = (items) => items.reduce((summary, item) => {
      const amount = Number(item.amount) || 0;
      if (item.status === 'lunas') {
        summary.paidAmount += amount;
        summary.paidCount += 1;
      } else {
        summary.pendingAmount += amount;
        summary.pendingCount += 1;
      }
      return summary;
    }, { paidAmount: 0, pendingAmount: 0, paidCount: 0, pendingCount: 0 });
    const paymentsInPeriod = (start, end) => payments.filter((item) => {
      const date = parseDate(item.createdAt);
      return date && date >= start && date < end;
    });
    const financePeriods = {
      thisMonth: summarizePayments(paymentsInPeriod(currentMonthStart, nextMonthStart)),
      lastMonth: summarizePayments(paymentsInPeriod(previousMonthStart, currentMonthStart)),
      all: summarizePayments(payments),
    };
    const upcomingEvents = eventsSnap.docs.map(asRecord)
      .filter((event) => parseDate(event.startsAt) >= now)
      .slice(0, 4);
    const ongoingAssignments = assignmentsSnap.docs.map(asRecord)
      .filter((assignment) => assignment.status !== 'inactive' && parseDate(assignment.dueAt) >= now);
    res.json({
      totals: { users: activeStudentCount + activeTeacherCount, students: activeStudentCount, teachers: activeTeacherCount, classes: classesSnap.size },
      classes: classesSnap.docs.map(asRecord),
      attendance: {
        todayPresent: todayAttendance.filter((item) => item.status === 'hadir').length,
        todayRecorded: todayAttendance.length,
        history: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-90),
      },
      payments: payments.slice(0, 8),
      finance: { ...financePeriods.all, monthAmount: financePeriods.thisMonth.paidAmount, periods: financePeriods },
      upcomingEvents,
      ongoingAssignments: ongoingAssignments.slice(0, 4),
      ongoingAssignmentCount: ongoingAssignments.length,
      notificationCount: eventsSnap.docs.filter((event) => event.type === 'Pengumuman' && parseDate(event.startsAt) >= now).length,
    });
  } catch (error) { next(error); }
});

app.get('/api/members', async (req, res, next) => {
  try {
    const role = cleanString(req.query.role, 30);
    let query = schoolRef(req, 'members').orderBy('fullName');
    if (['student', 'teacher', 'admin'].includes(role)) query = schoolRef(req, 'members').where('role', '==', role).orderBy('fullName');
    const snap = await query.get();
    const q = cleanString(req.query.q, 80).toLocaleLowerCase('id-ID');
    res.json({ members: snap.docs.map(asRecord).filter((member) => !q || `${member.fullName} ${member.email || ''} ${member.nis || ''}`.toLocaleLowerCase('id-ID').includes(q)) });
  } catch (error) { next(error); }
});

app.post('/api/members', async (req, res, next) => {
  const fullName = cleanString(req.body.fullName, 100);
  const role = cleanString(req.body.role, 30);
  const email = cleanString(req.body.email, 140);
  if (!fullName || !['student', 'teacher'].includes(role) || !email) return res.status(400).json({ error: 'Nama, peran, dan email wajib diisi untuk membuat akun siswa/guru.' });
  try {
    const classId = cleanString(req.body.classId, 80);
    if (role === 'student' && classId) await classReference(req, classId);
    const account = await createMemberAuthAccount(req, email, fullName, role);
    const member = {
      fullName, role, email, authUid: account.authUid, nis: cleanString(req.body.nis, 40),
      phone: cleanString(req.body.phone, 30), subject: role === 'teacher' ? cleanString(req.body.subject, 100) : '',
      classId: role === 'student' ? classId : '', status: 'active', createdAt: FieldValue.serverTimestamp(),
    };
    const ref = schoolRef(req, 'members').doc();
    try {
      await ref.set(member);
      await writeAudit(req, 'create', 'member', ref.id, { fullName, role, authUid: account.authUid });
    } catch (error) {
      await ref.delete().catch(() => {});
      await supabaseAuth.deleteUser(account.authUid).catch(() => {});
      throw error;
    }
    res.status(201).json({ member: { id: ref.id, ...member }, setupLink: account.setupLink });
  } catch (error) { next(error); }
});

app.patch('/api/members/:id', async (req, res, next) => {
  try {
    const ref = schoolRef(req, 'members').doc(cleanString(req.params.id, 100));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Warga sekolah tidak ditemukan.' });
    const fullName = cleanString(req.body.fullName, 100);
    const role = cleanString(req.body.role, 30);
    const status = cleanString(req.body.status, 20) || existing.data().status || 'active';
    const email = cleanString(req.body.email, 140) || cleanString(existing.data().email, 140);
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!fullName || !['student', 'teacher'].includes(role) || !['active', 'inactive'].includes(status) || (email && !validEmail) || (existing.data().authUid && !validEmail)) {
      return res.status(400).json({ error: 'Nama, peran, atau status pengguna tidak valid.' });
    }
    const classId = cleanString(req.body.classId, 80);
    if (role === 'student' && classId) await classReference(req, classId);
    if (existing.data().authUid) {
      try {
        await supabaseAuth.updateUser(existing.data().authUid, { email, displayName: fullName, disabled: status === 'inactive' });
      } catch (error) {
        if (['auth/email-already-exists', 'auth/invalid-email'].includes(error.code)) throw badRequest('Email tidak valid atau sudah digunakan oleh pengguna lain.');
        throw error;
      }
      await supabaseAuth.setAppMetadata(existing.data().authUid, { role, schoolId: req.admin.schoolId });
    }
    const patch = {
      fullName, role, status, email, nis: cleanString(req.body.nis, 40),
      phone: cleanString(req.body.phone, 30), subject: role === 'teacher' ? cleanString(req.body.subject, 100) : '',
      classId: role === 'student' ? classId : '', updatedAt: FieldValue.serverTimestamp(),
    };
    await ref.set(patch, { merge: true });
    await writeAudit(req, 'update', 'member', ref.id, { fullName, role, status });
    res.json({ member: { id: ref.id, ...existing.data(), ...patch } });
  } catch (error) { next(error); }
});

app.post('/api/members/:id/account', async (req, res, next) => {
  try {
    const ref = schoolRef(req, 'members').doc(cleanString(req.params.id, 100));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Profil warga sekolah tidak ditemukan.' });
    const member = existing.data();
    if (member.authUid) return res.status(409).json({ error: 'Akun masuk sudah terhubung.' });
    if (member.status === 'inactive') return res.status(400).json({ error: 'Aktifkan profil sebelum membuat akses masuk.' });
    const account = await createMemberAuthAccount(req, cleanString(member.email, 140), member.fullName, member.role);
    try {
      await ref.set({ authUid: account.authUid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      await writeAudit(req, 'create-access', 'member', ref.id, { authUid: account.authUid });
    } catch (error) {
      await supabaseAuth.deleteUser(account.authUid).catch(() => {});
      throw error;
    }
    res.status(201).json({ authUid: account.authUid, setupLink: account.setupLink });
  } catch (error) { next(error); }
});

app.get('/api/classes', async (req, res, next) => {
  try {
    const statsFor = cleanString(req.query.statsFor, 100);
    if (statsFor) {
      const classSnapshot = await schoolRef(req, 'classes').doc(statsFor).get();
      if (!classSnapshot.exists) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

      const [membersSnap, attendanceSnap, gradesSnap, paymentsSnap] = await Promise.all([
        schoolRef(req, 'members').where('classId', '==', statsFor).get(),
        schoolRef(req, 'attendance').where('classId', '==', statsFor).get(),
        schoolRef(req, 'grades').where('classId', '==', statsFor).get(),
        schoolRef(req, 'payments').where('classId', '==', statsFor).get(),
      ]);

      const students = membersSnap.docs.map(asRecord).filter((member) => member.role === 'student' && member.status !== 'inactive');
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const periodStart = new Date(today);
      periodStart.setUTCDate(periodStart.getUTCDate() - 29);
      const periodStartDate = periodStart.toISOString().slice(0, 10);
      const periodEndDate = today.toISOString().slice(0, 10);
      const recentAttendance = attendanceSnap.docs.map(asRecord).filter((entry) => (
        typeof entry.date === 'string' && entry.date >= periodStartDate && entry.date <= periodEndDate
      ));
      const presentCount = recentAttendance.filter((entry) => entry.status === 'hadir').length;

      const grades = gradesSnap.docs.map(asRecord).map((grade) => ({
        score: Number(grade.score),
        maxScore: Number(grade.maxScore || 100),
      })).filter((grade) => Number.isFinite(grade.score) && grade.score >= 0 && Number.isFinite(grade.maxScore) && grade.maxScore > 0);
      const averagePercent = grades.length
        ? Math.round(grades.reduce((total, grade) => total + (grade.score / grade.maxScore * 100), 0) / grades.length)
        : null;

      const payments = paymentsSnap.docs.map(asRecord);
      const paidPayments = payments.filter((payment) => payment.status === 'lunas');
      const paidAmount = paidPayments.reduce((total, payment) => total + (Number.isFinite(Number(payment.amount)) ? Number(payment.amount) : 0), 0);

      return res.json({
        class: asRecord(classSnapshot),
        stats: {
          studentCount: students.length,
          attendance: {
            periodDays: 30,
            recordCount: recentAttendance.length,
            presentCount,
            rate: recentAttendance.length ? Math.round((presentCount / recentAttendance.length) * 100) : null,
          },
          grades: { count: grades.length, averagePercent },
          payments: { transactionCount: payments.length, paidCount: paidPayments.length, paidAmount },
        },
      });
    }

    const [classesSnap, studentsSnap] = await Promise.all([
      schoolRef(req, 'classes').orderBy('name').get(),
      schoolRef(req, 'members').where('role', '==', 'student').get(),
    ]);
    const studentCounts = new Map();
    for (const studentDoc of studentsSnap.docs) {
      if (studentDoc.data().status === 'inactive') continue;
      const classId = studentDoc.data().classId;
      if (classId) studentCounts.set(classId, (studentCounts.get(classId) || 0) + 1);
    }
    const classes = classesSnap.docs.map((doc) => ({
      ...asRecord(doc),
      studentCount: studentCounts.get(doc.id) || 0,
    }));
    res.json({ classes });
  } catch (error) { next(error); }
});

app.post('/api/classes', async (req, res, next) => {
  const name = cleanString(req.body.name, 60);
  if (!name) return res.status(400).json({ error: 'Nama kelas wajib diisi.' });
  try {
    const homeroomTeacherId = cleanString(req.body.homeroomTeacherId, 80);
    const teacher = homeroomTeacherId ? await memberReference(req, homeroomTeacherId, 'teacher') : null;
    const record = {
      name, grade: cleanString(req.body.grade, 30), academicYear: cleanString(req.body.academicYear, 20) || '2026/2027',
      homeroomTeacherId, homeroomTeacher: teacher?.fullName || '', status: 'active', createdAt: FieldValue.serverTimestamp(),
    };
    const ref = await schoolRef(req, 'classes').add(record);
    await writeAudit(req, 'create', 'class', ref.id, { name });
    res.status(201).json({ class: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.patch('/api/classes/:id', async (req, res, next) => {
  try {
    const ref = schoolRef(req, 'classes').doc(cleanString(req.params.id, 100));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    const name = cleanString(req.body.name, 60);
    if (!name) return res.status(400).json({ error: 'Nama kelas wajib diisi.' });
    const homeroomTeacherId = cleanString(req.body.homeroomTeacherId, 80);
    const teacher = homeroomTeacherId ? await memberReference(req, homeroomTeacherId, 'teacher') : null;
    const patch = {
      name, grade: cleanString(req.body.grade, 30), academicYear: cleanString(req.body.academicYear, 20) || '2026/2027',
      homeroomTeacherId, homeroomTeacher: teacher?.fullName || '', updatedAt: FieldValue.serverTimestamp(),
    };
    await ref.set(patch, { merge: true });
    await writeAudit(req, 'update', 'class', ref.id, { name });
    res.json({ class: { id: ref.id, ...existing.data(), ...patch } });
  } catch (error) { next(error); }
});

app.get('/api/support-feedback', async (req, res, next) => {
  try {
    const { data: feedback, error } = await supabase.from('classify_user_feedback')
      .select('id, profile_id, category, message, status, created_at')
      .eq('school_id', req.admin.schoolId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;

    const profileIds = [...new Set((feedback || []).map((item) => item.profile_id))];
    const { data: profiles, error: profileError } = profileIds.length
      ? await supabase.from('pengguna').select('id, nama, email').eq('school_id', req.admin.schoolId).in('id', profileIds)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const profilesById = new Map((profiles || []).map((profile) => [profile.id, profile]));
    res.json({
      items: (feedback || []).map((item) => ({
        id: item.id,
        profileId: item.profile_id,
        fullName: profilesById.get(item.profile_id)?.nama || item.profile_id,
        email: profilesById.get(item.profile_id)?.email || '',
        category: item.category,
        message: item.message,
        status: item.status,
        createdAt: item.created_at,
      })),
    });
  } catch (error) { next(error); }
});

app.patch('/api/support-feedback/:id', async (req, res, next) => {
  try {
    const id = cleanString(req.params.id, 64);
    const status = cleanString(req.body?.status, 20);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(400).json({ error: 'Masukan yang dipilih tidak valid.' });
    }
    if (!['new', 'in_review', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Status tindak lanjut tidak valid.' });
    }

    const { data, error } = await supabase.from('classify_user_feedback')
      .update({ status })
      .eq('school_id', req.admin.schoolId)
      .eq('id', id)
      .select('id, status')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Masukan tidak ditemukan di sekolah ini.' });
    await writeAudit(req, 'update', 'support_feedback', id, { status });
    res.json({ item: data });
  } catch (error) { next(error); }
});

app.get('/api/resources/:resource', async (req, res, next) => {
  try {
    if (req.params.resource === 'presence') {
      const schoolId = req.admin.schoolId;
      const { data: members, error: membersError } = await supabase.from('pengguna')
        .select('auth_uid, role')
        .eq('school_id', schoolId)
        .eq('status', 'active');
      if (membersError) throw membersError;

      const activeMembers = members || [];
      const userIds = [...new Set(activeMembers.map((member) => member.auth_uid).filter(Boolean))];
      const studentIds = new Set(activeMembers.filter((member) => member.role === 'student' && member.auth_uid).map((member) => member.auth_uid));
      const studentCount = activeMembers.filter((member) => member.role === 'student').length;
      if (!userIds.length) return res.json({ userIds: [], onlineCount: 0, studentOnlineCount: 0, studentLinkedCount: 0, studentCount });

      const onlineSince = new Date(Date.now() - 90 * 1000).toISOString();
      const { data: sessions, error: presenceError } = await supabase.from('classify_user_presence')
        .select('user_id')
        .in('user_id', userIds)
        .gte('last_seen_at', onlineSince);
      if (presenceError) throw presenceError;

      const onlineUserIds = [...new Set((sessions || []).map((session) => session.user_id))];
      const studentOnlineCount = onlineUserIds.filter((userId) => studentIds.has(userId)).length;
      return res.json({
        userIds: onlineUserIds,
        onlineCount: onlineUserIds.length,
        studentOnlineCount,
        studentLinkedCount: studentIds.size,
        studentCount,
      });
    }

    if (req.params.resource === 'uniform-violations') {
      const schoolId = req.admin.schoolId;
      const reports = [];
      const pageSize = 500;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase.from('classify_uniform_notes')
          .select('id, student_id, class_id, teacher_id, category, note, recorded_on')
          .eq('school_id', schoolId)
          .order('recorded_on', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        reports.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }

      if (!reports.length) return res.json({ items: [] });

      const memberIds = [...new Set(reports.flatMap((report) => [report.student_id, report.teacher_id]))];
      const classIds = [...new Set(reports.map((report) => report.class_id))];
      const [membersResult, classesResult] = await Promise.all([
        supabase.from('pengguna').select('id, nama').eq('school_id', schoolId).in('id', memberIds),
        supabase.from('kelas').select('id, nama_kelas').eq('school_id', schoolId).in('id', classIds),
      ]);
      if (membersResult.error) throw membersResult.error;
      if (classesResult.error) throw classesResult.error;
      const memberNames = new Map((membersResult.data || []).map((member) => [member.id, member.nama]));
      const classNames = new Map((classesResult.data || []).map((item) => [item.id, item.nama_kelas]));
      return res.json({ items: reports.map((report) => ({
        id: report.id,
        studentName: memberNames.get(report.student_id) || 'Siswa tidak ditemukan',
        className: classNames.get(report.class_id) || 'Kelas tidak ditemukan',
        teacherName: memberNames.get(report.teacher_id) || 'Guru tidak ditemukan',
        category: report.category,
        note: report.note || '',
        recordedOn: report.recorded_on,
      })) });
    }

    const collection = resourceCollections[req.params.resource];
    if (!collection) return res.status(404).json({ error: 'Jenis data tidak ditemukan.' });
    const snapshot = await schoolRef(req, collection).get();
    let items = snapshot.docs.map(asRecord);
    if (req.params.resource === 'subjects') {
      const { data: teachers, error: teachersError } = await supabase.from('pengguna')
        .select('id, nama')
        .eq('school_id', req.admin.schoolId)
        .eq('role', 'teacher');
      if (teachersError) throw teachersError;
      const teacherNames = new Map((teachers || []).map((teacher) => [teacher.id, teacher.nama]));
      items = items.map((item) => ({
        ...item,
        teacherName: item.teacherId ? teacherNames.get(item.teacherId) || item.teacherName || '' : '',
      }));
    }
    res.json({ items });
  } catch (error) { next(error); }
});

app.post('/api/resources/:resource', async (req, res, next) => {
  try {
    const { resource } = req.params;
    const collection = resourceCollections[resource];
    if (!collection) return res.status(404).json({ error: 'Jenis data tidak ditemukan.' });
    const record = await resolveResourceReferences(req, resource, normalizeResource(resource, req.body || {}));
    const stored = { ...record, status: 'active', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
    const ref = await schoolRef(req, collection).add(stored);
    await writeAudit(req, 'create', resource, ref.id, { title: stored.name || stored.title || stored.assessmentName || stored.className || '' });
    res.status(201).json({ item: { id: ref.id, ...stored } });
  } catch (error) { next(error); }
});

app.patch('/api/resources/:resource/:id', async (req, res, next) => {
  try {
    const { resource } = req.params;
    const collection = resourceCollections[resource];
    if (!collection) return res.status(404).json({ error: 'Jenis data tidak ditemukan.' });
    const ref = schoolRef(req, collection).doc(cleanString(req.params.id, 100));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Data tidak ditemukan.' });
    const record = await resolveResourceReferences(req, resource, normalizeResource(resource, req.body || {}));
    const stored = { ...record, updatedAt: FieldValue.serverTimestamp() };
    await ref.set(stored, { merge: true });
    await writeAudit(req, 'update', resource, ref.id, { title: stored.name || stored.title || stored.assessmentName || stored.className || '' });
    res.json({ item: { id: ref.id, ...existing.data(), ...stored } });
  } catch (error) { next(error); }
});

app.get('/api/attendance', async (req, res, next) => {
  try {
    const date = cleanString(req.query.date, 10);
    const [snap, studentsSnap, teachersSnap, teacherAttendanceResult] = await Promise.all([
      schoolRef(req, 'attendance').orderBy('date', 'desc').get(),
      schoolRef(req, 'members').where('role', '==', 'student').get(),
      schoolRef(req, 'members').where('role', '==', 'teacher').get(),
      supabase.from('classify_teacher_attendance').select('*')
        .eq('school_id', req.admin.schoolId)
        .order('attendance_date', { ascending: false }),
    ]);
    if (teacherAttendanceResult.error) throw teacherAttendanceResult.error;
    const studentNames = new Map(studentsSnap.docs.map((member) => [member.id, member.data().fullName]));
    const teacherNames = new Map(teachersSnap.docs.map((member) => [member.id, member.data().fullName]));
    const teacherRecords = (teacherAttendanceResult.data || [])
      .filter((item) => !date || item.attendance_date === date)
      .map((item) => teacherAttendanceToRecord(item, teacherNames.get(item.teacher_id) || ''));
    const tableTeacherDays = new Set(teacherRecords.map((item) => `${item.teacherId}:${item.date}`));
    const legacyAttendance = snap.docs.map(asRecord)
      .filter((item) => !date || item.date === date)
      .map((item) => {
        const memberType = item.memberType === 'teacher' || item.teacherId ? 'teacher' : 'student';
        return memberType === 'teacher'
          ? { ...item, memberType, teacherName: item.teacherName || teacherNames.get(item.teacherId) || '' }
          : { ...item, memberType, studentName: item.studentName || studentNames.get(item.studentId) || '' };
      })
      .filter((item) => item.memberType !== 'teacher' || !tableTeacherDays.has(`${item.teacherId}:${item.date}`));
    const attendance = [...teacherRecords, ...legacyAttendance]
      .sort((left, right) => String(right.date || '').localeCompare(String(left.date || '')));
    res.json({ attendance });
  } catch (error) { next(error); }
});

const teacherAttendanceStatusToDb = {
  hadir: 'present',
  izin: 'permission',
  sakit: 'sick',
  alpa: 'absent',
};
const teacherAttendanceStatusFromDb = {
  present: 'hadir',
  late: 'terlambat',
  permission: 'izin',
  sick: 'sakit',
  absent: 'alpa',
};

function teacherAttendanceToRecord(record, teacherName = '') {
  return {
    id: record.id,
    memberType: 'teacher',
    teacherId: record.teacher_id,
    teacherName,
    date: record.attendance_date,
    status: teacherAttendanceStatusFromDb[record.status] || record.status,
    note: record.notes || '',
    subject: record.subject,
    session: record.session,
    updatedAt: record.updated_at,
    updatedBy: record.updated_by || '',
  };
}

async function getAdminMemberId(req) {
  const { data, error } = await supabase.from('pengguna')
    .select('id')
    .eq('school_id', req.admin.schoolId)
    .eq('auth_uid', req.admin.uid)
    .maybeSingle();
  if (error) throw error;
  return data?.id || null;
}

function isMissingTeacherAttendanceColumn(error) {
  const errorText = `${error?.message || ''} ${error?.details || ''}`.toLowerCase();
  return ['42703', 'PGRST204'].includes(String(error?.code || '').toUpperCase()) && errorText.includes('guru_id');
}

function respondToAttendanceSchemaError(error, res, next) {
  if (isMissingTeacherAttendanceColumn(error)) {
    return res.status(503).json({ error: 'Database belum memiliki kolom guru_id. Jalankan migrasi 20261209152248_teacher_attendance.sql di Supabase, lalu coba lagi.' });
  }
  return next(error);
}

app.post('/api/attendance', async (req, res, next) => {
  const memberType = cleanString(req.body.memberType, 20) || 'student';
  if (!['student', 'teacher'].includes(memberType)) return res.status(400).json({ error: 'Pilih siswa atau guru untuk mencatat kehadiran.' });
  const memberId = cleanString(req.body.memberId || req.body.studentId || req.body.teacherId, 80);
  const date = cleanString(req.body.date, 10);
  const status = cleanString(req.body.status, 20);
  if (!memberId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['hadir', 'izin', 'sakit', 'alpa'].includes(status)) {
    return res.status(400).json({ error: 'Data kehadiran belum lengkap atau tidak valid.' });
  }
  try {
    const memberSnap = await schoolRef(req, 'members').doc(memberId).get();
    if (!memberSnap.exists || memberSnap.data().role !== memberType) return res.status(404).json({ error: `${memberType === 'teacher' ? 'Guru' : 'Siswa'} tidak ditemukan.` });
    const member = memberSnap.data();
    if (memberType === 'teacher') {
      const subject = cleanString(req.body.subject, 120) || cleanString(member.subject, 120) || 'Umum';
      const session = cleanString(req.body.session, 120) || 'Harian';
      const updatedBy = await getAdminMemberId(req);
      const { data, error } = await supabase.from('classify_teacher_attendance').upsert({
        school_id: req.admin.schoolId,
        teacher_id: memberId,
        attendance_date: date,
        subject,
        session,
        status: teacherAttendanceStatusToDb[status],
        notes: cleanString(req.body.note || req.body.notes, 1000),
        updated_by: updatedBy,
      }, { onConflict: 'school_id,teacher_id,attendance_date,subject,session' }).select('*').single();
      if (error) throw error;
      const attendance = teacherAttendanceToRecord(data, member.fullName || '');
      await writeAudit(req, 'upsert', 'teacher_attendance', data.id, { memberId, status, date, subject, session });
      return res.json({ attendance });
    }

    const record = {
      studentId: memberId,
      studentName: member.fullName,
      classId: member.classId || '',
      date,
      status,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: req.admin.uid,
    };
    const id = `${date}_${memberId}`;
    await schoolRef(req, 'attendance').doc(id).set(record, { merge: true });
    await writeAudit(req, 'upsert', 'attendance', id, { memberId, memberType, status, date });
    res.json({ attendance: { id, memberType: 'student', ...record } });
  } catch (error) { respondToAttendanceSchemaError(error, res, next); }
});

app.patch('/api/attendance/:id', async (req, res, next) => {
  const status = cleanString(req.body.status, 20);
  if (!['hadir', 'izin', 'sakit', 'alpa'].includes(status)) return res.status(400).json({ error: 'Pilih status kehadiran yang valid.' });
  try {
    const id = cleanString(req.params.id, 120);
    const { data: teacherRecord, error: teacherLookupError } = await supabase.from('classify_teacher_attendance')
      .select('*')
      .eq('school_id', req.admin.schoolId)
      .eq('id', id)
      .maybeSingle();
    if (teacherLookupError) throw teacherLookupError;
    if (teacherRecord) {
      const updatedBy = await getAdminMemberId(req);
      const { data, error } = await supabase.from('classify_teacher_attendance')
        .update({ status: teacherAttendanceStatusToDb[status], updated_by: updatedBy })
        .eq('school_id', req.admin.schoolId)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      const memberSnap = await schoolRef(req, 'members').doc(data.teacher_id).get();
      const attendance = teacherAttendanceToRecord(data, memberSnap.exists ? memberSnap.data().fullName || '' : '');
      await writeAudit(req, 'update', 'teacher_attendance', id, { status });
      return res.json({ attendance });
    }

    const ref = schoolRef(req, 'attendance').doc(id);
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Catatan kehadiran tidak ditemukan.' });
    const patch = { status, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.admin.uid };
    await ref.set(patch, { merge: true });
    await writeAudit(req, 'update', 'attendance', ref.id, { status });
    res.json({ attendance: { id: ref.id, ...existing.data(), ...patch } });
  } catch (error) { respondToAttendanceSchemaError(error, res, next); }
});

app.get('/api/payments', async (req, res, next) => {
  try {
    const snap = await schoolRef(req, 'payments').orderBy('createdAt', 'desc').get();
    res.json({ payments: snap.docs.map(asRecord) });
  } catch (error) { next(error); }
});

app.post('/api/payments', async (req, res, next) => {
  const studentId = cleanString(req.body.studentId, 80);
  const amount = Number(req.body.amount);
  if (!studentId || !Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Pilih siswa dan masukkan jumlah pembayaran yang valid.' });
  try {
    const memberSnap = await schoolRef(req, 'members').doc(studentId).get();
    if (!memberSnap.exists || memberSnap.data().role !== 'student') return res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    const status = ['lunas', 'menunggu'].includes(cleanString(req.body.status, 20)) ? cleanString(req.body.status, 20) : 'lunas';
    const record = { studentId, studentName: memberSnap.data().fullName, classId: memberSnap.data().classId || '', amount: Math.round(amount), note: cleanString(req.body.note, 120), status, createdAt: FieldValue.serverTimestamp(), recordedBy: req.admin.uid };
    const ref = await schoolRef(req, 'payments').add(record);
    await writeAudit(req, 'create', 'payment', ref.id, { studentId, amount: record.amount });
    res.status(201).json({ payment: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.patch('/api/payments/:id', async (req, res, next) => {
  const amount = Number(req.body.amount);
  const status = cleanString(req.body.status, 20);
  if (!Number.isFinite(amount) || amount <= 0 || !['lunas', 'menunggu'].includes(status)) {
    return res.status(400).json({ error: 'Jumlah dan status pembayaran tidak valid.' });
  }
  try {
    const ref = schoolRef(req, 'payments').doc(cleanString(req.params.id, 120));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Transaksi pembayaran tidak ditemukan.' });
    const patch = { amount: Math.round(amount), note: cleanString(req.body.note, 120), status, updatedAt: FieldValue.serverTimestamp() };
    await ref.set(patch, { merge: true });
    await writeAudit(req, 'update', 'payment', ref.id, { amount: patch.amount, status });
    res.json({ payment: { id: ref.id, ...existing.data(), ...patch } });
  } catch (error) { next(error); }
});

app.get('/api/events', async (req, res, next) => {
  try {
    const snap = await schoolRef(req, 'events').orderBy('startsAt', 'asc').get();
    res.json({ events: snap.docs.map(asRecord) });
  } catch (error) { next(error); }
});

const calendarNoteColors = new Set(['yellow', 'mint', 'blue', 'pink']);
const calendarNoteFields = 'id,note_date,content,color,created_by,created_at,updated_at';
const asCalendarNote = (row) => ({
  id: row.id,
  date: row.note_date,
  content: row.content,
  color: row.color,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
const validCalendarDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

app.get('/api/calendar-notes', async (req, res, next) => {
  const from = req.query.from;
  const to = req.query.to;
  if (!validCalendarDate(from) || !validCalendarDate(to) || from > to) {
    return res.status(400).json({ error: 'Rentang tanggal catatan kalender tidak valid.' });
  }
  const rangeDays = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86400000;
  if (rangeDays > 90) return res.status(400).json({ error: 'Rentang catatan kalender maksimal 90 hari.' });
  try {
    const { data, error } = await supabase.from('calendar_notes')
      .select(calendarNoteFields)
      .eq('school_id', req.admin.schoolId)
      .gte('note_date', from)
      .lte('note_date', to)
      .order('note_date', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    res.json({ notes: (data || []).map(asCalendarNote) });
  } catch (error) { next(error); }
});

app.post('/api/calendar-notes', async (req, res, next) => {
  const date = req.body.date;
  const content = cleanString(req.body.content, 500);
  const color = cleanString(req.body.color, 20);
  if (!validCalendarDate(date) || !content || !calendarNoteColors.has(color)) {
    return res.status(400).json({ error: 'Tanggal, isi, atau warna catatan tidak valid.' });
  }
  try {
    const { data, error } = await supabase.from('calendar_notes').insert({
      school_id: req.admin.schoolId,
      note_date: date,
      content,
      color,
      created_by: req.admin.uid,
    }).select(calendarNoteFields).single();
    if (error) throw error;
    await writeAudit(req, 'create', 'calendar-note', data.id, { date });
    res.status(201).json({ note: asCalendarNote(data) });
  } catch (error) { next(error); }
});

app.patch('/api/calendar-notes/:id', async (req, res, next) => {
  const id = cleanString(req.params.id, 120);
  const date = req.body.date;
  const content = cleanString(req.body.content, 500);
  const color = cleanString(req.body.color, 20);
  if (!id || !validCalendarDate(date) || !content || !calendarNoteColors.has(color)) {
    return res.status(400).json({ error: 'Tanggal, isi, atau warna catatan tidak valid.' });
  }
  try {
    const { data, error } = await supabase.from('calendar_notes').update({
      note_date: date,
      content,
      color,
      updated_at: new Date().toISOString(),
    }).eq('school_id', req.admin.schoolId).eq('id', id).select(calendarNoteFields).maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Catatan kalender tidak ditemukan.' });
    await writeAudit(req, 'update', 'calendar-note', id, { date });
    res.json({ note: asCalendarNote(data) });
  } catch (error) { next(error); }
});

app.delete('/api/calendar-notes/:id', async (req, res, next) => {
  const id = cleanString(req.params.id, 120);
  if (!id) return res.status(400).json({ error: 'Catatan kalender tidak valid.' });
  try {
    const { data, error } = await supabase.from('calendar_notes').delete()
      .eq('school_id', req.admin.schoolId)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Catatan kalender tidak ditemukan.' });
    await writeAudit(req, 'delete', 'calendar-note', id);
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get('/api/holidays', async (req, res) => {
  const year = Number(req.query.year || new Date().getFullYear());
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    return res.status(400).json({ error: 'Tahun kalender tidak valid.' });
  }

  const cached = holidayCache.get(year);
  if (cached && Date.now() - cached.cachedAt < 12 * 60 * 60 * 1000) {
    res.set('Cache-Control', 'private, max-age=3600');
    return res.json(cached.data);
  }

  let data;
  try {
    const response = await fetch(`https://liburin.vercel.app/api?year=${year}`, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error(`Holiday provider returned ${response.status}.`);
    const records = await response.json();
    if (!Array.isArray(records)) throw new Error('Holiday provider returned an invalid response.');
    const holidays = records
      .filter((item) => item && /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') && item.date.startsWith(`${year}-`) && typeof item.name === 'string')
      .map((item, index) => ({
        id: `holiday-${year}-${index}`,
        date: item.date,
        name: cleanString(item.name, 160),
        type: cleanString(item.type, 40) || 'Libur Nasional',
      }));
    if (!holidays.length) throw new Error('Holiday provider returned no records.');
    data = { year, source: 'Kalenderku.id via Liburin', holidays };
  } catch {
    try {
      const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/ID`, { signal: AbortSignal.timeout(7000) });
      if (!response.ok) throw new Error(`Fallback holiday provider returned ${response.status}.`);
      const records = await response.json();
      if (!Array.isArray(records)) throw new Error('Fallback holiday provider returned an invalid response.');
      const holidays = records
        .filter((item) => item && /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') && item.date.startsWith(`${year}-`) && typeof (item.localName || item.name) === 'string')
        .map((item, index) => ({
          id: `holiday-${year}-${index}`,
          date: item.date,
          name: cleanString(item.localName || item.name, 160),
          type: 'Libur Nasional',
        }));
      data = { year, source: 'Nager.Date', holidays };
    } catch {
      return res.status(502).json({ error: 'Data hari libur sementara tidak tersedia.' });
    }
  }

  holidayCache.set(year, { cachedAt: Date.now(), data });
  res.set('Cache-Control', 'private, max-age=3600');
  return res.json(data);
});

app.post('/api/events', async (req, res, next) => {
  const title = cleanString(req.body.title, 120);
  try {
    const startsAt = parseDate(req.body.startsAt);
    const type = cleanString(req.body.type, 40) || 'Kegiatan sekolah';
    const classId = cleanString(req.body.classId, 80);
    if (!title || !startsAt) throw badRequest('Judul dan tanggal agenda wajib diisi.');
    if (!eventTypes.includes(type)) throw badRequest('Pilih jenis agenda yang tersedia.');
    const classRecord = classId ? await classReference(req, classId) : null;
    const record = {
      title, type, location: cleanString(req.body.location, 120), description: cleanString(req.body.description, 1000),
      classId, className: classRecord?.name || '', startsAt, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    };
    const ref = await schoolRef(req, 'events').add(record);
    await writeAudit(req, 'create', 'event', ref.id, { title });
    res.status(201).json({ event: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.patch('/api/events/:id', async (req, res, next) => {
  try {
    const ref = schoolRef(req, 'events').doc(cleanString(req.params.id, 100));
    const existing = await ref.get();
    if (!existing.exists) return res.status(404).json({ error: 'Agenda tidak ditemukan.' });
    const title = cleanString(req.body.title, 120);
    const startsAt = parseDate(req.body.startsAt);
    const type = cleanString(req.body.type, 40);
    const classId = cleanString(req.body.classId, 80);
    if (!title || !startsAt || !eventTypes.includes(type)) throw badRequest('Lengkapi judul, jenis, dan tanggal agenda.');
    const classRecord = classId ? await classReference(req, classId) : null;
    const patch = {
      title, startsAt, type, classId, className: classRecord?.name || '', location: cleanString(req.body.location, 120),
      description: cleanString(req.body.description, 1000), updatedAt: FieldValue.serverTimestamp(),
    };
    await ref.set(patch, { merge: true });
    await writeAudit(req, 'update', 'event', ref.id, { title });
    res.json({ event: { id: ref.id, ...existing.data(), ...patch } });
  } catch (error) { next(error); }
});

function serializeBackupValue(value) {
  if (value instanceof Date) return { __type: 'timestamp', value: value.toISOString() };
  if (value && typeof value.toDate === 'function') return { __type: 'timestamp', value: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(serializeBackupValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeBackupValue(item)]));
  return value;
}

function restoreBackupValue(value) {
  if (Array.isArray(value)) return value.map(restoreBackupValue);
  if (value && typeof value === 'object') {
    if (value.__type === 'timestamp') {
      const date = parseDate(value.value);
      if (!date) throw badRequest('File backup berisi tanggal yang tidak valid.');
      return date;
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restoreBackupValue(item)]));
  }
  return value;
}

const backupCollections = [...new Set(['members', 'classes', 'attendance', 'payments', 'events', 'auditLogs', ...Object.values(resourceCollections)])];
const backupSupabaseTables = {
  classify_assignment_submissions: {
    columns: ['id', 'school_id', 'assignment_id', 'student_id', 'student_user_id', 'answer_text', 'group_name', 'group_members', 'status', 'score', 'feedback', 'submitted_at', 'graded_at', 'graded_by', 'created_at', 'updated_at'],
    onConflict: 'school_id,assignment_id,student_id',
  },
  classify_announcements: {
    columns: ['id', 'school_id', 'class_id', 'author_id', 'author_user_id', 'title', 'message', 'created_at'],
    onConflict: 'id',
  },
  classify_user_feedback: {
    columns: ['id', 'school_id', 'user_id', 'profile_id', 'category', 'message', 'status', 'created_at'],
    onConflict: 'id',
  },
  classify_notifications: {
    columns: ['id', 'school_id', 'recipient_user_id', 'assignment_id', 'title', 'message', 'created_at', 'read_at', 'notification_type', 'announcement_id'],
    onConflict: 'id',
  },
  classify_learning_materials: {
    columns: ['id', 'school_id', 'class_id', 'subject_id', 'teacher_id', 'author_user_id', 'title', 'summary', 'kind', 'original_file_name', 'content_type', 'size_bytes', 'storage_path', 'published', 'created_at', 'updated_at'],
    onConflict: 'id',
  },
  classify_assignment_attachments: {
    columns: ['id', 'school_id', 'assignment_id', 'teacher_id', 'author_user_id', 'original_file_name', 'content_type', 'size_bytes', 'storage_path', 'created_at'],
    onConflict: 'school_id,assignment_id',
  },
  classify_teacher_attendance: {
    columns: ['id', 'school_id', 'teacher_id', 'attendance_date', 'subject', 'session', 'status', 'notes', 'updated_by', 'updated_at'],
    onConflict: 'school_id,teacher_id,attendance_date,subject,session',
  },
  classify_uniform_notes: {
    columns: ['id', 'school_id', 'student_id', 'class_id', 'teacher_id', 'category', 'note', 'recorded_on', 'created_at'],
    onConflict: 'school_id,id',
  },
};

function getSupabaseProjectRef() {
  const endpoint = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  try {
    return new URL(endpoint).host.toLowerCase();
  } catch {
    throw new Error('The Supabase URL is not configured for backup operations.');
  }
}

async function readSupabaseBackupTable(table, columns, schoolId) {
  const pageSize = 500;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table)
      .select(columns.join(','))
      .eq('school_id', schoolId)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (rows.length > 2500) throw badRequest('File backup melebihi batas 2.500 catatan.');
    if (!data || data.length < pageSize) return rows;
  }
}

app.get('/api/backup', async (req, res, next) => {
  try {
    const [schoolSnapshot, ...snapshots] = await Promise.all([
      db.collection('schools').doc(req.admin.schoolId).get(),
      ...backupCollections.map((collection) => schoolRef(req, collection).get()),
    ]);
    const collections = Object.fromEntries(backupCollections.map((collection, index) => [
      collection, snapshots[index].docs.map((doc) => ({ id: doc.id, data: serializeBackupValue(doc.data()) })),
    ]));
    const supabaseEntries = await Promise.all(Object.entries(backupSupabaseTables).map(async ([table, config]) => [
      table,
      await readSupabaseBackupTable(table, config.columns, req.admin.schoolId),
    ]));
    const supabaseRecords = Object.fromEntries(supabaseEntries);
    const totalRecords = Object.values(collections).reduce((total, entries) => total + entries.length, 0)
      + Object.values(supabaseRecords).reduce((total, entries) => total + entries.length, 0);
    if (totalRecords > 2500) throw badRequest('File backup melebihi batas 2.500 catatan.');
    res.json({
      format: 'classify-school-backup', version: 2, exportedAt: new Date().toISOString(),
      schoolId: req.admin.schoolId,
      supabaseProjectRef: getSupabaseProjectRef(),
      school: serializeBackupValue(schoolSnapshot.data() || {}),
      collections,
      supabaseRecords,
      storageBlobsIncluded: false,
    });
  } catch (error) { next(error); }
});

app.post('/api/backup/restore', async (req, res, next) => {
  try {
    const backup = req.body;
    if (backup?.format !== 'classify-school-backup' || ![1, 2].includes(backup?.version) || !backup.collections || typeof backup.collections !== 'object') {
      throw badRequest('Pilih file backup Classify yang valid.');
    }
    if (backup.version === 2 && (backup.schoolId !== req.admin.schoolId || backup.supabaseProjectRef !== getSupabaseProjectRef())) {
      throw badRequest('File backup harus berasal dari sekolah dan proyek Supabase yang sama.');
    }
    const documents = [];
    for (const collection of backupCollections) {
      const entries = backup.collections[collection] || [];
      if (!Array.isArray(entries)) throw badRequest('Struktur koleksi pada file backup tidak valid.');
      for (const entry of entries) {
        const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
        if (!id || id.length > 1500 || id.includes('/')) throw badRequest('ID data pada file backup tidak valid.');
        if (!entry.data || typeof entry.data !== 'object' || Array.isArray(entry.data)) throw badRequest('Isi data pada file backup tidak valid.');
        documents.push({ collection, id, data: restoreBackupValue(entry.data) });
      }
    }
    const supabaseRecords = [];
    if (backup.version === 2) {
      if (!backup.supabaseRecords || typeof backup.supabaseRecords !== 'object' || Array.isArray(backup.supabaseRecords)) {
        throw badRequest('Struktur data Supabase pada file backup tidak valid.');
      }
      for (const [table, config] of Object.entries(backupSupabaseTables)) {
        const entries = backup.supabaseRecords[table] || [];
        if (!Array.isArray(entries)) throw badRequest('Struktur data Supabase pada file backup tidak valid.');
        for (const entry of entries) {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.school_id !== req.admin.schoolId) {
            throw badRequest('Catatan pada file backup tidak cocok dengan sekolah ini.');
          }
          const row = Object.fromEntries(config.columns
            .filter((column) => Object.hasOwn(entry, column))
            .map((column) => [column, entry[column]]));
          if (typeof row.id !== 'string' || !row.id.trim()) throw badRequest('ID data pada file backup tidak valid.');
          row.school_id = req.admin.schoolId;
          supabaseRecords.push({ table, row, onConflict: config.onConflict });
        }
      }
    }
    if (documents.length + supabaseRecords.length > 2500) throw badRequest('File backup melebihi batas 2.500 catatan.');
    const schoolFields = ['name', 'city', 'academicYear', 'semester', 'schoolDays', 'startTime', 'endTime', 'breakStart', 'breakEnd', 'recessPeriods'];
    const rawSchoolPatch = Object.fromEntries(schoolFields.filter((field) => Object.hasOwn(backup.school || {}, field)).map((field) => [field, backup.school[field]]));
    const schoolPatch = Object.keys(rawSchoolPatch).length ? normalizeSchoolSettings(rawSchoolPatch) : {};
    for (let offset = 0; offset < documents.length; offset += 400) {
      const batch = db.batch();
      documents.slice(offset, offset + 400).forEach(({ collection, id, data }) => {
        batch.set(schoolRef(req, collection).doc(id), data, { merge: true });
      });
      await batch.commit();
    }
    if (Object.keys(schoolPatch).length) {
      await db.collection('schools').doc(req.admin.schoolId).set({ ...schoolPatch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    const groups = new Map();
    for (const record of supabaseRecords) {
      const key = `${record.table}\u0000${record.onConflict}`;
      if (!groups.has(key)) groups.set(key, { table: record.table, onConflict: record.onConflict, rows: [] });
      groups.get(key).rows.push(record.row);
    }
    for (const { table, onConflict, rows } of groups.values()) {
      for (let offset = 0; offset < rows.length; offset += 250) {
        const { error } = await supabase.from(table).upsert(rows.slice(offset, offset + 250), { onConflict });
        if (error) throw error;
      }
    }
    const restored = documents.length + supabaseRecords.length;
    await writeAudit(req, 'restore', 'backup', 'restore', { recordCount: restored, supabaseRecordCount: supabaseRecords.length });
    res.json({ restored, supabaseRecordsRestored: supabaseRecords.length, schoolSettingsRestored: Object.keys(schoolPatch).length > 0 });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(error);
  res.status(status).json({ error: status < 500 ? error.message : 'Terjadi kendala saat menyimpan data. Coba lagi sebentar.' });
});

export default app;

if (!process.env.VERCEL) {
  app.listen(port, '127.0.0.1', () => console.log(`Classify API listening at http://127.0.0.1:${port}`));
}
