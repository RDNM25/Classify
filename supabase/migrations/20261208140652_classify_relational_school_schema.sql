-- Core school data in a relational schema. Keep schools/school_records in place
-- for tenant settings and app resources that are not represented in the ERD.
-- Passwords remain in Firebase Authentication; only the provider UID is stored here.

create table public.pengguna (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  auth_uid text,
  nama text not null,
  email text,
  no_telepon text,
  nis text,
  bidang text,
  role text not null,
  status text not null default 'active',
  tanggal_daftar timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  unique (auth_uid)
);

create table public.kelas (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  nama_kelas text not null,
  tingkat text,
  tahun_ajaran text,
  wali_kelas_id text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, wali_kelas_id)
    references public.pengguna(school_id, id) on delete restrict
);

create table public.mata_pelajaran (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  nama_mapel text not null,
  kode text,
  deskripsi text,
  tingkat text,
  guru_id text,
  semester text,
  tahun_ajaran text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, guru_id)
    references public.pengguna(school_id, id) on delete restrict
);

-- One user may belong to several classes, and a class may have many users.
create table public.pengguna_kelas (
  school_id text not null references public.schools(id) on delete cascade,
  pengguna_id text not null,
  kelas_id text not null,
  tahun_ajaran text not null default '',
  peran text not null default 'siswa',
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (school_id, pengguna_id, kelas_id, tahun_ajaran),
  foreign key (school_id, pengguna_id)
    references public.pengguna(school_id, id) on delete restrict,
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict
);

-- One class has many subjects and a subject may be taught in several classes.
create table public.kelas_mata_pelajaran (
  school_id text not null references public.schools(id) on delete cascade,
  kelas_id text not null,
  mapel_id text not null,
  tahun_ajaran text not null default '',
  primary key (school_id, kelas_id, mapel_id, tahun_ajaran),
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, mapel_id)
    references public.mata_pelajaran(school_id, id) on delete restrict
);

create table public.jadwal (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  kelas_id text not null,
  mapel_id text not null,
  guru_id text not null,
  hari text not null,
  waktu_mulai time not null,
  waktu_selesai time not null,
  lokasi text,
  semester text,
  tahun_ajaran text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  check (waktu_selesai > waktu_mulai),
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, mapel_id)
    references public.mata_pelajaran(school_id, id) on delete restrict,
  foreign key (school_id, guru_id)
    references public.pengguna(school_id, id) on delete restrict
);

create table public.tugas (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  judul_tugas text not null,
  deskripsi text,
  jenis text,
  tanggal_mulai timestamptz,
  tanggal_deadline timestamptz,
  kelas_id text not null,
  mapel_id text not null,
  guru_id text not null,
  nilai_maksimal numeric(8,2) not null default 100,
  semester text,
  tahun_ajaran text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  unique (school_id, id, mapel_id),
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, mapel_id)
    references public.mata_pelajaran(school_id, id) on delete restrict,
  foreign key (school_id, guru_id)
    references public.pengguna(school_id, id) on delete restrict
);

create table public.nilai (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  tugas_id text,
  siswa_id text not null,
  kelas_id text,
  mapel_id text not null,
  nama_penilaian text,
  skor numeric(8,2) not null,
  skor_maksimal numeric(8,2) not null default 100,
  tanggal_nilai timestamptz,
  catatan text,
  semester text,
  tahun_ajaran text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, tugas_id, mapel_id)
    references public.tugas(school_id, id, mapel_id) on delete restrict,
  foreign key (school_id, siswa_id)
    references public.pengguna(school_id, id) on delete restrict,
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, mapel_id)
    references public.mata_pelajaran(school_id, id) on delete restrict
);

create table public.kehadiran (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  siswa_id text not null,
  kelas_id text,
  jadwal_id text,
  tanggal date not null,
  status_kehadiran text not null,
  keterangan text,
  updated_at timestamptz,
  updated_by text,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, siswa_id)
    references public.pengguna(school_id, id) on delete restrict,
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, jadwal_id)
    references public.jadwal(school_id, id) on delete restrict
);

create table public.pembayaran (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  siswa_id text not null,
  kelas_id text,
  jenis_pembayaran text,
  jumlah numeric(12,2) not null check (jumlah >= 0),
  tanggal_bayar timestamptz,
  bukti_bayar text,
  status text not null default 'menunggu',
  recorded_by text,
  catatan text,
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, siswa_id)
    references public.pengguna(school_id, id) on delete restrict,
  foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete restrict
);

