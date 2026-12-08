begin;

-- Reconcile the latest legacy records one final time, then remove the generic
-- document store. The application is deployed to use only the typed tables.
do $$
begin
  if exists (
    select 1 from public.school_records
    where collection not in (
      'members', 'classes', 'subjects', 'schedules', 'assignments', 'grades',
      'attendance', 'payments', 'events', 'uniforms', 'duties', 'auditLogs', '_system'
    )
  ) then
    raise exception 'school_records contains a collection without a relational table';
  end if;
end;
$$;

insert into public.pengguna (
  school_id, id, auth_uid, nama, email, no_telepon, nis, bidang, role, status,
  tanggal_daftar, data_tambahan
)
select school_id, id, nullif(data->>'authUid', ''), coalesce(data->>'fullName', id),
  nullif(data->>'email', ''), nullif(data->>'phone', ''), nullif(data->>'nis', ''),
  nullif(data->>'subject', ''), coalesce(data->>'role', 'student'),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  data - array['authUid','fullName','email','phone','nis','subject','role','status','createdAt','classId']::text[]
from public.school_records where collection = 'members'
on conflict (school_id, id) do update set
  auth_uid = excluded.auth_uid, nama = excluded.nama, email = excluded.email,
  no_telepon = excluded.no_telepon, nis = excluded.nis, bidang = excluded.bidang,
  role = excluded.role, status = excluded.status,
  tanggal_daftar = excluded.tanggal_daftar, data_tambahan = excluded.data_tambahan;

