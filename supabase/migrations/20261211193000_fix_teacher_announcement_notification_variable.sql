-- Keep the local announcement id distinct from the notifications table column.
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
