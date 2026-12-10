create or replace function public.classify_teacher_learning_materials()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_teacher_id text;
  v_teacher_school_id text;
begin
  select teacher.id, teacher.school_id
  into v_teacher_id, v_teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if v_teacher_id is null then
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
    where material.school_id = v_teacher_school_id
      and (
        material.teacher_id = v_teacher_id
        or class.wali_kelas_id = v_teacher_id
        or subject.guru_id = v_teacher_id
      )
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_teacher_learning_materials() from public, anon, authenticated;
grant execute on function public.classify_teacher_learning_materials() to authenticated;
