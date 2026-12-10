insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'classify-assignment-attachments',
  'classify-assignment-attachments',
  false,
  15728640,
  array[
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/epub+zip'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.classify_assignment_attachments (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  assignment_id text not null,
  teacher_id text not null,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  original_file_name text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 15728640),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  unique (school_id, assignment_id),
  foreign key (school_id, assignment_id) references public.tugas(school_id, id) on delete cascade,
  foreign key (school_id, teacher_id) references public.pengguna(school_id, id) on delete restrict
);

create index if not exists classify_assignment_attachments_teacher_idx
  on public.classify_assignment_attachments (school_id, teacher_id, created_at desc);

alter table public.classify_assignment_attachments enable row level security;
revoke all privileges on table public.classify_assignment_attachments from public, anon, authenticated;
grant select on table public.classify_assignment_attachments to authenticated;

drop policy if exists "Classify members can read authorized assignment attachments"
  on public.classify_assignment_attachments;
create policy "Classify members can read authorized assignment attachments"
  on public.classify_assignment_attachments
  for select to authenticated
  using (
    exists (
      select 1
      from public.pengguna as member
      join public.tugas as assignment
        on assignment.school_id = classify_assignment_attachments.school_id
       and assignment.id = classify_assignment_attachments.assignment_id
      join public.kelas as class
        on class.school_id = assignment.school_id
       and class.id = assignment.kelas_id
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
      where member.auth_uid = (select auth.uid())::text
        and member.school_id = classify_assignment_attachments.school_id
        and member.status = 'active'
        and assignment.status = 'active'
        and (
          lower(member.role) in ('admin', 'school_admin')
          or (
            lower(member.role) in ('teacher', 'guru')
            and (assignment.guru_id = member.id or class.wali_kelas_id = member.id or subject.guru_id = member.id)
          )
          or (
            lower(member.role) in ('siswa', 'student')
            and exists (
              select 1
              from public.pengguna_kelas as membership
              where membership.school_id = assignment.school_id
                and membership.pengguna_id = member.id
                and membership.kelas_id = assignment.kelas_id
                and membership.peran = 'siswa'
                and membership.is_primary
                and (
                  nullif(membership.tahun_ajaran, '') is null
                  or nullif(assignment.tahun_ajaran, '') is null
                  or membership.tahun_ajaran = assignment.tahun_ajaran
                )
            )
          )
        )
    )
  );

drop policy if exists "Assigned teachers upload Classify assignment files" on storage.objects;
create policy "Assigned teachers upload Classify assignment files"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'classify-assignment-attachments'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and exists (
      select 1
      from public.pengguna as teacher
      join public.kelas_mata_pelajaran as class_subject
        on class_subject.school_id = teacher.school_id
       and class_subject.kelas_id = (storage.foldername(name))[1]
       and class_subject.mapel_id = (storage.foldername(name))[2]
      join public.mata_pelajaran as subject
        on subject.school_id = class_subject.school_id
       and subject.id = class_subject.mapel_id
       and subject.guru_id = teacher.id
      where teacher.auth_uid = (select auth.uid())::text
        and teacher.status = 'active'
        and lower(teacher.role) in ('teacher', 'guru')
    )
  );

drop policy if exists "Classify members read authorized assignment files" on storage.objects;
create policy "Classify members read authorized assignment files"
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'classify-assignment-attachments'
    and exists (
      select 1
      from public.classify_assignment_attachments as attachment
      join public.tugas as assignment
        on assignment.school_id = attachment.school_id
       and assignment.id = attachment.assignment_id
      join public.kelas as class
        on class.school_id = assignment.school_id
       and class.id = assignment.kelas_id
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
      join public.pengguna as member
        on member.school_id = attachment.school_id
       and member.auth_uid = (select auth.uid())::text
       and member.status = 'active'
      where attachment.storage_path = storage.objects.name
        and assignment.status = 'active'
        and (
          lower(member.role) in ('admin', 'school_admin')
          or (
            lower(member.role) in ('teacher', 'guru')
            and (assignment.guru_id = member.id or class.wali_kelas_id = member.id or subject.guru_id = member.id)
          )
          or (
            lower(member.role) in ('siswa', 'student')
            and exists (
              select 1
              from public.pengguna_kelas as membership
              where membership.school_id = assignment.school_id
                and membership.pengguna_id = member.id
                and membership.kelas_id = assignment.kelas_id
                and membership.peran = 'siswa'
                and membership.is_primary
                and (
                  nullif(membership.tahun_ajaran, '') is null
                  or nullif(assignment.tahun_ajaran, '') is null
                  or membership.tahun_ajaran = assignment.tahun_ajaran
                )
            )
          )
        )
    )
  );

