insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'classify-learning-materials',
  'classify-learning-materials',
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

create table if not exists public.classify_learning_materials (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  class_id text not null,
  subject_id text not null,
  teacher_id text not null,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  summary text not null default '',
  kind text not null check (kind in ('module', 'slides', 'worksheet', 'quiz')),
  original_file_name text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 15728640),
  storage_path text not null unique,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (school_id, class_id) references public.kelas(school_id, id) on delete cascade,
  foreign key (school_id, subject_id) references public.mata_pelajaran(school_id, id) on delete restrict,
  foreign key (school_id, teacher_id) references public.pengguna(school_id, id) on delete restrict
);

create index if not exists classify_learning_materials_class_created_idx
  on public.classify_learning_materials (school_id, class_id, published, created_at desc);

alter table public.classify_learning_materials enable row level security;
revoke all privileges on table public.classify_learning_materials from public, anon, authenticated;
grant select on table public.classify_learning_materials to authenticated;

drop policy if exists "Classify members can read accessible learning materials" on public.classify_learning_materials;
create policy "Classify members can read accessible learning materials"
  on public.classify_learning_materials
  for select to authenticated
  using (
    exists (
      select 1
      from public.pengguna as member
      where member.auth_uid = (select auth.uid())::text
        and member.school_id = classify_learning_materials.school_id
        and member.status = 'active'
        and (
          lower(member.role) in ('admin', 'school_admin')
          or (
            lower(member.role) in ('teacher', 'guru')
            and (
              classify_learning_materials.teacher_id = member.id
              or exists (
                select 1
                from public.kelas as class
                where class.school_id = classify_learning_materials.school_id
                  and class.id = classify_learning_materials.class_id
                  and class.wali_kelas_id = member.id
              )
              or exists (
                select 1
                from public.kelas_mata_pelajaran as class_subject
                where class_subject.school_id = classify_learning_materials.school_id
                  and class_subject.kelas_id = classify_learning_materials.class_id
                  and class_subject.mapel_id = classify_learning_materials.subject_id
                  and exists (
                    select 1
                    from public.mata_pelajaran as subject
                    where subject.school_id = class_subject.school_id
                      and subject.id = class_subject.mapel_id
                      and subject.guru_id = member.id
                  )
              )
            )
          )
          or (
            classify_learning_materials.published
            and lower(member.role) in ('siswa', 'student')
            and exists (
              select 1
              from public.pengguna_kelas as membership
              join public.kelas as member_class
                on member_class.school_id = membership.school_id
               and member_class.id = membership.kelas_id
               and member_class.status = 'active'
              where membership.school_id = classify_learning_materials.school_id
                and membership.pengguna_id = member.id
                and membership.kelas_id = classify_learning_materials.class_id
                and membership.peran = 'siswa'
                and membership.is_primary
                and (
                  nullif(membership.tahun_ajaran, '') is null
                  or nullif(member_class.tahun_ajaran, '') is null
                  or membership.tahun_ajaran = member_class.tahun_ajaran
                )
            )
          )
        )
    )
  );

drop policy if exists "Assigned teachers upload Classify learning materials" on storage.objects;
create policy "Assigned teachers upload Classify learning materials"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'classify-learning-materials'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and exists (
      select 1
      from public.pengguna as teacher
      join public.kelas_mata_pelajaran as class_subject
        on class_subject.school_id = teacher.school_id
       and class_subject.kelas_id = (storage.foldername(name))[1]
       and class_subject.mapel_id = (storage.foldername(name))[2]
      join public.kelas as class
        on class.school_id = class_subject.school_id
       and class.id = class_subject.kelas_id
       and class.status = 'active'
      join public.mata_pelajaran as subject
        on subject.school_id = class_subject.school_id
       and subject.id = class_subject.mapel_id
       and subject.status = 'active'
       and subject.guru_id = teacher.id
      where teacher.auth_uid = (select auth.uid())::text
        and teacher.status = 'active'
        and lower(teacher.role) in ('teacher', 'guru')
    )
  );

drop policy if exists "Classify members read accessible learning material files" on storage.objects;
create policy "Classify members read accessible learning material files"
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'classify-learning-materials'
    and exists (
      select 1
      from public.classify_learning_materials as material
      join public.pengguna as member
        on member.school_id = material.school_id
       and member.auth_uid = (select auth.uid())::text
       and member.status = 'active'
      where material.storage_path = storage.objects.name
        and (
          lower(member.role) in ('admin', 'school_admin')
          or (
            lower(member.role) in ('teacher', 'guru')
            and (
              material.teacher_id = member.id
              or exists (
                select 1
                from public.kelas as class
                where class.school_id = material.school_id
                  and class.id = material.class_id
                  and class.wali_kelas_id = member.id
              )
              or exists (
                select 1
                from public.mata_pelajaran as subject
                where subject.school_id = material.school_id
                  and subject.id = material.subject_id
                  and subject.guru_id = member.id
              )
            )
          )
          or (
            material.published
            and lower(member.role) in ('siswa', 'student')
            and exists (
              select 1
              from public.pengguna_kelas as membership
              join public.kelas as member_class
                on member_class.school_id = membership.school_id
               and member_class.id = membership.kelas_id
               and member_class.status = 'active'
              where membership.school_id = material.school_id
                and membership.pengguna_id = member.id
                and membership.kelas_id = material.class_id
                and membership.peran = 'siswa'
                and membership.is_primary
                and (
                  nullif(membership.tahun_ajaran, '') is null
                  or nullif(member_class.tahun_ajaran, '') is null
                  or membership.tahun_ajaran = member_class.tahun_ajaran
                )
            )
          )
        )
    )
  );

