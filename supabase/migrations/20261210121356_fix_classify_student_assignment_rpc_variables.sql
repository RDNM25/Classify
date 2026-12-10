-- Avoid PL/pgSQL variable collisions with student profile columns.
create or replace function public.classify_mobile_student_assignments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  student_profile_id text;
  student_school_id text;
  request_user_id uuid := (select auth.uid());
  student_class_id text;
  student_school_year text;
begin
  if request_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select student.id, student.school_id
  into student_profile_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = request_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_profile_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = '42501';
  end if;

  select class.id, membership.tahun_ajaran
  into student_class_id, student_school_year
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_profile_id
    and membership.peran = 'siswa'
    and membership.is_primary
  order by membership.tahun_ajaran desc, class.nama_kelas
  limit 1;

  return jsonb_build_object(
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', assignment.id,
        'title', assignment.judul_tugas,
        'description', coalesce(assignment.deskripsi, ''),
        'kind', assignment.jenis,
        'workMode', assignment.work_mode,
        'subject', subject.nama_mapel,
        'teacher', coalesce(teacher.nama, ''),
        'maxScore', assignment.nilai_maksimal,
        'dueAt', assignment.tanggal_deadline,
        'submissionStatus', coalesce(submission.status, ''),
        'answer', coalesce(submission.answer_text, ''),
        'groupName', coalesce(submission.group_name, ''),
        'groupMembers', coalesce(submission.group_members, ''),
        'score', submission.score,
        'feedback', coalesce(submission.feedback, ''),
        'submittedAt', submission.submitted_at,
        'gradedAt', submission.graded_at,
        'attachment', case when attachment.id is null then null else jsonb_build_object(
          'assignmentId', assignment.id,
          'originalFileName', attachment.original_file_name,
          'contentType', attachment.content_type,
          'sizeBytes', attachment.size_bytes,
          'storagePath', attachment.storage_path
        ) end
      ) order by assignment.tanggal_deadline nulls last, assignment.created_at desc)
      from public.tugas as assignment
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
       and subject.status = 'active'
      left join public.pengguna as teacher
        on teacher.school_id = assignment.school_id
       and teacher.id = assignment.guru_id
      left join public.classify_assignment_submissions as submission
        on submission.school_id = assignment.school_id
       and submission.assignment_id = assignment.id
       and submission.student_id = student_profile_id
       and submission.student_user_id = request_user_id
      left join public.classify_assignment_attachments as attachment
        on attachment.school_id = assignment.school_id
       and attachment.assignment_id = assignment.id
      where assignment.school_id = student_school_id
        and assignment.kelas_id = student_class_id
        and assignment.status = 'active'
        and (
          nullif(student_school_year, '') is null
          or nullif(assignment.tahun_ajaran, '') is null
          or assignment.tahun_ajaran = student_school_year
        )
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all privileges on function public.classify_mobile_student_assignments() from public, anon, authenticated;
grant execute on function public.classify_mobile_student_assignments() to authenticated;

create or replace function public.classify_mobile_submit_assignment(
  p_assignment_id text,
  p_answer text,
  p_group_name text default null,
  p_group_members text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  request_user_id uuid := (select auth.uid());
  student_profile_id text;
  student_school_id text;
  student_class_id text;
  assignment_row public.tugas%rowtype;
  submission_id uuid;
  clean_answer text := btrim(coalesce(p_answer, ''));
  clean_group_name text := nullif(btrim(coalesce(p_group_name, '')), '');
  clean_group_members text := nullif(btrim(coalesce(p_group_members, '')), '');
begin
  if request_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  if clean_answer = '' or char_length(clean_answer) > 10000 then
    raise exception 'Write an answer of up to 10,000 characters before submitting.' using errcode = '22023';
  end if;

  if coalesce(char_length(clean_group_name), 0) > 120 or coalesce(char_length(clean_group_members), 0) > 1000 then
    raise exception 'Group details are too long.' using errcode = '22023';
  end if;

  select student.id, student.school_id
  into student_profile_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = request_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_profile_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = '42501';
  end if;

  select task.*
  into assignment_row
  from public.tugas as task
  where task.school_id = student_school_id
    and task.id = p_assignment_id
    and task.status = 'active'
  limit 1;

  if not found or lower(btrim(coalesce(assignment_row.jenis, ''))) not in ('tugas', 'assignment', 'homework') then
    raise exception 'This assignment is no longer available for submission.' using errcode = 'P0002';
  end if;

  select class.id
  into student_class_id
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_profile_id
    and membership.peran = 'siswa'
    and membership.kelas_id = assignment_row.kelas_id
    and membership.is_primary
    and (
      nullif(membership.tahun_ajaran, '') is null
      or nullif(assignment_row.tahun_ajaran, '') is null
      or membership.tahun_ajaran = assignment_row.tahun_ajaran
    )
  limit 1;

  if student_class_id is null then
    raise exception 'This assignment is not assigned to your active class.' using errcode = '42501';
  end if;

  if assignment_row.work_mode = 'group' and (clean_group_name is null or clean_group_members is null) then
    raise exception 'Add your group name and members before submitting.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.classify_assignment_submissions as existing
    where existing.school_id = student_school_id
      and existing.assignment_id = assignment_row.id
      and existing.student_id = student_profile_id
      and existing.status = 'graded'
  ) then
    raise exception 'This submission has already been graded.' using errcode = '55000';
  end if;

  insert into public.classify_assignment_submissions as saved_submission (
    school_id, assignment_id, student_id, student_user_id, answer_text,
    group_name, group_members, status, submitted_at, updated_at
  ) values (
    student_school_id, assignment_row.id, student_profile_id, request_user_id, clean_answer,
    case when assignment_row.work_mode = 'group' then clean_group_name else null end,
    case when assignment_row.work_mode = 'group' then clean_group_members else null end,
    'submitted', now(), now()
  )
  on conflict (school_id, assignment_id, student_id) do update
    set answer_text = excluded.answer_text,
        group_name = excluded.group_name,
        group_members = excluded.group_members,
        status = 'submitted',
        score = null,
        feedback = '',
        submitted_at = now(),
        graded_at = null,
        graded_by = null,
        updated_at = now()
    where saved_submission.status <> 'graded'
  returning id into submission_id;

  if submission_id is null then
    raise exception 'This submission has already been graded.' using errcode = '55000';
  end if;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  )
  select
    student_school_id,
    'assignment-submission-' || gen_random_uuid()::text,
    request_user_id::text,
    coalesce(app_user.email, ''),
    'submit',
    'assignment_submission',
    submission_id::text,
    jsonb_build_object('assignmentId', assignment_row.id, 'studentId', student_profile_id, 'workMode', assignment_row.work_mode)
  from auth.users as app_user
  where app_user.id = request_user_id;

  return jsonb_build_object(
    'submissionId', submission_id,
    'assignmentId', assignment_row.id,
    'status', 'submitted',
    'submittedAt', now()
  );
end;
$function$;

revoke all privileges on function public.classify_mobile_submit_assignment(text, text, text, text) from public, anon, authenticated;
grant execute on function public.classify_mobile_submit_assignment(text, text, text, text) to authenticated;
