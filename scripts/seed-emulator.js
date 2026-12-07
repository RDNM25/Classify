import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../server/firebaseAdmin.js';

const email = 'admin@tugasnih.local';
const password = 'TugasNih2026!';
const schoolId = 'demo-school';

let user;
try {
  user = await getAuth().getUserByEmail(email);
} catch {
  user = await getAuth().createUser({ email, password, displayName: 'Admin Sekolah Demo', emailVerified: true });
}
await getAuth().setCustomUserClaims(user.uid, { role: 'school-admin', schoolId });

const school = db.collection('schools').doc(schoolId);
await school.set({
  name: 'SMA Cendekia Nusantara',
  city: 'Bandung',
  academicYear: '2026/2027',
  semester: 'Ganjil',
  updatedAt: FieldValue.serverTimestamp(),
}, { merge: true });

const members = [
  { id: 'student-01', fullName: 'Alya Putri Ramadhan', role: 'student', nis: '26001', classId: 'class-x-a', email: 'alya@murid.tugasnih.local', status: 'active' },
  { id: 'student-02', fullName: 'Rafi Akbar Pratama', role: 'student', nis: '26002', classId: 'class-x-a', email: 'rafi@murid.tugasnih.local', status: 'active' },
  { id: 'student-03', fullName: 'Nadia Safitri', role: 'student', nis: '26003', classId: 'class-x-a', email: 'nadia@murid.tugasnih.local', status: 'active' },
  { id: 'student-04', fullName: 'Dimas Mahendra', role: 'student', nis: '26004', classId: 'class-xi-a', email: 'dimas@murid.tugasnih.local', status: 'active' },
  { id: 'student-05', fullName: 'Zahra Anindya', role: 'student', nis: '26005', classId: 'class-xi-a', email: 'zahra@murid.tugasnih.local', status: 'active' },
  { id: 'student-06', fullName: 'Rangga Prakoso', role: 'student', nis: '26006', classId: 'class-xi-a', email: 'rangga@murid.tugasnih.local', status: 'active' },
  { id: 'student-07', fullName: 'Citra Aulia', role: 'student', nis: '26007', classId: 'class-xi-b', email: 'citra@murid.tugasnih.local', status: 'active' },
  { id: 'student-08', fullName: 'Bagas Permana', role: 'student', nis: '26008', classId: 'class-xi-b', email: 'bagas@murid.tugasnih.local', status: 'active' },
  { id: 'student-09', fullName: 'Tiara Maharani', role: 'student', nis: '26009', classId: 'class-xii-a', email: 'tiara@murid.tugasnih.local', status: 'active' },
  { id: 'student-10', fullName: 'Fikri Hidayat', role: 'student', nis: '26010', classId: 'class-xii-a', email: 'fikri@murid.tugasnih.local', status: 'active' },
  { id: 'student-11', fullName: 'Nabila Fadhila', role: 'student', nis: '26011', classId: 'class-xii-a', email: 'nabila@murid.tugasnih.local', status: 'active' },
  { id: 'student-12', fullName: 'Reza Wijaya', role: 'student', nis: '26012', classId: 'class-xii-a', email: 'reza@murid.tugasnih.local', status: 'active' },
  { id: 'teacher-01', fullName: 'Bu Ratna Wulandari', role: 'teacher', email: 'ratna@sekolah.tugasnih.local', subject: 'Matematika', status: 'active' },
  { id: 'teacher-02', fullName: 'Pak Arif Nugroho', role: 'teacher', email: 'arif@sekolah.tugasnih.local', subject: 'Bahasa Indonesia', status: 'active' },
  { id: 'teacher-03', fullName: 'Bu Maya Puspita', role: 'teacher', email: 'maya@sekolah.tugasnih.local', subject: 'Fisika', status: 'active' },
  { id: 'teacher-04', fullName: 'Pak Bima Kurniawan', role: 'teacher', email: 'bima@sekolah.tugasnih.local', subject: 'Sejarah', status: 'active' },
].map((member) => ({ ...member, createdAt: FieldValue.serverTimestamp() }));

