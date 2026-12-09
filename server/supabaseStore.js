import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

if (!process.env.VERCEL) {
  dotenv.config({ path: '.env.local' });
  dotenv.config();
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY in the server environment.');
}

export const supabase = createClient(supabaseUrl, supabaseSecretKey, {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: false,
  },
});

const jsonSafe = (value) => JSON.parse(JSON.stringify(value ?? {}));

function throwIfError(error) {
  if (!error) return;
  const wrapped = new Error(error.message || 'Supabase request failed.');
  wrapped.code = error.code;
  wrapped.details = error.details;
  throw wrapped;
}

function comparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return value;
}

function compare(left, right) {
  const a = comparable(left);
  const b = comparable(right);
  if (a === b) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : 1;
  return String(a).localeCompare(String(b), 'en', { numeric: true });
}

class DocumentSnapshot {
  constructor(id, value) {
    this.id = id;
    this.exists = value !== null && value !== undefined;
    this._value = value;
  }

  data() {
    return this._value;
  }
}

class QuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.size = docs.length;
    this.empty = docs.length === 0;
  }
}

class SchoolDocumentReference {
  constructor(id) {
    this.id = id;
    this.kind = 'school';
  }

  collection(name) {
    return new RecordCollectionReference(this.id, name);
  }

  async get() {
    const { data, error } = await supabase
      .from('schools')
      .select('data')
      .eq('id', this.id)
      .maybeSingle();
    throwIfError(error);
    return new DocumentSnapshot(this.id, data?.data ?? null);
  }

  async set(value, options = {}) {
    let next = jsonSafe(value);
    if (options.merge) {
      const current = await this.get();
      next = { ...(current.data() || {}), ...next };
    }
    const { error } = await supabase.from('schools').upsert({
      id: this.id,
      data: next,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    throwIfError(error);
  }

  async update(value) {
    const current = await this.get();
    if (!current.exists) throw new Error(`School ${this.id} does not exist.`);
    await this.set(value, { merge: true });
  }
}

const coreTables = {
  members: 'pengguna',
  classes: 'kelas',
  subjects: 'mata_pelajaran',
  schedules: 'jadwal',
  assignments: 'tugas',
  grades: 'nilai',
  attendance: 'kehadiran',
  payments: 'pembayaran',
  events: 'agenda',
  uniforms: 'seragam',
  duties: 'jadwal_piket',
  auditLogs: 'audit_logs',
  _system: 'school_seed_state',
};

const coreFields = {
  members: ['fullName', 'email', 'phone', 'nis', 'subject', 'role', 'status', 'createdAt', 'authUid', 'classId'],
  classes: ['name', 'grade', 'academicYear', 'homeroomTeacherId', 'status', 'createdAt', 'updatedAt'],
  subjects: ['name', 'code', 'description', 'grade', 'teacherId', 'semester', 'academicYear', 'status', 'createdAt', 'updatedAt'],
  schedules: ['classId', 'subjectId', 'teacherId', 'dayOfWeek', 'startTime', 'endTime', 'location', 'semester', 'academicYear', 'status', 'createdAt', 'updatedAt'],
  assignments: ['title', 'description', 'type', 'startsAt', 'dueAt', 'classId', 'subjectId', 'teacherId', 'maxScore', 'semester', 'academicYear', 'status', 'createdAt', 'updatedAt'],
  grades: ['taskId', 'studentId', 'classId', 'subjectId', 'assessmentName', 'score', 'maxScore', 'date', 'note', 'semester', 'academicYear', 'status', 'createdAt', 'updatedAt'],
  attendance: ['studentId', 'teacherId', 'memberType', 'classId', 'scheduleId', 'date', 'status', 'note', 'updatedAt', 'updatedBy'],
  payments: ['studentId', 'classId', 'type', 'amount', 'paidAt', 'proof', 'status', 'recordedBy', 'note', 'createdAt', 'updatedAt'],
  events: ['title', 'type', 'location', 'description', 'classId', 'startsAt', 'endsAt', 'status', 'createdAt', 'updatedAt'],
  uniforms: ['name', 'day', 'description', 'notes', 'status', 'createdAt', 'updatedAt'],
  duties: ['classId', 'dayOfWeek', 'studentNames', 'notes', 'status', 'createdAt', 'updatedAt'],
  auditLogs: ['actorUid', 'actorEmail', 'action', 'entity', 'entityId', 'detail', 'createdAt'],
  _system: ['version', 'seededAt', 'recordCounts'],
};

const hasRelationalTable = (collection) => Object.hasOwn(coreTables, collection);
const textOrNull = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;
const timeOrNull = (value) => {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{2}:\d{2})(?::\d{2})?$/);
  return match?.[1] || null;
};
const timestampOrNull = (value) => {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString() : null;
  if (value && typeof value.toDate === 'function') return timestampOrNull(value.toDate());
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
};
const dateOrNull = (value) => {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString().slice(0, 10) : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  return value.slice(0, 10);
};
const numberOrNull = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

