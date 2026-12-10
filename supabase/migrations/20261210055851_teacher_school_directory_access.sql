-- Expose the active teacher's full school directory without broadening write permissions.
create or replace function public.classify_teacher_school_directory()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_id text;
  school text;
  school_classes jsonb;
  school_students jsonb;
begin
  select teacher.id, teacher.school_id
  into teacher_id, school
  from public.pengguna as teacher
  where teacher.auth_uid = auth.uid()::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
    and teacher.school_id is not null
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', class.id,
    'className', class.nama_kelas,
    'gradeLevel', class.tingkat,
    'schoolYear', class.tahun_ajaran,
    'isHomeroom', coalesce(class.wali_kelas_id = teacher_id, false),
    'subjectIds', coalesce((
      select jsonb_agg(distinct class_subject.mapel_id order by class_subject.mapel_id)
      from public.kelas_mata_pelajaran as class_subject
      join public.mata_pelajaran as subject
        on subject.school_id = class_subject.school_id
       and subject.id = class_subject.mapel_id
       and subject.status = 'active'
      where class_subject.school_id = class.school_id
        and class_subject.kelas_id = class.id
    ), '[]'::jsonb)
  ) order by class.nama_kelas), '[]'::jsonb)
  into school_classes
  from public.kelas as class
  where class.school_id = school
    and class.status = 'active';

  with school_roster as (
    select distinct on (student.id)
      student.id,
      coalesce(student.nis, '') as nis,
      coalesce(student.nama, '') as name,
      class.nama_kelas as class_name,
      coalesce(student.data_tambahan->>'avatar_url', '') as avatar
    from public.pengguna as student
    join public.pengguna_kelas as membership
      on membership.school_id = student.school_id
     and membership.pengguna_id = student.id
     and membership.peran = 'siswa'
     and membership.is_primary
    join public.kelas as class
      on class.school_id = membership.school_id
     and class.id = membership.kelas_id
     and class.tahun_ajaran = membership.tahun_ajaran
     and class.status = 'active'
    where student.school_id = school
      and lower(student.role) in ('siswa', 'student')
      and student.status = 'active'
    order by student.id, membership.tahun_ajaran desc, class.nama_kelas
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', roster.id,
    'nis', roster.nis,
    'name', roster.name,
    'className', roster.class_name,
    'avatar', roster.avatar,
    'attendanceBySubject', '{}'::jsonb,
    'scoresBySubject', '{}'::jsonb,
    'homeroomNote', '',
    'homeroomAttendanceRate', 0,
    'parentContactStatus', 'pending'
  ) order by roster.class_name, roster.nis, roster.name), '[]'::jsonb)
  into school_students
  from school_roster as roster;

  return jsonb_build_object(
    'classes', coalesce(school_classes, '[]'::jsonb),
    'students', coalesce(school_students, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.classify_teacher_school_directory() from public, anon, authenticated;
grant execute on function public.classify_teacher_school_directory() to authenticated;