drop policy if exists "Assigned teachers delete their Classify material uploads" on storage.objects;
create policy "Assigned teachers delete their Classify material uploads"
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'classify-learning-materials'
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

create or replace function public.classify_create_learning_material(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_summary text,
  p_kind text,
  p_storage_path text,
  p_original_file_name text,
  p_content_type text,
  p_size_bytes bigint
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
  material_id uuid;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_summary text := btrim(coalesce(p_summary, ''));
  clean_file_name text := btrim(coalesce(p_original_file_name, ''));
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
  if char_length(clean_title) not between 1 and 160 then
    raise exception 'Material title must be between 1 and 160 characters.' using errcode = '22023';
  end if;
  if char_length(clean_summary) > 1000 then
    raise exception 'Material summary must be 1000 characters or fewer.' using errcode = '22023';
  end if;
  if p_kind not in ('module', 'slides', 'worksheet', 'quiz') then
    raise exception 'Material type is not supported.' using errcode = '22023';
  end if;
  if clean_file_name = '' or char_length(clean_file_name) > 255 or clean_file_name ~ '[/\\]' then
    raise exception 'Choose a valid file name.' using errcode = '22023';
  end if;
  if p_content_type not in (
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/epub+zip'
  ) then
    raise exception 'Only PDF, PowerPoint, and EPUB files are supported.' using errcode = '22023';
  end if;
  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 15728640 then
    raise exception 'Material files must be between 1 byte and 15 MB.' using errcode = '22023';
  end if;
  if split_part(coalesce(p_storage_path, ''), '/', 1) <> p_class_id
    or split_part(coalesce(p_storage_path, ''), '/', 2) <> p_subject_id
    or split_part(coalesce(p_storage_path, ''), '/', 3) <> (select auth.uid())::text
    or split_part(coalesce(p_storage_path, ''), '/', 4) = ''
    or position('..' in p_storage_path) > 0 then
    raise exception 'Material storage path is invalid.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects as object
    where object.bucket_id = 'classify-learning-materials'
      and object.name = p_storage_path
  ) then
    raise exception 'Upload the material file before saving its details.' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.kelas_mata_pelajaran as class_subject
    join public.kelas as class
      on class.school_id = class_subject.school_id
     and class.id = class_subject.kelas_id
     and class.status = 'active'
    join public.mata_pelajaran as subject
      on subject.school_id = class_subject.school_id
     and subject.id = class_subject.mapel_id
     and subject.status = 'active'
    where class_subject.school_id = teacher_school_id
      and class_subject.kelas_id = p_class_id
      and class_subject.mapel_id = p_subject_id
      and subject.guru_id = teacher_id
  ) then
    raise exception 'This subject is not assigned to the selected class.' using errcode = '42501';
  end if;

  insert into public.classify_learning_materials (
    school_id, class_id, subject_id, teacher_id, author_user_id, title, summary, kind,
    original_file_name, content_type, size_bytes, storage_path, published
  ) values (
    teacher_school_id, p_class_id, p_subject_id, teacher_id, (select auth.uid()),
    clean_title, clean_summary, p_kind, clean_file_name, p_content_type, p_size_bytes,
    p_storage_path, true
  ) returning id into material_id;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  ) values (
    teacher_school_id,
    'learning-material-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(teacher_email, ''),
    'publish',
    'learning_material',
    material_id::text,
    jsonb_build_object('classId', p_class_id, 'subjectId', p_subject_id, 'title', clean_title, 'fileName', clean_file_name)
  );

  return jsonb_build_object(
    'id', material_id,
    'classId', p_class_id,
    'subjectId', p_subject_id,
    'title', clean_title,
    'titleId', clean_title,
    'kind', p_kind,
    'summary', clean_summary,
    'summaryId', clean_summary,
    'updatedAt', now(),
    'published', true,
    'durationOrPages', concat(round(p_size_bytes / 1048576.0, 1), ' MB'),
    'storagePath', p_storage_path,
    'originalFileName', clean_file_name,
    'contentType', p_content_type,
    'sizeBytes', p_size_bytes
  );
end;
$function$;