create index pengguna_school_role_name_idx on public.pengguna(school_id, role, nama);
create index pengguna_school_nis_idx on public.pengguna(school_id, nis);
create index kelas_school_name_idx on public.kelas(school_id, nama_kelas);
create index kelas_wali_kelas_idx on public.kelas(school_id, wali_kelas_id);
create index mapel_school_name_idx on public.mata_pelajaran(school_id, nama_mapel);
create index mapel_guru_idx on public.mata_pelajaran(school_id, guru_id);
create index pengguna_kelas_kelas_idx on public.pengguna_kelas(school_id, kelas_id, tahun_ajaran);
create index kelas_mapel_mapel_idx on public.kelas_mata_pelajaran(school_id, mapel_id, tahun_ajaran);
create index jadwal_kelas_idx on public.jadwal(school_id, kelas_id);
create index jadwal_mapel_idx on public.jadwal(school_id, mapel_id);
create index jadwal_guru_idx on public.jadwal(school_id, guru_id);
create index tugas_kelas_idx on public.tugas(school_id, kelas_id);
create index tugas_mapel_idx on public.tugas(school_id, mapel_id);
create index tugas_guru_idx on public.tugas(school_id, guru_id);
create index tugas_deadline_idx on public.tugas(school_id, tanggal_deadline);
create index nilai_siswa_idx on public.nilai(school_id, siswa_id);
create index nilai_kelas_idx on public.nilai(school_id, kelas_id);
create index nilai_mapel_idx on public.nilai(school_id, mapel_id);
create index nilai_tugas_idx on public.nilai(school_id, tugas_id);
create index kehadiran_siswa_tanggal_idx on public.kehadiran(school_id, siswa_id, tanggal desc);
create index kehadiran_kelas_tanggal_idx on public.kehadiran(school_id, kelas_id, tanggal desc);
create index kehadiran_jadwal_idx on public.kehadiran(school_id, jadwal_id);
create index pembayaran_siswa_tanggal_idx on public.pembayaran(school_id, siswa_id, tanggal_bayar desc);
create index pembayaran_kelas_idx on public.pembayaran(school_id, kelas_id);

alter table public.pengguna enable row level security;
alter table public.kelas enable row level security;
alter table public.mata_pelajaran enable row level security;
alter table public.pengguna_kelas enable row level security;
alter table public.kelas_mata_pelajaran enable row level security;
alter table public.jadwal enable row level security;
alter table public.tugas enable row level security;
alter table public.nilai enable row level security;
alter table public.kehadiran enable row level security;
alter table public.pembayaran enable row level security;

revoke all on public.pengguna, public.kelas, public.mata_pelajaran,
  public.pengguna_kelas, public.kelas_mata_pelajaran, public.jadwal,
  public.tugas, public.nilai, public.kehadiran, public.pembayaran
  from anon, authenticated;
grant all on public.pengguna, public.kelas, public.mata_pelajaran,
  public.pengguna_kelas, public.kelas_mata_pelajaran, public.jadwal,
  public.tugas, public.nilai, public.kehadiran, public.pembayaran
  to service_role;

-- Move the current school_records documents into normalized tables. The old
-- documents remain intact as a rollback copy while the app reads these tables.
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
  role = excluded.role, status = excluded.status, tanggal_daftar = excluded.tanggal_daftar,
  data_tambahan = excluded.data_tambahan;

