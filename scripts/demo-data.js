export function buildDemoData({ now = new Date(), actorUid = 'demo-admin' } = {}) {
  const current = new Date(now);
  const timestamp = () => new Date(current);
  const offsetDate = (days, hour) => {
    const date = new Date(current);
    date.setDate(date.getDate() + days);
    if (Number.isFinite(hour)) date.setHours(hour, 0, 0, 0);
    return date;
  };

  const school = {
    name: 'SMA Cendekia Nusantara', city: 'Bandung', academicYear: '2026/2027', semester: 'Ganjil',
    schoolDays: ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'], startTime: '07:00', endTime: '15:00',
    breakStart: '12:00', breakEnd: '12:45', updatedAt: timestamp(),
  };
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
  ].map((member) => ({ ...member, createdAt: timestamp() }));

  const classes = [
    { id: 'class-x-a', name: 'X-A', grade: 'Kelas X', academicYear: '2026/2027', homeroomTeacherId: 'teacher-01', homeroomTeacher: 'Bu Ratna Wulandari', studentCount: 3, accent: 'lavender' },
    { id: 'class-xi-a', name: 'XI-A', grade: 'Kelas XI', academicYear: '2026/2027', homeroomTeacherId: 'teacher-02', homeroomTeacher: 'Pak Arif Nugroho', studentCount: 3, accent: 'mint' },
    { id: 'class-xi-b', name: 'XI-B', grade: 'Kelas XI', academicYear: '2026/2027', homeroomTeacherId: 'teacher-03', homeroomTeacher: 'Bu Maya Puspita', studentCount: 2, accent: 'peach' },
    { id: 'class-xii-a', name: 'XII-A', grade: 'Kelas XII', academicYear: '2026/2027', homeroomTeacherId: 'teacher-04', homeroomTeacher: 'Pak Bima Kurniawan', studentCount: 4, accent: 'blue' },
  ];
  const subjects = [
    { id: 'subject-matematika', name: 'Matematika', code: 'MAT', grade: 'Semua tingkat', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari' },
    { id: 'subject-bahasa', name: 'Bahasa Indonesia', code: 'BIN', grade: 'Semua tingkat', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho' },
    { id: 'subject-fisika', name: 'Fisika', code: 'FIS', grade: 'Kelas XI', teacherId: 'teacher-03', teacherName: 'Bu Maya Puspita' },
    { id: 'subject-sejarah', name: 'Sejarah', code: 'SEJ', grade: 'Semua tingkat', teacherId: 'teacher-04', teacherName: 'Pak Bima Kurniawan' },
  ].map((row) => ({ ...row, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: timestamp() }));
  const schedules = [
    { id: 'schedule-xa-mat', subjectId: 'subject-matematika', subjectName: 'Matematika', classId: 'class-x-a', className: 'X-A', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari', dayOfWeek: 'Senin', startTime: '07:00', endTime: '08:30', location: 'Ruang X-A' },
    { id: 'schedule-xia-bin', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', classId: 'class-xi-a', className: 'XI-A', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho', dayOfWeek: 'Selasa', startTime: '09:00', endTime: '10:30', location: 'Ruang XI-A' },
    { id: 'schedule-xib-fis', subjectId: 'subject-fisika', subjectName: 'Fisika', classId: 'class-xi-b', className: 'XI-B', teacherId: 'teacher-03', teacherName: 'Bu Maya Puspita', dayOfWeek: 'Rabu', startTime: '10:00', endTime: '11:30', location: 'Lab IPA' },
  ].map((row) => ({ ...row, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: timestamp() }));
  const assignments = [
    { id: 'assignment-xa-mat', title: 'Latihan persamaan kuadrat', type: 'tugas', subjectId: 'subject-matematika', subjectName: 'Matematika', classId: 'class-x-a', className: 'X-A', teacherId: 'teacher-01', teacherName: 'Bu Ratna Wulandari', dueAt: offsetDate(2, 23), maxScore: 100, description: 'Kerjakan soal latihan pada halaman 42–45.' },
    { id: 'assignment-xia-bin', title: 'Ulangan teks editorial', type: 'ujian', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', classId: 'class-xi-a', className: 'XI-A', teacherId: 'teacher-02', teacherName: 'Pak Arif Nugroho', dueAt: offsetDate(4, 9), maxScore: 100, description: 'Ujian di kelas pada jam pelajaran pertama.' },
  ].map((row) => ({ ...row, semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: timestamp() }));
  const grades = [
    { id: 'grade-student-01-mat', studentId: 'student-01', studentName: 'Alya Putri Ramadhan', classId: 'class-x-a', className: 'X-A', subjectId: 'subject-matematika', subjectName: 'Matematika', assessmentName: 'Tugas persamaan linear', score: 88, maxScore: 100 },
    { id: 'grade-student-02-mat', studentId: 'student-02', studentName: 'Rafi Akbar Pratama', classId: 'class-x-a', className: 'X-A', subjectId: 'subject-matematika', subjectName: 'Matematika', assessmentName: 'Tugas persamaan linear', score: 82, maxScore: 100 },
    { id: 'grade-student-04-bin', studentId: 'student-04', studentName: 'Dimas Mahendra', classId: 'class-xi-a', className: 'XI-A', subjectId: 'subject-bahasa', subjectName: 'Bahasa Indonesia', assessmentName: 'Analisis editorial', score: 91, maxScore: 100 },
  ].map((row) => ({ ...row, date: timestamp(), semester: 'Ganjil', academicYear: '2026/2027', status: 'active', createdAt: timestamp() }));
  const uniforms = [
    { id: 'uniform-monday', name: 'Putih abu-abu', day: 'Senin', description: 'Pakai atribut sekolah lengkap.' },
    { id: 'uniform-tuesday', name: 'Batik sekolah', day: 'Selasa', description: 'Batik sekolah dan bawahan abu-abu.' },
    { id: 'uniform-friday', name: 'Pramuka', day: 'Jumat', description: 'Seragam pramuka lengkap.' },
  ].map((row) => ({ ...row, status: 'active', createdAt: timestamp() }));
  const duties = [
    { id: 'duty-xa-monday', classId: 'class-x-a', className: 'X-A', dayOfWeek: 'Senin', studentNames: 'Alya Putri Ramadhan, Rafi Akbar Pratama', notes: 'Ruang kelas dan papan tulis' },
    { id: 'duty-xia-tuesday', classId: 'class-xi-a', className: 'XI-A', dayOfWeek: 'Selasa', studentNames: 'Dimas Mahendra, Zahra Anindya', notes: 'Ruang kelas dan area depan' },
  ].map((row) => ({ ...row, status: 'active', createdAt: timestamp() }));

  const students = members.filter((member) => member.role === 'student');
  const absencesByOffset = [0, 1, 3, 2, 4, 1, 2];
  const attendance = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = offsetDate(-offset);
    const day = date.toISOString().slice(0, 10);
    students.forEach((student, index) => {
      const isAbsent = offset === 0 ? index === 4 || index === 5 : ((index + offset * 3) % students.length) < absencesByOffset[offset];
      attendance.push({
        id: `${day}_${student.id}`, date: day, studentId: student.id, studentName: student.fullName,
        classId: student.classId, status: !isAbsent ? 'hadir' : index % 2 === 0 ? 'izin' : 'sakit',
        updatedAt: timestamp(), updatedBy: actorUid,
      });
    });
  }

  const paymentRows = [
    { studentId: 'student-01', amount: 150000, note: 'Iuran kelas Desember', status: 'lunas', daysAgo: 0 },
    { studentId: 'student-02', amount: 150000, note: 'Iuran kelas Desember', status: 'lunas', daysAgo: 1 },
    { studentId: 'student-03', amount: 75000, note: 'Dana kegiatan semester', status: 'lunas', daysAgo: 2 },
    { studentId: 'student-04', amount: 150000, note: 'Iuran kelas Desember', status: 'menunggu', daysAgo: 3 },
    { studentId: 'student-05', amount: 150000, note: 'Iuran kelas Desember', status: 'menunggu', daysAgo: 4 },
    { studentId: 'student-06', amount: 50000, note: 'Kas kelas', status: 'lunas', daysAgo: 5 },
  ];
  const payments = paymentRows.map((row) => {
    const student = students.find((item) => item.id === row.studentId);
    return {
      id: `payment-${row.studentId}`, studentId: row.studentId, studentName: student.fullName,
      classId: student.classId, amount: row.amount, note: row.note, status: row.status,
      createdAt: offsetDate(-row.daysAgo), recordedBy: actorUid,
    };
  });

  const eventInputs = [
    { id: 'event-01', title: 'Apel pagi & pengarahan', type: 'Kegiatan sekolah', location: 'Lapangan utama', days: 1, hour: 7 },
    { id: 'event-02', title: 'Rapat wali kelas', type: 'Rapat', location: 'Ruang guru', days: 2, hour: 13 },
    { id: 'event-03', title: 'Ulangan Matematika XI', type: 'Akademik', location: 'Ruang XI-A & XI-B', days: 3, hour: 9 },
    { id: 'event-04', title: 'Latihan pentas seni', type: 'Ekstrakurikuler', location: 'Aula sekolah', days: 5, hour: 15 },
    { id: 'event-05', title: 'Libur bersama sekolah', type: 'Libur', location: 'Sekolah', days: 8, hour: 0 },
    { id: 'event-06', title: 'Pengumpulan formulir kegiatan', type: 'Pengumuman', location: 'Ruang tata usaha', days: 2, hour: 8 },
  ];
  const events = eventInputs.map((row) => ({
    id: row.id, title: row.title, type: row.type, location: row.location,
    startsAt: offsetDate(row.days, row.hour), createdAt: timestamp(),
  }));

  return { school, collections: { members, classes, subjects, schedules, assignments, grades, uniforms, duties, attendance, payments, events } };
}