function coreExtra(collection, data) {
  const extra = { ...jsonSafe(data) };
  for (const field of coreFields[collection]) delete extra[field];
  return extra;
}

function coreDbRow(collection, schoolId, id, value) {
  const data = jsonSafe(value);
  const common = {
    school_id: schoolId,
    id,
    data_tambahan: coreExtra(collection, data),
  };
  if (collection === 'members') return {
    ...common,
    auth_uid: textOrNull(data.authUid),
    nama: textOrNull(data.fullName) || id,
    email: textOrNull(data.email),
    no_telepon: textOrNull(data.phone),
    nis: textOrNull(data.nis),
    bidang: textOrNull(data.subject),
    role: textOrNull(data.role) || 'student',
    status: textOrNull(data.status) || 'active',
    tanggal_daftar: timestampOrNull(data.createdAt),
  };
  if (collection === 'classes') return {
    ...common,
    nama_kelas: textOrNull(data.name) || id,
    tingkat: textOrNull(data.grade),
    tahun_ajaran: textOrNull(data.academicYear),
    wali_kelas_id: textOrNull(data.homeroomTeacherId),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'subjects') return {
    ...common,
    nama_mapel: textOrNull(data.name) || id,
    kode: textOrNull(data.code),
    deskripsi: textOrNull(data.description),
    tingkat: textOrNull(data.grade),
    guru_id: textOrNull(data.teacherId),
    semester: textOrNull(data.semester),
    tahun_ajaran: textOrNull(data.academicYear),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'schedules') return {
    ...common,
    kelas_id: textOrNull(data.classId),
    mapel_id: textOrNull(data.subjectId),
    guru_id: textOrNull(data.teacherId),
    hari: textOrNull(data.dayOfWeek) || '',
    waktu_mulai: timeOrNull(data.startTime),
    waktu_selesai: timeOrNull(data.endTime),
    lokasi: textOrNull(data.location),
    semester: textOrNull(data.semester),
    tahun_ajaran: textOrNull(data.academicYear),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'assignments') return {
    ...common,
    judul_tugas: textOrNull(data.title) || id,
    deskripsi: textOrNull(data.description),
    jenis: textOrNull(data.type),
    tanggal_mulai: timestampOrNull(data.startsAt),
    tanggal_deadline: timestampOrNull(data.dueAt),
    kelas_id: textOrNull(data.classId),
    mapel_id: textOrNull(data.subjectId),
    guru_id: textOrNull(data.teacherId),
    nilai_maksimal: numberOrNull(data.maxScore) ?? 100,
    semester: textOrNull(data.semester),
    tahun_ajaran: textOrNull(data.academicYear),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'grades') return {
    ...common,
    tugas_id: textOrNull(data.taskId),
    siswa_id: textOrNull(data.studentId),
    kelas_id: textOrNull(data.classId),
    mapel_id: textOrNull(data.subjectId),
    nama_penilaian: textOrNull(data.assessmentName),
    skor: numberOrNull(data.score) ?? 0,
    skor_maksimal: numberOrNull(data.maxScore) ?? 100,
    tanggal_nilai: timestampOrNull(data.date),
    catatan: textOrNull(data.note),
    semester: textOrNull(data.semester),
    tahun_ajaran: textOrNull(data.academicYear),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'attendance') return {
    ...common,
    siswa_id: textOrNull(data.studentId),
    guru_id: textOrNull(data.teacherId),
    kelas_id: textOrNull(data.classId),
    jadwal_id: textOrNull(data.scheduleId),
    tanggal: dateOrNull(data.date),
    status_kehadiran: textOrNull(data.status) || 'belum dicatat',
    keterangan: textOrNull(data.note),
    updated_at: timestampOrNull(data.updatedAt),
    updated_by: textOrNull(data.updatedBy),
  };
  if (collection === 'payments') return {
    ...common,
    siswa_id: textOrNull(data.studentId),
    kelas_id: textOrNull(data.classId),
    jenis_pembayaran: textOrNull(data.type),
    jumlah: numberOrNull(data.amount) ?? 0,
    tanggal_bayar: timestampOrNull(data.paidAt) || timestampOrNull(data.createdAt),
    bukti_bayar: textOrNull(data.proof) || textOrNull(data.proofUrl),
    status: textOrNull(data.status) || 'menunggu',
    recorded_by: textOrNull(data.recordedBy),
    catatan: textOrNull(data.note),
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'events') return {
    ...common,
    title: textOrNull(data.title) || id,
    event_type: textOrNull(data.type) || 'Kegiatan sekolah',
    location: textOrNull(data.location),
    description: textOrNull(data.description),
    class_id: textOrNull(data.classId),
    starts_at: timestampOrNull(data.startsAt),
    ends_at: timestampOrNull(data.endsAt),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'uniforms') return {
    ...common,
    name: textOrNull(data.name) || id,
    day: textOrNull(data.day) || '',
    description: textOrNull(data.description),
    notes: textOrNull(data.notes),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'duties') return {
    ...common,
    class_id: textOrNull(data.classId),
    day_of_week: textOrNull(data.dayOfWeek) || '',
    student_names: textOrNull(data.studentNames) || '',
    notes: textOrNull(data.notes),
    status: textOrNull(data.status) || 'active',
    created_at: timestampOrNull(data.createdAt),
    updated_at: timestampOrNull(data.updatedAt),
  };
  if (collection === 'auditLogs') return {
    ...common,
    actor_uid: textOrNull(data.actorUid),
    actor_email: textOrNull(data.actorEmail),
    action: textOrNull(data.action) || 'unknown',
    entity: textOrNull(data.entity) || 'unknown',
    entity_id: textOrNull(data.entityId) || id,
    detail: jsonSafe(data.detail || {}),
    created_at: timestampOrNull(data.createdAt) || new Date().toISOString(),
  };
  if (collection === '_system') return {
    ...common,
    version: Number(data.version || 1),
    seeded_at: timestampOrNull(data.seededAt),
    record_counts: jsonSafe(data.recordCounts || {}),
  };
  throw new Error(`Unsupported relational collection: ${collection}`);
}