insert into public.kelas (
  school_id, id, nama_kelas, tingkat, tahun_ajaran, wali_kelas_id, status,
  created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'name', id), nullif(data->>'grade', ''),
  nullif(data->>'academicYear', ''), nullif(data->>'homeroomTeacherId', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['name','grade','academicYear','homeroomTeacherId','status','createdAt','updatedAt']::text[]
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
  nama_mapel = excluded.nama_mapel, kode = excluded.kode, deskripsi = excluded.deskripsi,
  tingkat = excluded.tingkat, guru_id = excluded.guru_id, semester = excluded.semester,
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
  kelas_id = excluded.kelas_id, mapel_id = excluded.mapel_id, guru_id = excluded.guru_id,
  hari = excluded.hari, waktu_mulai = excluded.waktu_mulai, waktu_selesai = excluded.waktu_selesai,
  lokasi = excluded.lokasi, semester = excluded.semester, tahun_ajaran = excluded.tahun_ajaran,
  status = excluded.status, created_at = excluded.created_at, updated_at = excluded.updated_at,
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
  judul_tugas = excluded.judul_tugas, deskripsi = excluded.deskripsi, jenis = excluded.jenis,
  tanggal_mulai = excluded.tanggal_mulai, tanggal_deadline = excluded.tanggal_deadline,
  kelas_id = excluded.kelas_id, mapel_id = excluded.mapel_id, guru_id = excluded.guru_id,
  nilai_maksimal = excluded.nilai_maksimal, semester = excluded.semester,
  tahun_ajaran = excluded.tahun_ajaran, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.nilai (
  school_id, id, siswa_id, kelas_id, mapel_id, nama_penilaian, skor, skor_maksimal,
  tanggal_nilai, catatan, semester, tahun_ajaran, status, created_at, updated_at,
  data_tambahan
)
select school_id, id, data->>'studentId', nullif(data->>'classId', ''), data->>'subjectId',
  nullif(data->>'assessmentName', ''), coalesce(nullif(data->>'score', '')::numeric, 0),
  coalesce(nullif(data->>'maxScore', '')::numeric, 100),
  nullif(data->>'date', '')::timestamptz, nullif(data->>'note', ''),
  nullif(data->>'semester', ''), nullif(data->>'academicYear', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['studentId','classId','subjectId','assessmentName','score','maxScore','date','note','semester','academicYear','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'grades'
on conflict (school_id, id) do update set
  siswa_id = excluded.siswa_id, kelas_id = excluded.kelas_id, mapel_id = excluded.mapel_id,
  nama_penilaian = excluded.nama_penilaian, skor = excluded.skor,
  skor_maksimal = excluded.skor_maksimal, tanggal_nilai = excluded.tanggal_nilai,
  catatan = excluded.catatan, semester = excluded.semester, tahun_ajaran = excluded.tahun_ajaran,
  status = excluded.status, created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.kehadiran (
  school_id, id, siswa_id, kelas_id, jadwal_id, tanggal, status_kehadiran,
  keterangan, updated_at, updated_by, data_tambahan
)
select school_id, id, data->>'studentId', nullif(data->>'classId', ''),
  nullif(data->>'scheduleId', ''), (data->>'date')::date,
  coalesce(data->>'status', 'belum dicatat'), nullif(data->>'note', ''),
  nullif(data->>'updatedAt', '')::timestamptz, nullif(data->>'updatedBy', ''),
  data - array['studentId','classId','scheduleId','date','status','note','updatedAt','updatedBy']::text[]
from public.school_records where collection = 'attendance'
on conflict (school_id, id) do update set
  siswa_id = excluded.siswa_id, kelas_id = excluded.kelas_id, jadwal_id = excluded.jadwal_id,
  tanggal = excluded.tanggal, status_kehadiran = excluded.status_kehadiran,
  keterangan = excluded.keterangan, updated_at = excluded.updated_at,
  updated_by = excluded.updated_by, data_tambahan = excluded.data_tambahan;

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
  data - array['studentId','classId','type','amount','paidAt','proof','proofUrl','status','recordedBy','note','createdAt','updatedAt']::text[]
from public.school_records where collection = 'payments'
on conflict (school_id, id) do update set
  siswa_id = excluded.siswa_id, kelas_id = excluded.kelas_id,
  jenis_pembayaran = excluded.jenis_pembayaran, jumlah = excluded.jumlah,
  tanggal_bayar = excluded.tanggal_bayar, bukti_bayar = excluded.bukti_bayar,
  status = excluded.status, recorded_by = excluded.recorded_by, catatan = excluded.catatan,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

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
select distinct x.school_id, x.kelas_id, x.mapel_id, coalesce(nullif(x.tahun_ajaran, ''), c.tahun_ajaran, '')
from (
  select school_id, data->>'classId' as kelas_id, data->>'subjectId' as mapel_id, data->>'academicYear' as tahun_ajaran
    from public.school_records where collection in ('schedules','assignments','grades')
) x
join public.kelas c on c.school_id = x.school_id and c.id = x.kelas_id
join public.mata_pelajaran m on m.school_id = x.school_id and m.id = x.mapel_id
where nullif(x.kelas_id, '') is not null and nullif(x.mapel_id, '') is not null
on conflict (school_id, kelas_id, mapel_id, tahun_ajaran) do nothing;
