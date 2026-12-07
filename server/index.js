import dotenv from 'dotenv';
if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}
import express from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, db } from './firebaseAdmin.js';

const app = express();
const port = Number(process.env.API_PORT || 8787);
app.use(express.json({ limit: '32kb' }));

// The production demo user is pinned to one Firebase UID and one synthetic school.
const productionDemoUid = '3EO0zmZW5DZxYPuEZypSN25j2RC2';
const productionDemoSchoolId = 'demo-school';
let productionDemoSchoolReady;

function ensureProductionDemoSchool() {
  if (!productionDemoSchoolReady) {
    productionDemoSchoolReady = db.collection('schools').doc(productionDemoSchoolId).set({
      name: 'SMA Cendekia Nusantara',
      city: 'Bandung',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }).catch((error) => {
      productionDemoSchoolReady = undefined;
      throw error;
    });
  }
  return productionDemoSchoolReady;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: process.env.FIRESTORE_EMULATOR_HOST ? 'emulator' : 'firebase' });
});

async function requireSchoolAdmin(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Silakan masuk untuk melanjutkan.' });

  try {
    const claims = await adminAuth.verifyIdToken(token);
    const isProductionDemo = claims.uid === productionDemoUid;
    if (!isProductionDemo && (claims.role !== 'school-admin' || !claims.schoolId)) {
      return res.status(403).json({ error: 'Akses khusus administrator sekolah.' });
    }
    const schoolId = isProductionDemo ? productionDemoSchoolId : claims.schoolId;
    if (isProductionDemo) await ensureProductionDemoSchool();
    req.admin = { uid: claims.uid, email: claims.email, schoolId };
    next();
  } catch {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk kembali.' });
  }
}

app.use('/api', (req, res, next) => req.path === '/health' ? next() : requireSchoolAdmin(req, res, next));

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

app.get('/api/me', async (req, res, next) => {
  try {
    const school = await db.collection('schools').doc(req.admin.schoolId).get();
    res.json({ uid: req.admin.uid, email: req.admin.email, schoolId: req.admin.schoolId, school: school.exists ? school.data() : null });
  } catch (error) { next(error); }
});

