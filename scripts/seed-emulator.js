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
  schoolDays: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'],
  startTime: '07:00',
  endTime: '15:00',
  breakStart: '12:00',
  breakEnd: '12:45',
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
  { id: 'class-x-a', name: 'X-A', grade: 'Kelas X', academicYear: '2026/2027', homeroomTeacherId: 'teacher-01', homeroomTeacher: 'Bu Ratna Wulandari', studentCount: 3, accent: 'lavender' },
  { id: 'class-xi-a', name: 'XI-A', grade: 'Kelas XI', academicYear: '2026/2027', homeroomTeacherId: 'teacher-02', homeroomTeacher: 'Pak Arif Nugroho', studentCount: 3, accent: 'mint' },
  { id: 'class-xi-b', name: 'XI-B', grade: 'Kelas XI', academicYear: '2026/2027', homeroomTeacherId: 'teacher-03', homeroomTeacher: 'Bu Maya Puspita', studentCount: 3, accent: 'peach' },
  { id: 'class-xii-a', name: 'XII-A', grade: 'Kelas XII', academicYear: '2026/2027', homeroomTeacherId: 'teacher-04', homeroomTeacher: 'Pak Bima Kurniawan', studentCount: 3, accent: 'blue' },
];

const memberBatch = db.batch();
members.forEach(({ id, ...data }) => memberBatch.set(school.collection('members').doc(id), data));
classes.forEach(({ id, ...data }) => memberBatch.set(school.collection('classes').doc(id), data));
await memberBatch.commit();

const subjects = [
  { id: 'subject-matematika', name: 'Matematika', code: 'MAT', grade: 'Semua tingkat', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari' },
  { id: 'subject-bahasa', name: 'Bahasa Indonesia', code: 'BIN', grade: 'Semua tingkat', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho' },
  { id: 'subject-fisika', name: 'Fisika', code: 'FIS', grade: 'Kelas XI', teacherId: 'teacher-03', teacherName: 'Bu Maya Puspita' },
  { id: 'subject-sejarah', name: 'Sejarah', code: 'SEJ', grade: 'Semua tingkat', teacherId: 'teacher-04', teacherName: 'Pak Bima Kurniawan' },
].map((subject) => ({ ...subject, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: FieldValue.serverTimestamp() }));
const subjectBatch = db.batch();
subjects.forEach(({ id, ...data }) => subjectBatch.set(school.collection('subjects').doc(id), data));
await subjectBatch.commit();

const schedules = [
  { id: 'schedule-xa-mat', subjectId: 'subject-matematika', subjectName: 'Matematika', classId: 'class-x-a', className: 'X-A', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari', dayOfWeek: 'Senin', startTime: '07:00', endTime: '08:30', location: 'Ruang X-A' },
  { id: 'schedule-xia-bin', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', classId: 'class-xi-a', className: 'XI-A', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho', dayOfWeek: 'Selasa', startTime: '09:00', endTime: '10:30', location: 'Ruang XI-A' },
  { id: 'schedule-xib-fis', subjectId: 'subject-fisika', subjectName: 'Fisika', classId: 'class-xi-b', className: 'XI-B', teacherId: 'teacher-03', teacherName: 'Bu Maya Puspita', dayOfWeek: 'Rabu', startTime: '10:00', endTime: '11:30', location: 'Lab IPA' },
].map((schedule) => ({ ...schedule, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: FieldValue.serverTimestamp() }));
const scheduleBatch = db.batch();
schedules.forEach(({ id, ...data }) => scheduleBatch.set(school.collection('schedules').doc(id), data));
await scheduleBatch.commit();

const dueDate = (days, hour) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(hour, 0, 0, 0); return date; };
const assignments = [
  { id: 'assignment-xa-mat', title: 'Latihan persamaan kuadrat', type: 'tugas', subjectId: 'subject-matematika', subjectName: 'Matematika', classId: 'class-x-a', className: 'X-A', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari', dueAt: dueDate(2, 23), maxScore: 100, description: 'Kerjakan soal latihan pada halaman 42–45.' },
  { id: 'assignment-xia-bin', title: 'Ulangan teks editorial', type: 'ujian', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', classId: 'class-xi-a', className: 'XI-A', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho', dueAt: dueDate(4, 9), maxScore: 100, description: 'Ujian di kelas pada jam pelajaran pertama.' },
].map((assignment) => ({ ...assignment, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: FieldValue.serverTimestamp() }));
const assignmentBatch = db.batch();
assignments.forEach(({ id, ...data }) => assignmentBatch.set(school.collection('assignments').doc(id), data));
await assignmentBatch.commit();

const gradeRows = [
  { id: 'grade-student-01-mat', studentId: 'student-01', studentName: 'Alya Putri Ramadhan', classId: 'class-x-a', className: 'X-A', subjectId: 'subject-matematika', subjectName: 'Matematika', assessmentName: 'Tugas persamaan linear', score: 88, maxScore: 100 },
  { id: 'grade-student-02-mat', studentId: 'student-02', studentName: 'Rafi Akbar Pratama', classId: 'class-x-a', className: 'X-A', subjectId: 'subject-matematika', subjectName: 'Matematika', assessmentName: 'Tugas persamaan linear', score: 82, maxScore: 100 },
  { id: 'grade-student-04-bin', studentId: 'student-04', studentName: 'Dimas Mahendra', classId: 'class-xi-a', className: 'XI-A', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', assessmentName: 'Analisis editorial', score: 91, maxScore: 100 },
].map((grade) => ({ ...grade, date: new Date(), semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: FieldValue.serverTimestamp() }));
const gradeBatch = db.batch();
gradeRows.forEach(({ id, ...data }) => gradeBatch.set(school.collection('grades').doc(id), data));
await gradeBatch.commit();

const uniforms = [
  { id: 'uniform-monday', name: 'Putih abu-abu', day: 'Senin', description: 'Pakai atribut sekolah lengkap.' },
  { id: 'uniform-tuesday', name: 'Batik sekolah', day: 'Selasa', description: 'Batik sekolah dan bawahan abu-abu.' },
  { id: 'uniform-friday', name: 'Pramuka', day: 'Jumat', description: 'Seragam pramuka lengkap.' },
].map((uniform) => ({ ...uniform, status: 'active', createdAt: FieldValue.serverTimestamp() }));
const uniformBatch = db.batch();
uniforms.forEach(({ id, ...data }) => uniformBatch.set(school.collection('uniforms').doc(id), data));
await uniformBatch.commit();

const duties = [
  { id: 'duty-xa-monday', classId: 'class-x-a', className: 'X-A', dayOfWeek: 'Senin', studentNames: 'Alya Putri Ramadhan, Rafi Akbar Pratama', notes: 'Ruang kelas dan papan tulis' },
  { id: 'duty-xia-tuesday', classId: 'class-xi-a', className: 'XI-A', dayOfWeek: 'Selasa', studentNames: 'Dimas Mahendra, Zahra Anindya', notes: 'Ruang kelas dan area depan' },
].map((duty) => ({ ...duty, status: 'active', createdAt: FieldValue.serverTimestamp() }));
const dutyBatch = db.batch();
duties.forEach(({ id, ...data }) => dutyBatch.set(school.collection('duties').doc(id), data));
await dutyBatch.commit();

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
  { id: 'event-05', title: 'Libur bersama sekolah', type: 'Libur', location: 'Sekolah', days: 8, hour: 0 },
  { id: 'event-06', title: 'Pengumpulan formulir kegiatan', type: 'Pengumuman', location: 'Ruang tata usaha', days: 2, hour: 8 },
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