const classes = [
  { id: 'class-x-a', name: 'X-A', grade: 'Kelas X', homeroomTeacher: 'Bu Ratna Wulandari', studentCount: 3, accent: 'lavender' },
  { id: 'class-xi-a', name: 'XI-A', grade: 'Kelas XI', homeroomTeacher: 'Pak Arif Nugroho', studentCount: 3, accent: 'mint' },
  { id: 'class-xi-b', name: 'XI-B', grade: 'Kelas XI', homeroomTeacher: 'Bu Maya Puspita', studentCount: 3, accent: 'peach' },
  { id: 'class-xii-a', name: 'XII-A', grade: 'Kelas XII', homeroomTeacher: 'Pak Bima Kurniawan', studentCount: 3, accent: 'blue' },
];

const memberBatch = db.batch();
members.forEach(({ id, ...data }) => memberBatch.set(school.collection('members').doc(id), data));
classes.forEach(({ id, ...data }) => memberBatch.set(school.collection('classes').doc(id), data));
await memberBatch.commit();

const attendanceBatch = db.batch();
const students = members.filter((member) => member.role === 'student');
const absencesByOffset = [0, 1, 3, 2, 4, 1, 2];
for (let offset = 6; offset >= 0; offset -= 1) {
  const day = new Date();
  day.setDate(day.getDate() - offset);
  const date = day.toISOString().slice(0, 10);
  students.forEach((student, index) => {
    const isAbsent = offset === 0 ? index === 4 || index === 5 : ((index + offset * 3) % students.length) < absencesByOffset[offset];
    const status = !isAbsent ? 'hadir' : index % 2 === 0 ? 'izin' : 'sakit';
    attendanceBatch.set(school.collection('attendance').doc(`${date}_${student.id}`), {
      date, studentId: student.id, studentName: student.fullName, classId: student.classId, status,
      updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid,
    });
  });
}
await attendanceBatch.commit();

const paymentBatch = db.batch();
const paymentRows = [
  { studentId: 'student-01', amount: 150000, note: 'Iuran kelas Desember', status: 'lunas', daysAgo: 0 },
  { studentId: 'student-02', amount: 150000, note: 'Iuran kelas Desember', status: 'lunas', daysAgo: 1 },
  { studentId: 'student-03', amount: 75000, note: 'Dana kegiatan semester', status: 'lunas', daysAgo: 2 },
  { studentId: 'student-04', amount: 150000, note: 'Iuran kelas Desember', status: 'menunggu', daysAgo: 3 },
  { studentId: 'student-05', amount: 150000, note: 'Iuran kelas Desember', status: 'menunggu', daysAgo: 4 },
  { studentId: 'student-06', amount: 50000, note: 'Kas kelas', status: 'lunas', daysAgo: 5 },
];
for (const row of paymentRows) {
  const student = students.find((item) => item.id === row.studentId);
  const createdAt = new Date();
  createdAt.setDate(createdAt.getDate() - row.daysAgo);
  paymentBatch.set(school.collection('payments').doc(`payment-${row.studentId}`), {
    studentId: row.studentId, studentName: student.fullName, classId: student.classId, amount: row.amount,
    note: row.note, status: row.status, createdAt, recordedBy: user.uid,
  });
}
await paymentBatch.commit();

const now = new Date();
const eventData = [
  { id: 'event-01', title: 'Apel pagi & pengarahan', type: 'Kegiatan sekolah', location: 'Lapangan utama', days: 1, hour: 7 },
  { id: 'event-02', title: 'Rapat wali kelas', type: 'Rapat', location: 'Ruang guru', days: 2, hour: 13 },
  { id: 'event-03', title: 'Ulangan Matematika XI', type: 'Akademik', location: 'Ruang XI-A & XI-B', days: 3, hour: 9 },
  { id: 'event-04', title: 'Latihan pentas seni', type: 'Ekstrakurikuler', location: 'Aula sekolah', days: 5, hour: 15 },
];
const eventBatch = db.batch();
eventData.forEach((event) => {
  const startsAt = new Date(now);
  startsAt.setDate(startsAt.getDate() + event.days);
  startsAt.setHours(event.hour, 0, 0, 0);
  const { id, ...data } = event;
  eventBatch.set(school.collection('events').doc(id), { ...data, startsAt, createdAt: FieldValue.serverTimestamp() });
});
await eventBatch.commit();

console.log('Emulator siap. Akun admin:');
console.log(`  email: ${email}`);
console.log(`  password: ${password}`);
console.log(`Data demo ditulis ke schools/${schoolId}.`);
