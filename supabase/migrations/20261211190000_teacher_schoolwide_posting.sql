-- Allow active teachers to post across every active class in their own school.

-- Assignment recipients remain limited to students enrolled in the selected class.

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
  posting_subjects jsonb;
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

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', subject.id,
    'name', subject.nama_mapel,
    'classIds', coalesce((
      select jsonb_agg(distinct class_subject.kelas_id order by class_subject.kelas_id)
      from public.kelas_mata_pelajaran as class_subject
      join public.kelas as subject_class
        on subject_class.school_id = class_subject.school_id
       and subject_class.id = class_subject.kelas_id
       and subject_class.status = 'active'
      where class_subject.school_id = subject.school_id
        and class_subject.mapel_id = subject.id
    ), '[]'::jsonb)
  ) order by subject.nama_mapel, subject.id), '[]'::jsonb)
  into posting_subjects
  from public.mata_pelajaran as subject
  where subject.school_id = school
    and subject.status = 'active';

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
    'postingSubjects', coalesce(posting_subjects, '[]'::jsonb),
    'students', coalesce(school_students, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.classify_teacher_school_directory() from public, anon, authenticated;
grant execute on function public.classify_teacher_school_directory() to authenticated;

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
  created_assignment_id text;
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
    and subject.status = 'active'
  limit 1;

  if class_name is null then
    raise exception 'Choose an active subject linked to this class.' using errcode = '42501';
  end if;

  created_assignment_id := 'assignment-' || gen_random_uuid()::text;

  insert into public.tugas (
    school_id, id, judul_tugas, deskripsi, jenis, tanggal_mulai, tanggal_deadline,
    kelas_id, mapel_id, guru_id, nilai_maksimal, semester, tahun_ajaran, status, work_mode
  )
  select
    school, created_assignment_id, clean_title, nullif(btrim(coalesce(p_description, '')), ''),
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
      school, created_assignment_id, teacher_id, (select auth.uid()), clean_file_name,
      p_content_type, p_size_bytes, p_storage_path
    );
  end if;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, title, message
  )
  select distinct
    school,
    app_user.id,
    created_assignment_id,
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
    created_assignment_id,
    jsonb_build_object('classId', p_class_id, 'subjectId', p_subject_id, 'title', clean_title, 'hasAttachment', has_attachment)
  );

  return jsonb_build_object(
    'assignmentId', created_assignment_id,
    'notificationsSent', notification_count,
    'workMode', clean_work_mode,
    'attachment', case when has_attachment then jsonb_build_object(
      'assignmentId', created_assignment_id,
      'originalFileName', clean_file_name,
      'contentType', p_content_type,
      'sizeBytes', p_size_bytes,
      'storagePath', p_storage_path
    ) else null end
  );
end;
$function$;

revoke all privileges on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric, text, text, text, text, bigint) to authenticated;

create or replace function public.classify_publish_class_announcement(
  p_class_id text,
  p_title text,
  p_message text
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
  created_announcement_id uuid;
  notification_count integer;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_message text := btrim(coalesce(p_message, ''));
begin
  select teacher.id, teacher.school_id, app_user.email
  into teacher_id, teacher_school_id, teacher_email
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

  if char_length(clean_title) not between 1 and 140 then
    raise exception 'Announcement title must be between 1 and 140 characters.' using errcode = '22023';
  end if;
  if char_length(clean_message) not between 1 and 2000 then
    raise exception 'Announcement must be between 1 and 2,000 characters.' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.kelas as class
    where class.school_id = teacher_school_id
      and class.id = p_class_id
      and class.status = 'active'
  ) then
    raise exception 'This class is not available in your school.' using errcode = '42501';
  end if;

  insert into public.classify_announcements (
    school_id, class_id, author_id, author_user_id, title, message
  ) values (
    teacher_school_id, p_class_id, teacher_id, (select auth.uid()), clean_title, clean_message
  ) returning id into created_announcement_id;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, announcement_id, notification_type, title, message
  )
  select distinct
    teacher_school_id,
    app_user.id,
    null,
    created_announcement_id,
    'announcement',
    clean_title,
    clean_message
  from public.pengguna_kelas as membership
  join public.pengguna as student
    on student.school_id = membership.school_id
   and student.id = membership.pengguna_id
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where membership.school_id = teacher_school_id
    and membership.kelas_id = p_class_id
    and membership.peran = 'siswa'
    and student.status = 'active'
    and lower(student.role) in ('siswa', 'student')
  on conflict (school_id, announcement_id, recipient_user_id) do nothing;

  get diagnostics notification_count = row_count;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  ) values (
    teacher_school_id,
    'class-announcement-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(teacher_email, ''),
    'publish',
    'class_announcement',
    created_announcement_id::text,
    jsonb_build_object('classId', p_class_id, 'title', clean_title, 'notificationsQueued', notification_count)
  );

  return jsonb_build_object('announcementId', created_announcement_id, 'notificationsQueued', notification_count);
end;
$function$;

revoke all privileges on function public.classify_publish_class_announcement(text, text, text) from public, anon, authenticated;
grant execute on function public.classify_publish_class_announcement(text, text, text) to authenticated;

create or replace function public.classify_get_teacher_announcements()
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
      'id', announcement.id,
      'classId', class.id,
      'className', class.nama_kelas,
      'title', announcement.title,
      'message', announcement.message,
      'createdAt', announcement.created_at
    ) order by announcement.created_at desc)
    from public.classify_announcements as announcement
    join public.kelas as class
      on class.school_id = announcement.school_id
     and class.id = announcement.class_id
    where announcement.school_id = teacher_school_id
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_get_teacher_announcements() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_announcements() to authenticated;
