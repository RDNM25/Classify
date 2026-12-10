create or replace function public.classify_save_daily_attendance(
  p_class_id text,
  p_subject_id text,
  p_date date,
  p_statuses jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_id text;
  school text;
  item record;
  app_status text;
  database_status text;
  attendance_id text;
  records_saved integer := 0;
begin
  select teacher.id, teacher.school_id
  into teacher_id, school
  from public.pengguna as teacher
  where teacher.auth_uid = auth.uid()::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.';
  end if;

  if p_date is null then
    raise exception 'Attendance date is required.';
  end if;

  if p_statuses is null or jsonb_typeof(p_statuses) <> 'object' or p_statuses = '{}'::jsonb then
    raise exception 'At least one student attendance status is required.';
  end if;

  if p_subject_id is null then
    if not exists (
      select 1
      from public.kelas as class
      where class.school_id = school
        and class.id = p_class_id
        and class.wali_kelas_id = teacher_id
        and class.status = 'active'
    ) then
      raise exception 'Only the homeroom teacher can submit class attendance without a subject.';
    end if;
  elsif not exists (
    select 1
    from public.kelas as class
    join public.kelas_mata_pelajaran as class_subject
      on class_subject.school_id = class.school_id
     and class_subject.kelas_id = class.id
     and class_subject.mapel_id = p_subject_id
    join public.mata_pelajaran as subject
      on subject.school_id = class_subject.school_id
     and subject.id = class_subject.mapel_id
    where class.school_id = school
      and class.id = p_class_id
      and class.status = 'active'
      and subject.guru_id = teacher_id
      and subject.status = 'active'
  ) then
    raise exception 'This subject is not assigned to the selected class.';
  end if;

  for item in
    select entry.key as student_id, entry.value as status_value
    from jsonb_each(p_statuses) as entry
  loop
    if jsonb_typeof(item.status_value) <> 'string' then
      raise exception 'Each attendance status must be a string.';
    end if;

    app_status := item.status_value #>> '{}';
    if app_status not in ('present', 'permission', 'sick', 'absent', 'dispensation', 'excused') then
      raise exception 'Unsupported attendance status: %', app_status;
    end if;

    if not exists (
      select 1
      from public.pengguna as student
      join public.pengguna_kelas as membership
        on membership.school_id = student.school_id
       and membership.pengguna_id = student.id
       and membership.kelas_id = p_class_id
       and membership.peran = 'siswa'
       and membership.is_primary
      join auth.users as app_user
        on app_user.id::text = student.auth_uid
      where student.school_id = school
        and student.id = item.student_id
        and lower(student.role) in ('siswa', 'student')
        and student.status = 'active'
    ) then
      raise exception 'Student % is not an active app user in the selected class.', item.student_id;
    end if;

    database_status := case app_status
      when 'present' then 'hadir'
      when 'permission' then 'izin'
      when 'excused' then 'izin'
      when 'sick' then 'sakit'
      when 'absent' then 'alpa'
      when 'dispensation' then 'dispensasi'
    end;

    attendance_id := 'classify-desktop-' || md5(
      school || '|' || p_class_id || '|' || p_date::text || '|' || item.student_id || '|' || coalesce(p_subject_id, 'homeroom')
    );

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
    values (
      school,
      attendance_id,
      item.student_id,
      p_class_id,
      p_date,
      database_status,
      now(),
      teacher_id,
      jsonb_build_object(
        'source', 'classify_desktop',
        'subject_id', p_subject_id,
        'teacher_id', teacher_id,
        'teacher_auth_uid', auth.uid(),
        'app_status', app_status
      )
    )
    on conflict (school_id, id) do update
    set
      siswa_id = excluded.siswa_id,
      kelas_id = excluded.kelas_id,
      tanggal = excluded.tanggal,
      status_kehadiran = excluded.status_kehadiran,
      updated_at = now(),
      updated_by = excluded.updated_by,
      data_tambahan = excluded.data_tambahan;

    records_saved := records_saved + 1;
  end loop;

  return jsonb_build_object('recordsSaved', records_saved);
end;
$$;

revoke all on function public.classify_save_daily_attendance(text, text, date, jsonb) from public, anon;
grant execute on function public.classify_save_daily_attendance(text, text, date, jsonb) to authenticated;
