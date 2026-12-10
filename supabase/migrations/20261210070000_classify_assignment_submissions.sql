alter table public.tugas
  add column if not exists work_mode text not null default 'individual';

alter table public.tugas
  drop constraint if exists tugas_work_mode_check;
alter table public.tugas
  add constraint tugas_work_mode_check
  check (work_mode in ('individual', 'group'));

create table if not exists public.classify_assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  assignment_id text not null,
  student_id text not null,
  student_user_id uuid not null references auth.users(id) on delete cascade,
  answer_text text not null,
  group_name text,
  group_members text,
  status text not null default 'submitted' check (status in ('submitted', 'graded')),
  score numeric(8, 2) check (score is null or score >= 0),
  feedback text not null default '',
  submitted_at timestamptz not null default now(),
  graded_at timestamptz,
  graded_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint classify_assignment_submissions_answer_length
    check (char_length(answer_text) between 1 and 10000),
  constraint classify_assignment_submissions_feedback_length
    check (char_length(feedback) <= 2000),
  constraint classify_assignment_submissions_school_assignment_student_key
    unique (school_id, assignment_id, student_id),
  foreign key (school_id, assignment_id)
    references public.tugas(school_id, id) on delete cascade,
  foreign key (school_id, student_id)
    references public.pengguna(school_id, id) on delete cascade
);

create index if not exists classify_assignment_submissions_teacher_idx
  on public.classify_assignment_submissions (school_id, assignment_id, submitted_at desc);
create index if not exists classify_assignment_submissions_student_idx
  on public.classify_assignment_submissions (student_user_id, submitted_at desc);

alter table public.classify_assignment_submissions enable row level security;
revoke all privileges on table public.classify_assignment_submissions from public, anon, authenticated;
grant select on table public.classify_assignment_submissions to authenticated;

drop policy if exists "Students can read their assignment submissions"
  on public.classify_assignment_submissions;
create policy "Students can read their assignment submissions"
  on public.classify_assignment_submissions
  for select to authenticated
  using (student_user_id = (select auth.uid()));

drop function if exists public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric);
create or replace function public.classify_publish_assignment(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric default 100,
  p_work_mode text default 'individual'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  school text;
  class_name text;
  subject_name text;
  assignment_id text;
  notification_count integer;
  clean_work_mode text := lower(btrim(coalesce(p_work_mode, 'individual')));
begin
  select teacher.id, teacher.school_id
  into teacher_id, school
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  if nullif(btrim(p_title), '') is null then
    raise exception 'Assignment title is required.' using errcode = '22023';
  end if;

  if lower(btrim(coalesce(p_kind, ''))) not in ('tugas', 'ujian') then
    raise exception 'Assignment type is not supported.' using errcode = '22023';
  end if;

  if clean_work_mode not in ('individual', 'group') then
    raise exception 'Choose individual or group work.' using errcode = '22023';
  end if;

  if lower(btrim(p_kind)) = 'ujian' and clean_work_mode <> 'individual' then
    raise exception 'Exams must use individual work.' using errcode = '22023';
  end if;

  if p_max_score is null or p_max_score <= 0 then
    raise exception 'Maximum score must be greater than zero.' using errcode = '22023';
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
    raise exception 'This subject is not assigned to the selected class.' using errcode = '42501';
  end if;

  assignment_id := 'assignment-' || gen_random_uuid()::text;

  insert into public.tugas (
    school_id, id, judul_tugas, deskripsi, jenis, tanggal_mulai, tanggal_deadline,
    kelas_id, mapel_id, guru_id, nilai_maksimal, semester, tahun_ajaran, status, work_mode
  )
  select
    school, assignment_id, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
    lower(btrim(p_kind)), now(), p_due_at, class.id, subject.id, teacher_id, p_max_score,
    coalesce(subject.semester, ''), coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''), 'active', clean_work_mode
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
    assignment_id,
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
    'assignmentId', assignment_id,
    'notificationsSent', notification_count,
    'workMode', clean_work_mode
  );
end;
$function$;

revoke all privileges on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text)
  from public, anon, authenticated;
grant execute on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text)
  to authenticated;

