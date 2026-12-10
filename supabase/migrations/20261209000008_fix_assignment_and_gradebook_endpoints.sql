create or replace function public.classify_publish_assignment(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_id text;
  school text;
  class_name text;
  subject_name text;
  assignment_row_id text;
  notification_count integer;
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

  if nullif(btrim(p_title), '') is null then
    raise exception 'Assignment title is required.';
  end if;

  if p_kind not in ('tugas', 'ujian') then
    raise exception 'Assignment type is not supported.';
  end if;

  if p_max_score is null or p_max_score <= 0 then
    raise exception 'Maximum score must be greater than zero.';
  end if;

  select class.nama_kelas, subject.nama_mapel
  into class_name, subject_name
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
  limit 1;

  if class_name is null then
    raise exception 'This subject is not assigned to the selected class.';
  end if;

  assignment_row_id := 'assignment-' || gen_random_uuid()::text;

  insert into public.tugas (
    school_id, id, judul_tugas, deskripsi, jenis, tanggal_mulai, tanggal_deadline,
    kelas_id, mapel_id, guru_id, nilai_maksimal, semester, tahun_ajaran, status
  )
  select
    school, assignment_row_id, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
    p_kind, now(), p_due_at, class.id, subject.id, teacher_id, p_max_score,
    coalesce(subject.semester, ''), coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''), 'active'
  from public.kelas as class
  join public.mata_pelajaran as subject
    on subject.school_id = class.school_id
   and subject.id = p_subject_id
  where class.school_id = school and class.id = p_class_id;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, title, message
  )
  select distinct
    school,
    app_user.id,
    assignment_row_id,
    btrim(p_title),
    format('New %s for %s: %s', subject_name, class_name, btrim(p_title))
  from public.pengguna_kelas as membership
  join public.pengguna as student
    on student.school_id = membership.school_id
   and student.id = membership.pengguna_id
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where membership.school_id = school
    and membership.kelas_id = p_class_id
    and membership.peran = 'siswa'
    and student.status = 'active'
    and lower(student.role) in ('siswa', 'student')
  on conflict (school_id, assignment_id, recipient_user_id) do nothing;

  get diagnostics notification_count = row_count;

  return jsonb_build_object(
    'assignmentId', assignment_row_id,
    'notificationsSent', notification_count
  );
end;
$$;

revoke all on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric) from public, anon;
grant execute on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric) to authenticated;

create or replace function public.classify_save_gradebook(
  p_student_id text,
  p_subject_id text,
  p_scores jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  teacher_id text;
  school text;
  target_class_id text;
  item record;
  component text;
  record_id text;
  score_value numeric;
  records_saved integer := 0;
  affected_rows integer;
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

  if p_scores is null or jsonb_typeof(p_scores) <> 'object' or p_scores = '{}'::jsonb then
    raise exception 'At least one grade component is required.';
  end if;

  select class.id
  into target_class_id
  from public.pengguna as student
  join public.pengguna_kelas as membership
    on membership.school_id = student.school_id
   and membership.pengguna_id = student.id
   and membership.peran = 'siswa'
   and membership.is_primary
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  join public.kelas_mata_pelajaran as class_subject
    on class_subject.school_id = class.school_id
   and class_subject.kelas_id = class.id
   and class_subject.mapel_id = p_subject_id
  join public.mata_pelajaran as subject
    on subject.school_id = class_subject.school_id
   and subject.id = class_subject.mapel_id
   and subject.guru_id = teacher_id
   and subject.status = 'active'
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where student.school_id = school
    and student.id = p_student_id
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  limit 1;

  if target_class_id is null then
    raise exception 'This student and subject are not assigned to your account.';
  end if;

  for item in select entry.key, entry.value from jsonb_each(p_scores) as entry
  loop
    component := item.key;
    if component not in ('quiz', 'assignment', 'midterm') then
      raise exception 'Unsupported grade component: %', component;
    end if;

    record_id := 'classify-grade-' || md5(school || '|' || p_student_id || '|' || p_subject_id || '|' || component);

    if jsonb_typeof(item.value) = 'null' then
      delete from public.nilai
      where school_id = school and id = record_id;
      get diagnostics affected_rows = row_count;
      records_saved := records_saved + affected_rows;
      continue;
    end if;

    if jsonb_typeof(item.value) <> 'number' then
      raise exception 'Each grade must be a number or null.';
    end if;

    score_value := (item.value #>> '{}')::numeric;
    if score_value < 0 or score_value > 100 then
      raise exception 'Grade must be between 0 and 100.';
    end if;

    insert into public.nilai (
      school_id, id, tugas_id, siswa_id, kelas_id, mapel_id, nama_penilaian,
      skor, skor_maksimal, tanggal_nilai, semester, tahun_ajaran, status, data_tambahan
    )
    select
      school,
      record_id,
      null,
      p_student_id,
      class.id,
      subject.id,
      case component
        when 'quiz' then 'Classify Desktop Quiz'
        when 'assignment' then 'Classify Desktop Assignment'
        when 'midterm' then 'Classify Desktop Midterm'
      end,
      score_value,
      100,
      now(),
      coalesce(subject.semester, ''),
      coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''),
      'active',
      jsonb_build_object('source', 'classify_desktop', 'classify_component', component)
    from public.kelas as class
    join public.mata_pelajaran as subject
      on subject.school_id = class.school_id
     and subject.id = p_subject_id
    where class.school_id = school and class.id = target_class_id
    on conflict (school_id, id) do update
      set skor = excluded.skor,
          skor_maksimal = excluded.skor_maksimal,
          tanggal_nilai = now(),
          status = 'active',
          data_tambahan = excluded.data_tambahan,
          updated_at = now();

    records_saved := records_saved + 1;
  end loop;

  return jsonb_build_object('recordsSaved', records_saved);
end;
$function$;

revoke all on function public.classify_save_gradebook(text, text, jsonb) from public, anon;
grant execute on function public.classify_save_gradebook(text, text, jsonb) to authenticated;