function legacyCoreData(collection, row, classId = null) {
  const extra = row.data_tambahan || {};
  if (collection === 'members') return {
    ...extra,
    fullName: row.nama,
    ...(row.email ? { email: row.email } : {}),
    ...(row.no_telepon ? { phone: row.no_telepon } : {}),
    ...(row.nis ? { nis: row.nis } : {}),
    ...(row.bidang ? { subject: row.bidang } : {}),
    ...(row.auth_uid ? { authUid: row.auth_uid } : {}),
    role: row.role,
    status: row.status,
    ...(row.tanggal_daftar ? { createdAt: row.tanggal_daftar } : {}),
    ...(classId ? { classId } : {}),
  };
  if (collection === 'classes') return {
    ...extra,
    name: row.nama_kelas,
    ...(row.tingkat ? { grade: row.tingkat } : {}),
    ...(row.tahun_ajaran ? { academicYear: row.tahun_ajaran } : {}),
    ...(row.wali_kelas_id ? { homeroomTeacherId: row.wali_kelas_id } : { homeroomTeacherId: '' }),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'subjects') return {
    ...extra,
    name: row.nama_mapel,
    ...(row.kode ? { code: row.kode } : {}),
    ...(row.deskripsi ? { description: row.deskripsi } : {}),
    ...(row.tingkat ? { grade: row.tingkat } : {}),
    ...(row.guru_id ? { teacherId: row.guru_id } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.tahun_ajaran ? { academicYear: row.tahun_ajaran } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'schedules') return {
    ...extra,
    classId: row.kelas_id,
    subjectId: row.mapel_id,
    teacherId: row.guru_id,
    dayOfWeek: row.hari,
    startTime: String(row.waktu_mulai).slice(0, 5),
    endTime: String(row.waktu_selesai).slice(0, 5),
    ...(row.lokasi ? { location: row.lokasi } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.tahun_ajaran ? { academicYear: row.tahun_ajaran } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'assignments') return {
    ...extra,
    title: row.judul_tugas,
    ...(row.deskripsi ? { description: row.deskripsi } : {}),
    ...(row.jenis ? { type: row.jenis } : {}),
    ...(row.tanggal_mulai ? { startsAt: row.tanggal_mulai } : {}),
    ...(row.tanggal_deadline ? { dueAt: row.tanggal_deadline } : {}),
    classId: row.kelas_id,
    subjectId: row.mapel_id,
    teacherId: row.guru_id,
    maxScore: Number(row.nilai_maksimal),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.tahun_ajaran ? { academicYear: row.tahun_ajaran } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'grades') return {
    ...extra,
    ...(row.tugas_id ? { taskId: row.tugas_id } : {}),
    studentId: row.siswa_id,
    ...(row.kelas_id ? { classId: row.kelas_id } : {}),
    subjectId: row.mapel_id,
    ...(row.nama_penilaian ? { assessmentName: row.nama_penilaian } : {}),
    score: Number(row.skor),
    maxScore: Number(row.skor_maksimal),
    ...(row.tanggal_nilai ? { date: row.tanggal_nilai } : {}),
    ...(row.catatan ? { note: row.catatan } : {}),
    ...(row.semester ? { semester: row.semester } : {}),
    ...(row.tahun_ajaran ? { academicYear: row.tahun_ajaran } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'attendance') return {
    ...extra,
    memberType: row.guru_id ? 'teacher' : 'student',
    ...(row.siswa_id ? { studentId: row.siswa_id } : {}),
    ...(row.guru_id ? { teacherId: row.guru_id } : {}),
    ...(row.kelas_id ? { classId: row.kelas_id } : {}),
    ...(row.jadwal_id ? { scheduleId: row.jadwal_id } : {}),
    date: row.tanggal,
    status: row.status_kehadiran,
    ...(row.keterangan ? { note: row.keterangan } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
    ...(row.updated_by ? { updatedBy: row.updated_by } : {}),
  };
  if (collection === 'payments') return {
    ...extra,
    studentId: row.siswa_id,
    ...(row.kelas_id ? { classId: row.kelas_id } : {}),
    ...(row.jenis_pembayaran ? { type: row.jenis_pembayaran } : {}),
    amount: Number(row.jumlah),
    ...(row.tanggal_bayar ? { paidAt: row.tanggal_bayar } : {}),
    ...(row.bukti_bayar ? { proof: row.bukti_bayar } : {}),
    status: row.status,
    ...(row.recorded_by ? { recordedBy: row.recorded_by } : {}),
    ...(row.catatan ? { note: row.catatan } : {}),
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'events') return {
    ...extra,
    title: row.title,
    type: row.event_type,
    ...(row.location ? { location: row.location } : {}),
    ...(row.description ? { description: row.description } : {}),
    classId: row.class_id || '',
    startsAt: row.starts_at,
    ...(row.ends_at ? { endsAt: row.ends_at } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'uniforms') return {
    ...extra,
    name: row.name,
    day: row.day,
    ...(row.description ? { description: row.description } : {}),
    ...(row.notes ? { notes: row.notes } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'duties') return {
    ...extra,
    classId: row.class_id || '',
    dayOfWeek: row.day_of_week,
    studentNames: row.student_names,
    ...(row.notes ? { notes: row.notes } : {}),
    status: row.status,
    ...(row.created_at ? { createdAt: row.created_at } : {}),
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
  if (collection === 'auditLogs') return {
    ...extra,
    ...(row.actor_uid ? { actorUid: row.actor_uid } : {}),
    ...(row.actor_email ? { actorEmail: row.actor_email } : {}),
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id,
    detail: row.detail || {},
    createdAt: row.created_at,
  };
  if (collection === '_system') return {
    ...extra,
    version: Number(row.version),
    ...(row.seeded_at ? { seededAt: row.seeded_at } : {}),
    recordCounts: row.record_counts || {},
  };
  throw new Error(`Unsupported relational collection: ${collection}`);
}

async function relationalRecords(schoolId, collection, ids = null) {
  let query = supabase.from(coreTables[collection]).select('*').eq('school_id', schoolId).order('id', { ascending: true });
  if (ids) query = query.in('id', ids);
  const rows = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query.range(from, from + pageSize - 1);
    throwIfError(error);
    rows.push(...(data || []));
    if (!data || data.length < pageSize || ids) break;
  }

  let memberships = new Map();
  if (collection === 'members' && rows.length) {
    const { data, error } = await supabase.from('pengguna_kelas')
      .select('pengguna_id,kelas_id,is_primary,peran')
      .eq('school_id', schoolId)
      .eq('is_primary', true)
      .order('tahun_ajaran', { ascending: false });
    throwIfError(error);
    for (const row of data || []) {
      if (!memberships.has(row.pengguna_id)) memberships.set(row.pengguna_id, row.kelas_id);
    }
  }
  return rows.map((row) => ({ id: row.id, data: legacyCoreData(collection, row, memberships.get(row.id) || null) }));
}

async function syncCoreRelations(schoolId, collection, records) {
  if (!records.length) return;
  if (collection === 'members') {
    const ids = records.map(({ id }) => id);
    const { error: updateError } = await supabase.from('pengguna_kelas').update({ is_primary: false })
      .eq('school_id', schoolId).in('pengguna_id', ids).eq('is_primary', true);
    throwIfError(updateError);
    const classIds = [...new Set(records.map(({ data }) => textOrNull(data.classId)).filter(Boolean))];
    const classYears = new Map();
    if (classIds.length) {
      const { data, error } = await supabase.from('kelas').select('id,tahun_ajaran')
        .eq('school_id', schoolId).in('id', classIds);
      throwIfError(error);
      for (const row of data || []) classYears.set(row.id, row.tahun_ajaran || '');
    }
    const memberships = records.flatMap(({ id, data }) => data.role === 'student' && textOrNull(data.classId) ? [{
      school_id: schoolId,
      pengguna_id: id,
      kelas_id: data.classId,
      tahun_ajaran: textOrNull(data.academicYear) || classYears.get(data.classId) || '',
      peran: 'siswa',
      is_primary: true,
    }] : []);
    if (memberships.length) {
      const { error } = await supabase.from('pengguna_kelas').upsert(memberships, {
        onConflict: 'school_id,pengguna_id,kelas_id,tahun_ajaran',
      });
      throwIfError(error);
    }
    return;
  }
  if (collection === 'classes') {
    const ids = records.map(({ id }) => id);
    const { error: deleteError } = await supabase.from('pengguna_kelas').delete()
      .eq('school_id', schoolId).in('kelas_id', ids).eq('peran', 'wali_kelas');
    throwIfError(deleteError);
    const memberships = records.flatMap(({ id, data }) => data.homeroomTeacherId ? [{
      school_id: schoolId,
      pengguna_id: data.homeroomTeacherId,
      kelas_id: id,
      tahun_ajaran: textOrNull(data.academicYear) || '',
      peran: 'wali_kelas',
      is_primary: false,
    }] : []);
    if (memberships.length) {
      const { error } = await supabase.from('pengguna_kelas').upsert(memberships, {
        onConflict: 'school_id,pengguna_id,kelas_id,tahun_ajaran',
      });
      throwIfError(error);
    }
    return;
  }
  if (['schedules', 'assignments', 'grades'].includes(collection)) {
    const relationships = records.flatMap(({ data }) => data.classId && data.subjectId ? [{
      school_id: schoolId,
      kelas_id: data.classId,
      mapel_id: data.subjectId,
      tahun_ajaran: textOrNull(data.academicYear) || '',
    }] : []);
    if (relationships.length) {
      const { error } = await supabase.from('kelas_mata_pelajaran').upsert(relationships, {
        onConflict: 'school_id,kelas_id,mapel_id,tahun_ajaran',
        ignoreDuplicates: true,
      });
      throwIfError(error);
    }
  }
}

async function writeCoreRecords(schoolId, collection, records, { ignoreDuplicates = false, insertOnly = false, syncRelations = true } = {}) {
  if (!records.length) return;
  const table = coreTables[collection];
  const rows = records.map(({ id, data }) => coreDbRow(collection, schoolId, id, data));
  const { error } = insertOnly
    ? await supabase.from(table).insert(rows)
    : await supabase.from(table).upsert(rows, {
      onConflict: 'school_id,id',
      ...(ignoreDuplicates ? { ignoreDuplicates: true } : {}),
    });
  throwIfError(error);
  if (syncRelations) await syncCoreRelations(schoolId, collection, records);
}

async function deleteCoreRecords(schoolId, collection, ids) {
  if (!ids.length) return;
  const { error } = await supabase.from(coreTables[collection]).delete()
    .eq('school_id', schoolId).in('id', ids);
  throwIfError(error);
}

class RecordDocumentReference {
  constructor(schoolId, collection, id = randomUUID()) {
    if (!hasRelationalTable(collection)) throw new Error(`Unsupported relational school data collection: ${collection}`);
    this.schoolId = schoolId;
    this.collectionName = collection;
    this.id = id;
    this.kind = 'record';
  }

  async get() {
    const records = await relationalRecords(this.schoolId, this.collectionName, [this.id]);
    const record = records.find((item) => item.id === this.id);
    return new DocumentSnapshot(this.id, record?.data ?? null);
  }

  async set(value, options = {}) {
    let next = jsonSafe(value);
    if (options.merge) {
      const current = await this.get();
      next = { ...(current.data() || {}), ...next };
    }
    await writeCoreRecords(this.schoolId, this.collectionName, [{ id: this.id, data: next }]);
  }

  async create(value) {
    await writeCoreRecords(this.schoolId, this.collectionName, [{ id: this.id, data: jsonSafe(value) }], { insertOnly: true });
  }

  async update(value) {
    const current = await this.get();
    if (!current.exists) throw new Error(`Record ${this.id} does not exist.`);
    await this.set(value, { merge: true });
  }

  async delete() {
    await deleteCoreRecords(this.schoolId, this.collectionName, [this.id]);
  }
}

class RecordCollectionReference {
  constructor(schoolId, collection) {
    if (!hasRelationalTable(collection)) throw new Error(`Unsupported relational school data collection: ${collection}`);
    this.schoolId = schoolId;
    this.collectionName = collection;
    this.filters = [];
    this.sorts = [];
    this.rowLimit = null;
  }

  doc(id) {
    return new RecordDocumentReference(this.schoolId, this.collectionName, id || randomUUID());
  }

  async add(value) {
    const ref = this.doc();
    await ref.create(value);
    return ref;
  }

  where(field, operator, value) {
    if (!['==', '!=', '>', '>=', '<', '<='].includes(operator)) {
      throw new Error(`Unsupported filter operator: ${operator}`);
    }
    const query = this.copy();
    query.filters.push({ field, operator, value });
    return query;
  }

  orderBy(field, direction = 'asc') {
    const query = this.copy();
    query.sorts.push({ field, direction: direction === 'desc' ? 'desc' : 'asc' });
    return query;
  }

  limit(value) {
    const query = this.copy();
    query.rowLimit = Math.max(0, Number(value) || 0);
    return query;
  }

  copy() {
    const query = new RecordCollectionReference(this.schoolId, this.collectionName);
    query.filters = [...this.filters];
    query.sorts = [...this.sorts];
    query.rowLimit = this.rowLimit;
    return query;
  }

  async get() {
    let records = await relationalRecords(this.schoolId, this.collectionName);
    records = records.filter((record) => this.filters.every(({ field, operator, value }) => {
      const result = compare(record.data?.[field], value);
      if (operator === '==') return result === 0;
      if (operator === '!=') return result !== 0;
      if (operator === '>') return result > 0;
      if (operator === '>=') return result >= 0;
      if (operator === '<') return result < 0;
      return result <= 0;
    }));

    for (const { field, direction } of [...this.sorts].reverse()) {
      records.sort((left, right) => compare(left.data?.[field], right.data?.[field]) * (direction === 'desc' ? -1 : 1));
    }
    if (this.rowLimit !== null) records = records.slice(0, this.rowLimit);
    return new QuerySnapshot(records.map((record) => new DocumentSnapshot(record.id, record.data)));
  }
}

class WriteBatch {
  constructor() {
    this.operations = [];
  }

  set(ref, value, options = {}) {
    this.operations.push({ kind: 'set', ref, value, merge: Boolean(options.merge) });
    return this;
  }

  create(ref, value) {
    this.operations.push({ kind: 'create', ref, value });
    return this;
  }

  delete(ref) {
    this.operations.push({ kind: 'delete', ref });
    return this;
  }

  async commit() {
    const schoolOps = this.operations.filter(({ ref }) => ref.kind === 'school');
    for (const operation of schoolOps) {
      if (operation.kind === 'delete') throw new Error('School records cannot be deleted through a batch.');
      if (operation.kind === 'create') {
        const { error } = await supabase.from('schools').insert({ id: operation.ref.id, data: jsonSafe(operation.value) });
        throwIfError(error);
      } else {
        await operation.ref.set(operation.value, { merge: operation.merge });
      }
    }

    const groups = new Map();
    for (const operation of this.operations.filter(({ ref }) => ref.kind === 'record')) {
      const key = `${operation.ref.schoolId}\u0000${operation.ref.collectionName}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(operation);
    }

    const relationsToSync = new Map();
    for (const operations of groups.values()) {
      const first = operations[0].ref;
      const ids = [...new Set(operations.map(({ ref }) => ref.id))];
      const needsExisting = operations.some((operation) => operation.kind === 'set' && operation.merge);
      const existing = new Map();
      if (needsExisting) {
        const rows = await relationalRecords(first.schoolId, first.collectionName, ids);
        for (const row of rows) existing.set(row.id, row.data || {});
      }

      const creates = operations.filter((operation) => operation.kind === 'create');
      if (creates.length) {
        await writeCoreRecords(first.schoolId, first.collectionName, creates.map(({ ref, value }) => ({
          id: ref.id,
          data: value,
        })), { ignoreDuplicates: true, syncRelations: false });
      }

      const sets = operations.filter((operation) => operation.kind === 'set');
      if (sets.length) {
        await writeCoreRecords(first.schoolId, first.collectionName, sets.map(({ ref, value, merge }) => ({
          id: ref.id,
          data: merge ? { ...(existing.get(ref.id) || {}), ...jsonSafe(value) } : jsonSafe(value),
        })), { syncRelations: false });
      }

      const deletes = operations.filter((operation) => operation.kind === 'delete');
      if (deletes.length) {
        await deleteCoreRecords(first.schoolId, first.collectionName, deletes.map(({ ref }) => ref.id));
      }
      relationsToSync.set(`${first.schoolId}\u0000${first.collectionName}`, {
        schoolId: first.schoolId,
        collection: first.collectionName,
        ids,
      });
    }
    for (const { schoolId, collection, ids } of relationsToSync.values()) {
      const records = await relationalRecords(schoolId, collection, ids);
      await syncCoreRelations(schoolId, collection, records);
    }
    return [];
  }
}

class Database {
  collection(name) {
    if (name !== 'schools') throw new Error(`Unsupported top-level collection: ${name}`);
    return { doc: (id) => new SchoolDocumentReference(id) };
  }

  batch() {
    return new WriteBatch();
  }

  async healthCheck() {
    const { error } = await supabase.from('schools').select('id').limit(1);
    throwIfError(error);
    for (const table of new Set(Object.values(coreTables))) {
      const { error: schemaError } = await supabase.from(table).select('id').limit(1);
      throwIfError(schemaError);
    }
    return true;
  }
}

export const db = new Database();
export const FieldValue = { serverTimestamp: () => new Date() };