drop policy if exists "Assigned teachers delete their Classify assignment files" on storage.objects;
create policy "Assigned teachers delete their Classify assignment files"
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'classify-assignment-attachments'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and exists (
      select 1
      from public.pengguna as teacher
      join public.kelas_mata_pelajaran as class_subject
        on class_subject.school_id = teacher.school_id
       and class_subject.kelas_id = (storage.foldername(name))[1]
       and class_subject.mapel_id = (storage.foldername(name))[2]
      join public.mata_pelajaran as subject
        on subject.school_id = class_subject.school_id
       and subject.id = class_subject.mapel_id
       and subject.guru_id = teacher.id
      where teacher.auth_uid = (select auth.uid())::text
        and teacher.status = 'active'
        and lower(teacher.role) in ('teacher', 'guru')
    )
  );

drop function if exists public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text);
create or replace function public.classify_publish_assignment(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric default 100,
  p_work_mode text default 'individual',
  p_storage_path text default null,
  p_original_file_name text default null,
  p_content_type text default null,
  p_size_bytes bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  school text;
  teacher_email text;
  class_name text;
  subject_name text;
  assignment_id text;
  notification_count integer;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_file_name text := btrim(coalesce(p_original_file_name, ''));
  clean_work_mode text := lower(btrim(coalesce(p_work_mode, 'individual')));
  has_attachment boolean := p_storage_path is not null
    or p_original_file_name is not null
    or p_content_type is not null
    or p_size_bytes is not null;
begin
  select teacher.id, teacher.school_id, app_user.email
  into teacher_id, school, teacher_email
  from public.pengguna as teacher
  left join auth.users as app_user on app_user.id::text = teacher.auth_uid
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;
  if char_length(clean_title) not between 1 and 180 then
    raise exception 'Assignment title must be between 1 and 180 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 5000 then
    raise exception 'Assignment instructions must be 5000 characters or fewer.' using errcode = '22023';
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

  if has_attachment then
    if lower(btrim(p_kind)) <> 'tugas' then
      raise exception 'Attachments can only be added to assignments.' using errcode = '22023';
    end if;
    if p_storage_path is null or clean_file_name = '' or p_content_type is null
      or p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 15728640
      or char_length(clean_file_name) > 255 or clean_file_name ~ '[/\\]'
      or p_content_type not in (
        'application/pdf',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/epub+zip'
      ) then
      raise exception 'Choose a supported assignment file no larger than 15 MB.' using errcode = '22023';
    end if;
    if not (
      (lower(clean_file_name) like '%.pdf' and p_content_type = 'application/pdf')
      or (lower(clean_file_name) like '%.ppt' and p_content_type = 'application/vnd.ms-powerpoint')
      or (lower(clean_file_name) like '%.pptx' and p_content_type = 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
      or (lower(clean_file_name) like '%.epub' and p_content_type = 'application/epub+zip')
    ) then
      raise exception 'Assignment file type and extension do not match.' using errcode = '22023';
    end if;
    if split_part(p_storage_path, '/', 1) <> p_class_id
      or split_part(p_storage_path, '/', 2) <> p_subject_id
      or split_part(p_storage_path, '/', 3) <> (select auth.uid())::text
      or split_part(p_storage_path, '/', 4) = ''
      or position('..' in p_storage_path) > 0 then
      raise exception 'Assignment file path is invalid.' using errcode = '22023';
    end if;
    if not exists (
      select 1 from storage.objects as object
      where object.bucket_id = 'classify-assignment-attachments'
        and object.name = p_storage_path
    ) then
      raise exception 'Upload the assignment file before publishing.' using errcode = '22023';
    end if;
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
    school, assignment_id, clean_title, nullif(btrim(coalesce(p_description, '')), ''),
    lower(btrim(p_kind)), now(), p_due_at, class.id, subject.id, teacher_id, p_max_score,
    coalesce(subject.semester, ''), coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''), 'active', clean_work_mode
  from public.kelas as class
  join public.mata_pelajaran as subject
    on subject.school_id = class.school_id
   and subject.id = p_subject_id
  where class.school_id = school and class.id = p_class_id;

  if has_attachment then
    insert into public.classify_assignment_attachments (
      school_id, assignment_id, teacher_id, author_user_id, original_file_name,
      content_type, size_bytes, storage_path
    ) values (
      school, assignment_id, teacher_id, (select auth.uid()), clean_file_name,
      p_content_type, p_size_bytes, p_storage_path
    );
  end if;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, title, message
  )
  select distinct
    school,
    app_user.id,
    assignment_id,
    clean_title,
    format('New %s for %s: %s', subject_name, class_name, clean_title)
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

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  ) values (
    school,
    'assignment-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(teacher_email, ''),
    'create',
    'assignment',
    assignment_id,
    jsonb_build_object('classId', p_class_id, 'subjectId', p_subject_id, 'title', clean_title, 'hasAttachment', has_attachment)
  );

  return jsonb_build_object(
    'assignmentId', assignment_id,
    'notificationsSent', notification_count,
    'workMode', clean_work_mode,
    'attachment', case when has_attachment then jsonb_build_object(
      'assignmentId', assignment_id,
      'originalFileName', clean_file_name,
      'contentType', p_content_type,
      'sizeBytes', p_size_bytes,
      'storagePath', p_storage_path
    ) else null end
  );
