with saved_attendance as (
  select
    workspace.user_id::text as auth_user_id,
    attendance.item,
    attendance.item->>'date' as attendance_date,
    attendance.item->>'className' as class_name,
    attendance.item->>'subject' as subject_name
  from public.classify_workspaces as workspace
  cross join lateral jsonb_array_elements(
    coalesce(workspace.state->'dailyAttendance', '[]'::jsonb)
  ) as attendance(item)
  where attendance.item->>'teacherId' = workspace.user_id::text
),
valid_entries as (
  select
    teacher.school_id,
    teacher.id as teacher_id,
    teacher.auth_uid as teacher_auth_uid,
    class.id as class_id,
    subject.id as subject_id,
    saved.attendance_date::date as attendance_date,
    status.student_id,
    status.app_status,
    coalesce(
      nullif(saved.item->>'submittedAt', '')::timestamptz,
      now()
    ) as submitted_at
  from saved_attendance as saved
  join public.pengguna as teacher
    on teacher.auth_uid = saved.auth_user_id
   and lower(teacher.role) in ('teacher', 'guru')
   and teacher.status = 'active'
  join public.kelas as class
    on class.school_id = teacher.school_id
   and class.nama_kelas = saved.class_name
   and class.status = 'active'
  join public.mata_pelajaran as subject
    on subject.school_id = teacher.school_id
   and subject.guru_id = teacher.id
   and lower(btrim(subject.nama_mapel)) = case lower(btrim(saved.subject_name))
     when 'mathematics' then 'matematika'
     when 'indonesian' then 'bahasa indonesia'
     when 'english' then 'bahasa inggris'
     when 'physics' then 'fisika'
     when 'economics' then 'ekonomi'
     when 'art' then 'seni budaya'
     when 'physical education' then 'pjok'
     else lower(btrim(saved.subject_name))
   end
   and subject.status = 'active'
  join public.kelas_mata_pelajaran as class_subject
    on class_subject.school_id = class.school_id
   and class_subject.kelas_id = class.id
   and class_subject.mapel_id = subject.id
  cross join lateral jsonb_each_text(
    coalesce(saved.item->'statuses', '{}'::jsonb)
  ) as status(student_id, app_status)
  where class.wali_kelas_id = teacher.id
     or subject.guru_id = teacher.id
),
authorized_entries as (
  select distinct
    entry.*,
    case entry.app_status
      when 'present' then 'hadir'
      when 'permission' then 'izin'
      when 'excused' then 'izin'
      when 'sick' then 'sakit'
      when 'absent' then 'alpa'
      when 'dispensation' then 'dispensasi'
    end as database_status
  from valid_entries as entry
  join public.pengguna as student
    on student.school_id = entry.school_id
   and student.id = entry.student_id
   and lower(student.role) in ('siswa', 'student')
   and student.status = 'active'
  join public.pengguna_kelas as membership
    on membership.school_id = student.school_id
   and membership.pengguna_id = student.id
   and membership.kelas_id = entry.class_id
   and membership.peran = 'siswa'
   and membership.is_primary
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where entry.app_status in ('present', 'permission', 'sick', 'absent', 'dispensation', 'excused')
)
insert into public.kehadiran (
  school_id,
  id,
  siswa_id,
  kelas_id,
  tanggal,
  status_kehadiran,
  updated_at,
  updated_by,
  data_tambahan
)
select
  entry.school_id,
  'classify-desktop-' || md5(
    entry.school_id || '|' || entry.class_id || '|' || entry.attendance_date::text || '|' || entry.student_id || '|' || entry.subject_id
  ),
  entry.student_id,
  entry.class_id,
  entry.attendance_date,
  entry.database_status,
  entry.submitted_at,
  entry.teacher_id,
  jsonb_build_object(
    'source', 'classify_desktop',
    'subject_id', entry.subject_id,
    'teacher_id', entry.teacher_id,
    'teacher_auth_uid', entry.teacher_auth_uid,
    'app_status', entry.app_status
  )
from authorized_entries as entry
on conflict (school_id, id) do update
set
  siswa_id = excluded.siswa_id,
  kelas_id = excluded.kelas_id,
  tanggal = excluded.tanggal,
  status_kehadiran = excluded.status_kehadiran,
  updated_at = excluded.updated_at,
  updated_by = excluded.updated_by,
  data_tambahan = excluded.data_tambahan;
