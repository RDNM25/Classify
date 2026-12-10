create or replace function public.classify_mobile_student_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  student_id text;
  student_school_id text;
  student_name text;
  student_email text;
  student_class_id text;
  class_name text;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select student.id, student.school_id, student.nama, student.email
  into student_id, student_school_id, student_name, student_email
  from public.pengguna as student
  where student.auth_uid = (select auth.uid())::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = 'P0001';
  end if;

  select class.id, class.nama_kelas
  into student_class_id, class_name
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_id
    and membership.peran = 'siswa'
    and membership.is_primary
  order by class.nama_kelas
  limit 1;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', student_id,
      'schoolId', student_school_id,
      'fullName', student_name,
      'email', student_email,
      'classId', coalesce(student_class_id, ''),
      'className', coalesce(class_name, '')
    ),
    'schedules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', schedule.id,
        'subject', subject.nama_mapel,
        'teacher', coalesce(teacher.nama, ''),
        'room', coalesce(schedule.lokasi, ''),
        'day', schedule.hari,
        'startTime', schedule.waktu_mulai,
        'endTime', schedule.waktu_selesai
      ) order by schedule.hari, schedule.waktu_mulai)
      from public.jadwal as schedule
      join public.mata_pelajaran as subject
        on subject.school_id = schedule.school_id
       and subject.id = schedule.mapel_id
       and subject.status = 'active'
      left join public.pengguna as teacher
        on teacher.school_id = schedule.school_id
       and teacher.id = schedule.guru_id
      where schedule.school_id = student_school_id
        and schedule.kelas_id = student_class_id
        and schedule.status = 'active'
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', assignment.id,
        'title', assignment.judul_tugas,
        'description', coalesce(assignment.deskripsi, ''),
        'kind', assignment.jenis,
        'subject', subject.nama_mapel,
        'teacher', coalesce(teacher.nama, ''),
        'maxScore', assignment.nilai_maksimal,
        'dueAt', assignment.tanggal_deadline
      ) order by assignment.tanggal_deadline nulls last, assignment.created_at desc)
      from public.tugas as assignment
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
       and subject.status = 'active'
      left join public.pengguna as teacher
        on teacher.school_id = assignment.school_id
       and teacher.id = assignment.guru_id
      where assignment.school_id = student_school_id
        and assignment.kelas_id = student_class_id
        and assignment.status = 'active'
    ), '[]'::jsonb),
    'extracurriculars', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', activity.id,
        'title', activity.title,
        'location', coalesce(activity.location, ''),
        'startsAt', activity.starts_at,
        'endsAt', activity.ends_at,
        'coach', coalesce(activity.data_tambahan->>'coach', activity.data_tambahan->>'pembina', '')
      ) order by activity.starts_at)
      from public.agenda as activity
      where activity.school_id = student_school_id
        and activity.status = 'active'
        and lower(btrim(activity.event_type)) in ('ekstrakurikuler', 'extracurricular')
        and activity.starts_at >= now()
        and (activity.class_id is null or activity.class_id = student_class_id)
    ), '[]'::jsonb),
    'grades', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', grade.id,
        'subject', subject.nama_mapel,
        'assessmentName', grade.nama_penilaian,
        'score', grade.skor,
        'maxScore', grade.skor_maksimal,
        'recordedAt', grade.tanggal_nilai,
        'note', coalesce(grade.catatan, '')
      ) order by grade.tanggal_nilai desc nulls last, grade.created_at desc)
      from public.nilai as grade
      join public.mata_pelajaran as subject
        on subject.school_id = grade.school_id
       and subject.id = grade.mapel_id
       and subject.status = 'active'
      where grade.school_id = student_school_id
        and grade.siswa_id = student_id
        and grade.kelas_id = student_class_id
        and grade.status = 'active'
    ), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', attendance.id,
        'date', attendance.tanggal,
        'status', coalesce(attendance.data_tambahan->>'app_status', attendance.status_kehadiran),
        'note', coalesce(attendance.data_tambahan->>'note', '')
      ) order by attendance.tanggal desc, attendance.updated_at desc)
      from public.kehadiran as attendance
      where attendance.school_id = student_school_id
        and attendance.siswa_id = student_id
        and attendance.kelas_id = student_class_id
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.classify_mobile_student_workspace() from public, anon;
grant execute on function public.classify_mobile_student_workspace() to authenticated;
