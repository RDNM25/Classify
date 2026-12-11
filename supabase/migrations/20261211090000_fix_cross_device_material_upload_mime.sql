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
    'application/epub+zip',
    'application/octet-stream',
    'binary/octet-stream'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Assigned teachers upload Classify learning materials"
  on storage.objects;
create policy "Assigned teachers upload Classify learning materials"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'classify-learning-materials'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and name ~* '[.](pdf|ppt|pptx|epub)$'
    and private.classify_teacher_can_upload_learning_material(
      (storage.foldername(name))[1],
      (storage.foldername(name))[2]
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
  file_extension text := lower(substring(btrim(coalesce(p_original_file_name, '')) from '\.([^.]+)$'));
  normalized_content_type text := nullif(lower(btrim(coalesce(p_content_type, ''))), '');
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

  if normalized_content_type is null or normalized_content_type in ('application/octet-stream', 'binary/octet-stream') then
    normalized_content_type := case file_extension
      when 'pdf' then 'application/pdf'
      when 'ppt' then 'application/vnd.ms-powerpoint'
      when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      when 'epub' then 'application/epub+zip'
      else null
    end;
  end if;
  if normalized_content_type is null or normalized_content_type not in (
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
    clean_title, clean_summary, p_kind, clean_file_name, normalized_content_type, p_size_bytes,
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
    'contentType', normalized_content_type,
    'sizeBytes', p_size_bytes
  );
end;
$function$;

revoke all privileges on function public.classify_create_learning_material(text, text, text, text, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.classify_create_learning_material(text, text, text, text, text, text, text, text, bigint)
  to authenticated;
