create or replace function public.classify_save_homeroom_note(
  p_student_id text,
  p_note text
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
  clean_note text := btrim(coalesce(p_note, ''));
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

  if p_student_id is null or btrim(p_student_id) = '' then
    raise exception 'A student is required.';
  end if;

  if length(clean_note) > 5000 then
    raise exception 'Homeroom notes cannot exceed 5000 characters.';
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
   and class.wali_kelas_id = teacher_id
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where student.school_id = school
    and student.id = p_student_id
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  limit 1;

  if target_class_id is null then
    raise exception 'Only the homeroom teacher can update notes for students in their class.';
  end if;

  update public.pengguna as student
  set data_tambahan =
    (case
      when jsonb_typeof(student.data_tambahan) = 'object' then student.data_tambahan
      else '{}'::jsonb
    end) || jsonb_build_object('homeroomNote', clean_note)
  where student.school_id = school
    and student.id = p_student_id;

  return jsonb_build_object(
    'studentId', p_student_id,
    'homeroomNote', clean_note
  );
end;
$function$;

revoke all on function public.classify_save_homeroom_note(text, text) from public, anon;
grant execute on function public.classify_save_homeroom_note(text, text) to authenticated;

notify pgrst, 'reload schema';