app.get('/api/dashboard', async (req, res, next) => {
  try {
    const [studentsSnap, teachersSnap, classesSnap, attendanceSnap, paymentsSnap, eventsSnap] = await Promise.all([
      schoolRef(req, 'members').where('role', '==', 'student').get(),
      schoolRef(req, 'members').where('role', '==', 'teacher').get(),
      schoolRef(req, 'classes').get(),
      schoolRef(req, 'attendance').orderBy('date', 'desc').limit(100).get(),
      schoolRef(req, 'payments').orderBy('createdAt', 'desc').limit(8).get(),
      schoolRef(req, 'events').orderBy('startsAt', 'asc').limit(6).get(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const attendance = attendanceSnap.docs.map(asRecord);
    const todayAttendance = attendance.filter((item) => item.date === today);
    const byDay = new Map();
    attendance.forEach((item) => {
      const entry = byDay.get(item.date) || { date: item.date, hadir: 0, izin: 0, sakit: 0, alpa: 0 };
      entry[item.status] = (entry[item.status] || 0) + 1;
      byDay.set(item.date, entry);
    });
    const payments = paymentsSnap.docs.map(asRecord);
    const paidAmount = payments.filter((item) => item.status === 'lunas').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const pendingAmount = payments.filter((item) => item.status !== 'lunas').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const currentMonthStart = new Date();
    currentMonthStart.setDate(1);
    currentMonthStart.setHours(0, 0, 0, 0);
    const monthAmount = payments
      .filter((item) => item.status === 'lunas' && item.createdAt?.toDate?.() >= currentMonthStart)
      .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const upcoming = eventsSnap.docs.map(asRecord).filter((event) => event.startsAt?.toDate?.() >= new Date()).slice(0, 4);
    res.json({
      totals: { users: studentsSnap.size + teachersSnap.size, students: studentsSnap.size, teachers: teachersSnap.size, classes: classesSnap.size },
      classes: classesSnap.docs.map(asRecord),
      attendance: {
        todayPresent: todayAttendance.filter((item) => item.status === 'hadir').length,
        todayRecorded: todayAttendance.length,
        history: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-7),
      },
      payments,
      finance: { paidAmount, pendingAmount, monthAmount, paidCount: payments.filter((item) => item.status === 'lunas').length, pendingCount: payments.filter((item) => item.status !== 'lunas').length },
      upcomingEvents: upcoming,
    });
  } catch (error) { next(error); }
});

app.get('/api/members', async (req, res, next) => {
  try {
    const role = cleanString(req.query.role, 30);
    let query = schoolRef(req, 'members').orderBy('fullName').limit(100);
    if (['student', 'teacher', 'admin'].includes(role)) query = schoolRef(req, 'members').where('role', '==', role).orderBy('fullName').limit(100);
    const snap = await query.get();
    const q = cleanString(req.query.q, 80).toLocaleLowerCase('id-ID');
    res.json({ members: snap.docs.map(asRecord).filter((member) => !q || `${member.fullName} ${member.email || ''} ${member.nis || ''}`.toLocaleLowerCase('id-ID').includes(q)) });
  } catch (error) { next(error); }
});

app.post('/api/members', async (req, res, next) => {
  const fullName = cleanString(req.body.fullName, 100);
  const role = cleanString(req.body.role, 30);
  if (!fullName || !['student', 'teacher'].includes(role)) return res.status(400).json({ error: 'Nama dan peran siswa/guru wajib diisi.' });
  try {
    const member = { fullName, role, email: cleanString(req.body.email, 140), classId: cleanString(req.body.classId, 40), status: 'active', createdAt: FieldValue.serverTimestamp() };
    const ref = await schoolRef(req, 'members').add(member);
    await writeAudit(req, 'create', 'member', ref.id, { fullName, role });
    res.status(201).json({ member: { id: ref.id, ...member } });
  } catch (error) { next(error); }
});

app.get('/api/classes', async (req, res, next) => {
  try {
    const [classesSnap, studentsSnap] = await Promise.all([
      schoolRef(req, 'classes').orderBy('name').get(),
      schoolRef(req, 'members').where('role', '==', 'student').get(),
    ]);
    const studentCounts = new Map();
    for (const studentDoc of studentsSnap.docs) {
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
    const record = { name, grade: cleanString(req.body.grade, 30), homeroomTeacher: cleanString(req.body.homeroomTeacher, 100), createdAt: FieldValue.serverTimestamp() };
    const ref = await schoolRef(req, 'classes').add(record);
    await writeAudit(req, 'create', 'class', ref.id, { name });
    res.status(201).json({ class: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.get('/api/attendance', async (req, res, next) => {
  try {
    const date = cleanString(req.query.date, 10);
    const snap = await schoolRef(req, 'attendance').orderBy('date', 'desc').limit(150).get();
    res.json({ attendance: snap.docs.map(asRecord).filter((item) => !date || item.date === date) });
  } catch (error) { next(error); }
});

app.post('/api/attendance', async (req, res, next) => {
  const studentId = cleanString(req.body.studentId, 80);
  const date = cleanString(req.body.date, 10);
  const status = cleanString(req.body.status, 20);
  if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['hadir', 'izin', 'sakit', 'alpa'].includes(status)) {
    return res.status(400).json({ error: 'Data kehadiran belum lengkap atau tidak valid.' });
  }
  try {
    const memberSnap = await schoolRef(req, 'members').doc(studentId).get();
    if (!memberSnap.exists || memberSnap.data().role !== 'student') return res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    const member = memberSnap.data();
    const record = { studentId, studentName: member.fullName, classId: member.classId || '', date, status, updatedAt: FieldValue.serverTimestamp(), updatedBy: req.admin.uid };
    const id = `${date}_${studentId}`;
    await schoolRef(req, 'attendance').doc(id).set(record, { merge: true });
    await writeAudit(req, 'upsert', 'attendance', id, { studentId, status, date });
    res.json({ attendance: { id, ...record } });
  } catch (error) { next(error); }
});

app.get('/api/payments', async (req, res, next) => {
  try {
    const snap = await schoolRef(req, 'payments').orderBy('createdAt', 'desc').limit(100).get();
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
    const record = { studentId, studentName: memberSnap.data().fullName, classId: memberSnap.data().classId || '', amount: Math.round(amount), note: cleanString(req.body.note, 120), status: 'lunas', createdAt: FieldValue.serverTimestamp(), recordedBy: req.admin.uid };
    const ref = await schoolRef(req, 'payments').add(record);
    await writeAudit(req, 'create', 'payment', ref.id, { studentId, amount: record.amount });
    res.status(201).json({ payment: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.get('/api/events', async (req, res, next) => {
  try {
    const snap = await schoolRef(req, 'events').orderBy('startsAt', 'asc').limit(100).get();
    res.json({ events: snap.docs.map(asRecord) });
  } catch (error) { next(error); }
});

app.post('/api/events', async (req, res, next) => {
  const title = cleanString(req.body.title, 120);
  const rawDate = cleanString(req.body.startsAt, 40);
  const startsAt = new Date(rawDate);
  if (!title || Number.isNaN(startsAt.valueOf())) return res.status(400).json({ error: 'Judul dan tanggal agenda wajib diisi.' });
  try {
    const record = { title, type: cleanString(req.body.type, 40) || 'Kegiatan', location: cleanString(req.body.location, 120), startsAt, createdAt: FieldValue.serverTimestamp() };
    const ref = await schoolRef(req, 'events').add(record);
    await writeAudit(req, 'create', 'event', ref.id, { title });
    res.status(201).json({ event: { id: ref.id, ...record } });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Terjadi kendala saat menyimpan data. Coba lagi sebentar.' });
});

export default app;

if (!process.env.VERCEL) {
  app.listen(port, '127.0.0.1', () => console.log(`Classify API listening at http://127.0.0.1:${port}`));
}
