create or replace function public.classify_get_teacher_assignment_attachments()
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
    where attachment.school_id = v_teacher_school_id
      and assignment.status = 'active'
      and (assignment.guru_id = v_teacher_id or subject.guru_id = v_teacher_id)
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_get_teacher_assignment_attachments() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_assignment_attachments() to authenticated;