insert into public.kelas (
  school_id, id, nama_kelas, tingkat, tahun_ajaran, wali_kelas_id, status,
  created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'name', id), nullif(data->>'grade', ''),
  nullif(data->>'academicYear', ''), nullif(data->>'homeroomTeacherId', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['name','grade','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'classes'
on conflict (school_id, id) do update set
  nama_kelas = excluded.nama_kelas, tingkat = excluded.tingkat,
  tahun_ajaran = excluded.tahun_ajaran, wali_kelas_id = excluded.wali_kelas_id,
  status = excluded.status, created_at = excluded.created_at,
  updated_at = excluded.updated_at, data_tambahan = excluded.data_tambahan;

insert into public.mata_pelajaran (
  school_id, id, nama_mapel, kode, deskripsi, tingkat, guru_id, semester,
  tahun_ajaran, status, created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'name', id), nullif(data->>'code', ''),
  nullif(data->>'description', ''), nullif(data->>'grade', ''),
  nullif(data->>'teacherId', ''), nullif(data->>'semester', ''),
  nullif(data->>'academicYear', ''), coalesce(data->>'status', 'active'),
  nullif(data->>'createdAt', '')::timestamptz, nullif(data->>'updatedAt', '')::timestamptz,
  data - array['name','code','description','grade','teacherId','semester','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'subjects'
on conflict (school_id, id) do update set
  nama_mapel = excluded.nama_mapel, kode = excluded.kode,
  deskripsi = excluded.deskripsi, tingkat = excluded.tingkat,
  guru_id = excluded.guru_id, semester = excluded.semester,
  tahun_ajaran = excluded.tahun_ajaran, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.jadwal (
  school_id, id, kelas_id, mapel_id, guru_id, hari, waktu_mulai, waktu_selesai,
  lokasi, semester, tahun_ajaran, status, created_at, updated_at, data_tambahan
)
select school_id, id, data->>'classId', data->>'subjectId', data->>'teacherId',
  data->>'dayOfWeek', (data->>'startTime')::time, (data->>'endTime')::time,
  nullif(data->>'location', ''), nullif(data->>'semester', ''),
  nullif(data->>'academicYear', ''), coalesce(data->>'status', 'active'),
  nullif(data->>'createdAt', '')::timestamptz, nullif(data->>'updatedAt', '')::timestamptz,
  data - array['classId','subjectId','teacherId','dayOfWeek','startTime','endTime','location','semester','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'schedules'
on conflict (school_id, id) do update set
  kelas_id = excluded.kelas_id, mapel_id = excluded.mapel_id,
  guru_id = excluded.guru_id, hari = excluded.hari,
  waktu_mulai = excluded.waktu_mulai, waktu_selesai = excluded.waktu_selesai,
  lokasi = excluded.lokasi, semester = excluded.semester,
  tahun_ajaran = excluded.tahun_ajaran, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.tugas (
  school_id, id, judul_tugas, deskripsi, jenis, tanggal_mulai, tanggal_deadline,
  kelas_id, mapel_id, guru_id, nilai_maksimal, semester, tahun_ajaran, status,
  created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'title', id), nullif(data->>'description', ''),
  nullif(data->>'type', ''), nullif(data->>'startsAt', '')::timestamptz,
  nullif(data->>'dueAt', '')::timestamptz, data->>'classId', data->>'subjectId',
  data->>'teacherId', coalesce(nullif(data->>'maxScore', '')::numeric, 100),
  nullif(data->>'semester', ''), nullif(data->>'academicYear', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['title','description','type','startsAt','dueAt','classId','subjectId','teacherId','maxScore','semester','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'assignments'
on conflict (school_id, id) do update set
  judul_tugas = excluded.judul_tugas, deskripsi = excluded.deskripsi,
  jenis = excluded.jenis, tanggal_mulai = excluded.tanggal_mulai,
  tanggal_deadline = excluded.tanggal_deadline, kelas_id = excluded.kelas_id,
  mapel_id = excluded.mapel_id, guru_id = excluded.guru_id,
  nilai_maksimal = excluded.nilai_maksimal, semester = excluded.semester,
  tahun_ajaran = excluded.tahun_ajaran, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.nilai (
  school_id, id, tugas_id, siswa_id, kelas_id, mapel_id, nama_penilaian,
  skor, skor_maksimal, tanggal_nilai, catatan, semester, tahun_ajaran,
  status, created_at, updated_at, data_tambahan
)
select r.school_id, r.id,
  case when exists (
    select 1 from public.tugas t
    where t.school_id = r.school_id and t.id = r.data->>'taskId'
      and t.mapel_id = r.data->>'subjectId'
  ) then nullif(r.data->>'taskId', '') else null end,
  r.data->>'studentId', nullif(r.data->>'classId', ''), r.data->>'subjectId',
  nullif(r.data->>'assessmentName', ''), coalesce(nullif(r.data->>'score', '')::numeric, 0),
  coalesce(nullif(r.data->>'maxScore', '')::numeric, 100),
  nullif(r.data->>'date', '')::timestamptz, nullif(r.data->>'note', ''),
  nullif(r.data->>'semester', ''), nullif(r.data->>'academicYear', ''),
  coalesce(r.data->>'status', 'active'), nullif(r.data->>'createdAt', '')::timestamptz,
  nullif(r.data->>'updatedAt', '')::timestamptz,
  r.data - array['taskId','studentId','classId','subjectId','assessmentName','score','maxScore','date','note','semester','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records r where r.collection = 'grades'
on conflict (school_id, id) do update set
  tugas_id = excluded.tugas_id, siswa_id = excluded.siswa_id,
  kelas_id = excluded.kelas_id, mapel_id = excluded.mapel_id,
  nama_penilaian = excluded.nama_penilaian, skor = excluded.skor,
  skor_maksimal = excluded.skor_maksimal, tanggal_nilai = excluded.tanggal_nilai,
  catatan = excluded.catatan, semester = excluded.semester,
  tahun_ajaran = excluded.tahun_ajaran, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.kehadiran (
  school_id, id, siswa_id, kelas_id, jadwal_id, tanggal, status_kehadiran,
  keterangan, updated_at, updated_by, data_tambahan
)
select r.school_id, r.id, r.data->>'studentId', nullif(r.data->>'classId', ''),
  case when exists (
    select 1 from public.jadwal j
    where j.school_id = r.school_id and j.id = r.data->>'scheduleId'
  ) then nullif(r.data->>'scheduleId', '') else null end,
  (r.data->>'date')::date, coalesce(r.data->>'status', 'belum dicatat'),
  nullif(r.data->>'note', ''), nullif(r.data->>'updatedAt', '')::timestamptz,
  nullif(r.data->>'updatedBy', ''),
  r.data - array['studentId','classId','scheduleId','date','status','note','updatedAt','updatedBy']::text[]
from public.school_records r where r.collection = 'attendance'
on conflict (school_id, id) do update set
  siswa_id = excluded.siswa_id, kelas_id = excluded.kelas_id,
  jadwal_id = excluded.jadwal_id, tanggal = excluded.tanggal,
  status_kehadiran = excluded.status_kehadiran, keterangan = excluded.keterangan,
  updated_at = excluded.updated_at, updated_by = excluded.updated_by,
  data_tambahan = excluded.data_tambahan;

insert into public.pembayaran (
  school_id, id, siswa_id, kelas_id, jenis_pembayaran, jumlah, tanggal_bayar,
  bukti_bayar, status, recorded_by, catatan, created_at, updated_at, data_tambahan
)
select school_id, id, data->>'studentId', nullif(data->>'classId', ''),
  nullif(data->>'type', ''), coalesce(nullif(data->>'amount', '')::numeric, 0),
  coalesce(nullif(data->>'paidAt', '')::timestamptz, nullif(data->>'createdAt', '')::timestamptz),
  coalesce(nullif(data->>'proof', ''), nullif(data->>'proofUrl', '')),
  coalesce(data->>'status', 'menunggu'), nullif(data->>'recordedBy', ''),
  nullif(data->>'note', ''), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['studentId','classId','type','amount','paidAt','proof','status','recordedBy','note','createdAt','updatedAt']::text[]
from public.school_records where collection = 'payments'
on conflict (school_id, id) do update set
  siswa_id = excluded.siswa_id, kelas_id = excluded.kelas_id,
  jenis_pembayaran = excluded.jenis_pembayaran, jumlah = excluded.jumlah,
  tanggal_bayar = excluded.tanggal_bayar, bukti_bayar = excluded.bukti_bayar,
  status = excluded.status, recorded_by = excluded.recorded_by,
  catatan = excluded.catatan, created_at = excluded.created_at,
  updated_at = excluded.updated_at, data_tambahan = excluded.data_tambahan;

insert into public.agenda (
  school_id, id, title, event_type, location, description, class_id,
  starts_at, ends_at, status, created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'title', id),
  coalesce(data->>'type', 'Kegiatan sekolah'), nullif(data->>'location', ''),
  nullif(data->>'description', ''), nullif(data->>'classId', ''),
  (data->>'startsAt')::timestamptz, nullif(data->>'endsAt', '')::timestamptz,
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['title','type','location','description','classId','startsAt','endsAt','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'events'
on conflict (school_id, id) do update set
  title = excluded.title, event_type = excluded.event_type,
  location = excluded.location, description = excluded.description,
  class_id = excluded.class_id, starts_at = excluded.starts_at,
  ends_at = excluded.ends_at, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.seragam (
  school_id, id, name, day, description, notes, status, created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'name', id), coalesce(data->>'day', ''),
  nullif(data->>'description', ''), nullif(data->>'notes', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['name','day','description','notes','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'uniforms'
on conflict (school_id, id) do update set
  name = excluded.name, day = excluded.day,
  description = excluded.description, notes = excluded.notes,
  status = excluded.status, created_at = excluded.created_at,
  updated_at = excluded.updated_at, data_tambahan = excluded.data_tambahan;

insert into public.jadwal_piket (
  school_id, id, class_id, day_of_week, student_names, notes, status,
  created_at, updated_at, data_tambahan
)
select school_id, id, nullif(data->>'classId', ''), coalesce(data->>'dayOfWeek', ''),
  coalesce(data->>'studentNames', ''), nullif(data->>'notes', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['classId','dayOfWeek','studentNames','notes','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'duties'
on conflict (school_id, id) do update set
  class_id = excluded.class_id, day_of_week = excluded.day_of_week,
  student_names = excluded.student_names, notes = excluded.notes,
  status = excluded.status, created_at = excluded.created_at,
  updated_at = excluded.updated_at, data_tambahan = excluded.data_tambahan;

insert into public.audit_logs (
  school_id, id, actor_uid, actor_email, action, entity, entity_id,
  detail, created_at, data_tambahan
)
select school_id, id, nullif(data->>'actorUid', ''), nullif(data->>'actorEmail', ''),
  coalesce(data->>'action', 'unknown'), coalesce(data->>'entity', 'unknown'),
  coalesce(data->>'entityId', id), coalesce(data->'detail', '{}'::jsonb),
  coalesce(nullif(data->>'createdAt', '')::timestamptz, now()),
  data - array['actorUid','actorEmail','action','entity','entityId','detail','createdAt']::text[]
from public.school_records where collection = 'auditLogs'
on conflict (school_id, id) do update set
  actor_uid = excluded.actor_uid, actor_email = excluded.actor_email,
  action = excluded.action, entity = excluded.entity,
  entity_id = excluded.entity_id, detail = excluded.detail,
  created_at = excluded.created_at, data_tambahan = excluded.data_tambahan;

insert into public.school_seed_state (
  school_id, id, version, seeded_at, record_counts, data_tambahan
)
select school_id, id, coalesce(nullif(data->>'version', '')::integer, 1),
  nullif(data->>'seededAt', '')::timestamptz,
  coalesce(data->'recordCounts', '{}'::jsonb),
  data - array['version','seededAt','recordCounts']::text[]
from public.school_records where collection = '_system'
on conflict (school_id, id) do update set
  version = excluded.version, seeded_at = excluded.seeded_at,
  record_counts = excluded.record_counts, data_tambahan = excluded.data_tambahan;

update public.pengguna_kelas pk set is_primary = false
where pk.school_id in (select distinct school_id from public.school_records);

delete from public.pengguna_kelas pk
where pk.peran = 'wali_kelas'
  and pk.school_id in (select distinct school_id from public.school_records);

insert into public.pengguna_kelas (
  school_id, pengguna_id, kelas_id, tahun_ajaran, peran, is_primary
)
select m.school_id, m.id, c.id, coalesce(c.tahun_ajaran, ''), 'siswa', true
from public.school_records m
join public.kelas c on c.school_id = m.school_id and c.id = m.data->>'classId'
where m.collection = 'members' and m.data->>'role' = 'student'
  and nullif(m.data->>'classId', '') is not null
on conflict (school_id, pengguna_id, kelas_id, tahun_ajaran) do update set
  peran = excluded.peran, is_primary = excluded.is_primary;

insert into public.pengguna_kelas (
  school_id, pengguna_id, kelas_id, tahun_ajaran, peran, is_primary
)
select school_id, wali_kelas_id, id, coalesce(tahun_ajaran, ''), 'wali_kelas', false
from public.kelas where wali_kelas_id is not null
on conflict (school_id, pengguna_id, kelas_id, tahun_ajaran) do update set
  peran = excluded.peran, is_primary = excluded.is_primary;

insert into public.kelas_mata_pelajaran (school_id, kelas_id, mapel_id, tahun_ajaran)
select distinct x.school_id, x.kelas_id, x.mapel_id,
  coalesce(nullif(x.tahun_ajaran, ''), c.tahun_ajaran, '')
from (
  select school_id, data->>'classId' as kelas_id,
    data->>'subjectId' as mapel_id, data->>'academicYear' as tahun_ajaran
  from public.school_records where collection in ('schedules', 'assignments', 'grades')
) x
join public.kelas c on c.school_id = x.school_id and c.id = x.kelas_id
join public.mata_pelajaran m on m.school_id = x.school_id and m.id = x.mapel_id
where nullif(x.kelas_id, '') is not null and nullif(x.mapel_id, '') is not null
on conflict (school_id, kelas_id, mapel_id, tahun_ajaran) do nothing;

drop table public.school_records;

commit;