revoke all privileges on function public.classify_create_learning_material(text, text, text, text, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.classify_create_learning_material(text, text, text, text, text, text, text, text, bigint)
  to authenticated;

create or replace function public.classify_teacher_learning_materials()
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

  return jsonb_build_object('materials', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', material.id,
      'classId', material.class_id,
      'className', class.nama_kelas,
      'subjectId', material.subject_id,
      'subject', subject.nama_mapel,
      'title', material.title,
      'titleId', material.title,
      'kind', material.kind,
      'summary', material.summary,
      'summaryId', material.summary,
      'updatedAt', material.updated_at,
      'published', material.published,
      'durationOrPages', concat(round(material.size_bytes / 1048576.0, 1), ' MB'),
      'storagePath', material.storage_path,
      'originalFileName', material.original_file_name,
      'contentType', material.content_type,
      'sizeBytes', material.size_bytes
    ) order by material.created_at desc)
    from public.classify_learning_materials as material
    join public.kelas as class
      on class.school_id = material.school_id
     and class.id = material.class_id
    join public.mata_pelajaran as subject
      on subject.school_id = material.school_id
     and subject.id = material.subject_id
    where material.school_id = teacher_school_id
      and (
        material.teacher_id = teacher_id
        or class.wali_kelas_id = teacher_id
        or subject.guru_id = teacher_id
      )
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_teacher_learning_materials() from public, anon, authenticated;
grant execute on function public.classify_teacher_learning_materials() to authenticated;

create or replace function public.classify_mobile_student_learning_materials()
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

  return jsonb_build_object('materials', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', material.id,
      'classId', material.class_id,
      'className', class.nama_kelas,
      'subject', subject.nama_mapel,
      'title', material.title,
      'summary', material.summary,
      'kind', material.kind,
      'originalFileName', material.original_file_name,
      'contentType', material.content_type,
      'sizeBytes', material.size_bytes,
      'storagePath', material.storage_path,
      'createdAt', material.created_at
    ) order by material.created_at desc)
    from public.pengguna_kelas as membership
    join public.kelas as class
      on class.school_id = membership.school_id
     and class.id = membership.kelas_id
     and class.status = 'active'
    join public.classify_learning_materials as material
      on material.school_id = class.school_id
     and material.class_id = class.id
     and material.published
    join public.mata_pelajaran as subject
      on subject.school_id = material.school_id
     and subject.id = material.subject_id
    where membership.school_id = student_school_id
      and membership.pengguna_id = student_id
      and membership.peran = 'siswa'
      and membership.is_primary
      and (
        nullif(membership.tahun_ajaran, '') is null
        or nullif(class.tahun_ajaran, '') is null
        or membership.tahun_ajaran = class.tahun_ajaran
      )
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_mobile_student_learning_materials() from public, anon, authenticated;
grant execute on function public.classify_mobile_student_learning_materials() to authenticated;

create or replace function public.classify_set_learning_material_published(
  p_material_id uuid,
  p_published boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
  material_title text;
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

  update public.classify_learning_materials as material
  set published = p_published, updated_at = now()
  where material.school_id = teacher_school_id
    and material.id = p_material_id
    and material.teacher_id = teacher_id
  returning material.title into material_title;

  if material_title is null then
    raise exception 'This material is not managed by your teacher account.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  )
  select
    teacher_school_id,
    'learning-material-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(app_user.email, ''),
    'update',
    'learning_material',
    p_material_id::text,
    jsonb_build_object('published', p_published)
  from auth.users as app_user
  where app_user.id = (select auth.uid());

  return jsonb_build_object('id', p_material_id, 'published', p_published);
end;
$function$;

revoke all privileges on function public.classify_set_learning_material_published(uuid, boolean) from public, anon, authenticated;
grant execute on function public.classify_set_learning_material_published(uuid, boolean) to authenticated;

create or replace function public.classify_update_learning_material_details(
  p_material_id uuid,
  p_title text,
  p_summary text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
  clean_title text := btrim(coalesce(p_title, ''));
  clean_summary text := btrim(coalesce(p_summary, ''));
begin
  if char_length(clean_title) not between 1 and 160 then
    raise exception 'Material title must be between 1 and 160 characters.' using errcode = '22023';
  end if;
  if char_length(clean_summary) > 1000 then
    raise exception 'Material summary must be 1000 characters or fewer.' using errcode = '22023';
  end if;

  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  update public.classify_learning_materials as material
  set title = clean_title, summary = clean_summary, updated_at = now()
  where material.school_id = teacher_school_id
    and material.id = p_material_id
    and material.teacher_id = teacher_id;

  if not found then
    raise exception 'This material is not managed by your teacher account.' using errcode = '42501';
  end if;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  )
  select
    teacher_school_id,
    'learning-material-' || gen_random_uuid()::text,
    (select auth.uid())::text,
    coalesce(app_user.email, ''),
    'update',
    'learning_material',
    p_material_id::text,
    jsonb_build_object('title', clean_title, 'summary', clean_summary)
  from auth.users as app_user
  where app_user.id = (select auth.uid());

  return jsonb_build_object('id', p_material_id, 'title', clean_title, 'titleId', clean_title, 'summary', clean_summary, 'summaryId', clean_summary, 'updatedAt', now());
end;
$function$;

revoke all privileges on function public.classify_update_learning_material_details(uuid, text, text) from public, anon, authenticated;
grant execute on function public.classify_update_learning_material_details(uuid, text, text) to authenticated;