create or replace function public.classify_teacher_assignment_modes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
begin
  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', assignment.id, 'workMode', assignment.work_mode))
    from public.tugas as assignment
    join public.kelas as class
      on class.school_id = assignment.school_id
     and class.id = assignment.kelas_id
    where assignment.school_id = teacher_school_id
      and assignment.status = 'active'
      and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_teacher_assignment_modes() from public, anon, authenticated;
grant execute on function public.classify_teacher_assignment_modes() to authenticated;

create or replace function public.classify_mobile_student_assignments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  student_id text;
  student_school_id text;
  student_user_id uuid := (select auth.uid());
  student_class_id text;
  student_school_year text;
begin
  if student_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select student.id, student.school_id
  into student_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = student_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_id is null then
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
    and membership.pengguna_id = student_id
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
        'gradedAt', submission.graded_at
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
       and submission.student_id = student_id
       and submission.student_user_id = student_user_id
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
  student_user_id uuid := (select auth.uid());
  student_id text;
  student_school_id text;
  student_class_id text;
  assignment_row public.tugas%rowtype;
  submission_id uuid;
  clean_answer text := btrim(coalesce(p_answer, ''));
  clean_group_name text := nullif(btrim(coalesce(p_group_name, '')), '');
  clean_group_members text := nullif(btrim(coalesce(p_group_members, '')), '');
begin
  if student_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  if clean_answer = '' or char_length(clean_answer) > 10000 then
    raise exception 'Write an answer of up to 10,000 characters before submitting.' using errcode = '22023';
  end if;

  if coalesce(char_length(clean_group_name), 0) > 120 or coalesce(char_length(clean_group_members), 0) > 1000 then
    raise exception 'Group details are too long.' using errcode = '22023';
  end if;

  select student.id, student.school_id
  into student_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = student_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_id is null then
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
    and membership.pengguna_id = student_id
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
      and existing.student_id = student_id
      and existing.status = 'graded'
  ) then
    raise exception 'This submission has already been graded.' using errcode = '55000';
  end if;

  insert into public.classify_assignment_submissions as saved_submission (
    school_id, assignment_id, student_id, student_user_id, answer_text,
    group_name, group_members, status, submitted_at, updated_at
  ) values (
    student_school_id, assignment_row.id, student_id, student_user_id, clean_answer,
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
    student_user_id::text,
    coalesce(app_user.email, ''),
    'submit',
    'assignment_submission',
    submission_id::text,
    jsonb_build_object('assignmentId', assignment_row.id, 'studentId', student_id, 'workMode', assignment_row.work_mode)
  from auth.users as app_user
  where app_user.id = student_user_id;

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

create or replace function public.classify_get_teacher_assignment_submissions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
begin
  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', submission.id,
      'assignmentId', assignment.id,
      'assignmentTitle', assignment.judul_tugas,
      'workMode', assignment.work_mode,
      'studentId', student.id,
      'studentName', student.nama,
      'classId', class.id,
      'className', class.nama_kelas,
      'subjectId', subject.id,
      'subject', subject.nama_mapel,
      'answer', submission.answer_text,
      'groupName', coalesce(submission.group_name, ''),
      'groupMembers', coalesce(submission.group_members, ''),
      'status', submission.status,
      'submittedAt', submission.submitted_at,
      'score', submission.score,
      'maxScore', assignment.nilai_maksimal,
      'feedback', submission.feedback,
      'gradedAt', submission.graded_at
    ) order by submission.submitted_at desc, student.nama)
    from public.classify_assignment_submissions as submission
    join public.tugas as assignment
      on assignment.school_id = submission.school_id
     and assignment.id = submission.assignment_id
    join public.kelas as class
      on class.school_id = assignment.school_id
     and class.id = assignment.kelas_id
    join public.mata_pelajaran as subject
      on subject.school_id = assignment.school_id
     and subject.id = assignment.mapel_id
    join public.pengguna as student
      on student.school_id = submission.school_id
     and student.id = submission.student_id
    where submission.school_id = teacher_school_id
      and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_get_teacher_assignment_submissions() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_assignment_submissions() to authenticated;