end;
$function$;

revoke all privileges on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text, text, text, text, bigint)
  to authenticated;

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
       and submission.student_id = student_id
       and submission.student_user_id = student_user_id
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

create or replace function public.classify_get_teacher_assignment_attachments()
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

  return jsonb_build_object('attachments', coalesce((
    select jsonb_agg(jsonb_build_object(
      'assignmentId', attachment.assignment_id,
      'originalFileName', attachment.original_file_name,
      'contentType', attachment.content_type,
      'sizeBytes', attachment.size_bytes,
      'storagePath', attachment.storage_path
    ) order by attachment.created_at desc)
    from public.classify_assignment_attachments as attachment
    join public.tugas as assignment
      on assignment.school_id = attachment.school_id
     and assignment.id = attachment.assignment_id
    join public.mata_pelajaran as subject
      on subject.school_id = assignment.school_id
     and subject.id = assignment.mapel_id
    where attachment.school_id = teacher_school_id
      and assignment.status = 'active'
      and (assignment.guru_id = teacher_id or subject.guru_id = teacher_id)
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_get_teacher_assignment_attachments() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_assignment_attachments() to authenticated;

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
      'id', coalesce(submission.id::text, 'pending-' || assignment.id || '-' || student.id),
      'assignmentId', assignment.id,
      'assignmentTitle', assignment.judul_tugas,
      'workMode', coalesce(assignment.work_mode, 'individual'),
      'studentId', student.id,
      'studentName', student.nama,
      'classId', class.id,
      'className', class.nama_kelas,
      'subjectId', subject.id,
      'subject', subject.nama_mapel,
      'answer', coalesce(submission.answer_text, ''),
      'groupName', coalesce(submission.group_name, ''),
      'groupMembers', coalesce(submission.group_members, ''),
      'status', coalesce(submission.status, 'not_submitted'),
      'submittedAt', submission.submitted_at,
      'score', submission.score,
      'maxScore', coalesce(assignment.nilai_maksimal, 100),
      'feedback', coalesce(submission.feedback, ''),
      'gradedAt', submission.graded_at
    ) order by assignment.created_at desc, submission.submitted_at desc nulls last, student.nama)
    from public.tugas as assignment
    join public.kelas as class
      on class.school_id = assignment.school_id
     and class.id = assignment.kelas_id
     and class.status = 'active'
    join public.mata_pelajaran as subject
      on subject.school_id = assignment.school_id
     and subject.id = assignment.mapel_id
     and subject.status = 'active'
    join public.pengguna_kelas as membership
      on membership.school_id = assignment.school_id
     and membership.kelas_id = assignment.kelas_id
     and membership.peran = 'siswa'
     and membership.is_primary
     and (
       nullif(membership.tahun_ajaran, '') is null
       or nullif(assignment.tahun_ajaran, '') is null
       or membership.tahun_ajaran = assignment.tahun_ajaran
     )
    join public.pengguna as student
      on student.school_id = membership.school_id
     and student.id = membership.pengguna_id
     and student.status = 'active'
     and lower(student.role) in ('siswa', 'student')
    left join public.classify_assignment_submissions as submission
      on submission.school_id = assignment.school_id
     and submission.assignment_id = assignment.id
     and submission.student_id = student.id
    where assignment.school_id = teacher_school_id
      and assignment.status = 'active'
      and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_get_teacher_assignment_submissions() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_assignment_submissions() to authenticated;