create or replace function public.classify_grade_assignment_submission(
  p_submission_id uuid,
  p_score numeric,
  p_feedback text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
  teacher_email text;
  submission record;
  clean_feedback text := btrim(coalesce(p_feedback, ''));
  grade_id text;
begin
  select teacher.id, teacher.school_id, app_user.email
  into teacher_id, teacher_school_id, teacher_email
  from public.pengguna as teacher
  left join auth.users as app_user
    on app_user.id::text = teacher.auth_uid
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  select
    response.id as submission_id,
    response.school_id,
    response.student_id,
    assignment.id as assignment_id,
    assignment.judul_tugas as assignment_title,
    assignment.nilai_maksimal as max_score,
    assignment.semester,
    assignment.tahun_ajaran,
    assignment.kelas_id,
    assignment.mapel_id,
    assignment.guru_id,
    class.wali_kelas_id
  into submission
  from public.classify_assignment_submissions as response
  join public.tugas as assignment
    on assignment.school_id = response.school_id
   and assignment.id = response.assignment_id
  join public.kelas as class
    on class.school_id = assignment.school_id
   and class.id = assignment.kelas_id
  where response.id = p_submission_id
  for update of response;

  if not found or submission.school_id <> teacher_school_id then
    raise exception 'Submission not found for this school.' using errcode = 'P0002';
  end if;

  if submission.guru_id is distinct from teacher_id
    and submission.wali_kelas_id is distinct from teacher_id then
    raise exception 'You cannot grade this class assignment.' using errcode = '42501';
  end if;

  if p_score is null or p_score < 0 or p_score > submission.max_score then
    raise exception 'Score must be between 0 and the assignment maximum.' using errcode = '22023';
  end if;

  if char_length(clean_feedback) > 2000 then
    raise exception 'Feedback must be 2,000 characters or fewer.' using errcode = '22023';
  end if;

  update public.classify_assignment_submissions
  set status = 'graded',
      score = p_score,
      feedback = clean_feedback,
      graded_at = now(),
      graded_by = teacher_id,
      updated_at = now()
  where id = p_submission_id;

  grade_id := 'classify-assignment-submission-' || p_submission_id::text;

  insert into public.nilai (
    school_id, id, tugas_id, siswa_id, kelas_id, mapel_id, nama_penilaian,
    skor, skor_maksimal, tanggal_nilai, catatan, semester, tahun_ajaran,
    status, created_at, updated_at, data_tambahan
  ) values (
    submission.school_id, grade_id, submission.assignment_id, submission.student_id,
    submission.kelas_id, submission.mapel_id, submission.assignment_title,
    p_score, submission.max_score, now(), nullif(clean_feedback, ''),
    coalesce(submission.semester, ''), coalesce(submission.tahun_ajaran, ''),
    'active', now(), now(),
    jsonb_build_object('source', 'classify_assignment_submission', 'submission_id', p_submission_id)
  )
  on conflict (school_id, id) do update
    set tugas_id = excluded.tugas_id,
        siswa_id = excluded.siswa_id,
        kelas_id = excluded.kelas_id,
        mapel_id = excluded.mapel_id,
        nama_penilaian = excluded.nama_penilaian,
        skor = excluded.skor,
        skor_maksimal = excluded.skor_maksimal,
        tanggal_nilai = now(),
        catatan = excluded.catatan,
        semester = excluded.semester,
        tahun_ajaran = excluded.tahun_ajaran,
        status = 'active',
        updated_at = now(),
        data_tambahan = excluded.data_tambahan;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  ) values (
    teacher_school_id,
    'assignment-grade-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(teacher_email, ''),
    'grade',
    'assignment_submission',
    p_submission_id::text,
    jsonb_build_object('assignmentId', submission.assignment_id, 'studentId', submission.student_id, 'score', p_score)
  );

  return jsonb_build_object(
    'submissionId', p_submission_id,
    'score', p_score,
    'maxScore', submission.max_score,
    'gradedAt', now()
  );
end;
$function$;

revoke all privileges on function public.classify_grade_assignment_submission(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.classify_grade_assignment_submission(uuid, numeric, text) to authenticated;
