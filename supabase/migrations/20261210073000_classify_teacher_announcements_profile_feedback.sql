create table if not exists public.classify_announcements (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  class_id text not null,
  author_id text not null,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  constraint classify_announcements_title_length check (char_length(title) between 1 and 140),
  constraint classify_announcements_message_length check (char_length(message) between 1 and 2000),
  foreign key (school_id, class_id) references public.kelas(school_id, id) on delete cascade,
  foreign key (school_id, author_id) references public.pengguna(school_id, id) on delete cascade
);

create index if not exists classify_announcements_class_created_idx
  on public.classify_announcements (school_id, class_id, created_at desc);

alter table public.classify_notifications
  alter column assignment_id drop not null;

alter table public.classify_notifications
  add column if not exists notification_type text not null default 'assignment';

alter table public.classify_notifications
  add column if not exists announcement_id uuid;

alter table public.classify_notifications
  drop constraint if exists classify_notifications_announcement_fkey;
alter table public.classify_notifications
  add constraint classify_notifications_announcement_fkey
  foreign key (announcement_id)
  references public.classify_announcements(id)
  on delete cascade;

alter table public.classify_notifications
  drop constraint if exists classify_notifications_type_check;
alter table public.classify_notifications
  add constraint classify_notifications_type_check
  check (notification_type in ('assignment', 'announcement'));

alter table public.classify_notifications
  drop constraint if exists classify_notifications_kind_check;
alter table public.classify_notifications
  add constraint classify_notifications_kind_check
  check (
    (notification_type = 'assignment' and assignment_id is not null and announcement_id is null)
    or (notification_type = 'announcement' and assignment_id is null and announcement_id is not null)
  );

alter table public.classify_notifications
  drop constraint if exists classify_notifications_announcement_recipient_key;
alter table public.classify_notifications
  add constraint classify_notifications_announcement_recipient_key
  unique (school_id, announcement_id, recipient_user_id);

alter table public.classify_announcements enable row level security;
revoke all privileges on table public.classify_announcements from public, anon, authenticated;
grant select on table public.classify_announcements to authenticated;

drop policy if exists "School members can read class announcements" on public.classify_announcements;
create policy "School members can read class announcements"
  on public.classify_announcements
  for select to authenticated
  using (
    exists (
      select 1
      from public.pengguna as member
      where member.auth_uid = (select auth.uid())::text
        and member.school_id = classify_announcements.school_id
        and member.status = 'active'
        and (
          lower(member.role) in ('admin', 'school_admin')
          or exists (
            select 1
            from public.pengguna_kelas as membership
            where membership.school_id = classify_announcements.school_id
              and membership.kelas_id = classify_announcements.class_id
              and membership.pengguna_id = member.id
          )
          or exists (
            select 1
            from public.kelas as class
            where class.school_id = classify_announcements.school_id
              and class.id = classify_announcements.class_id
              and class.wali_kelas_id = member.id
          )
          or exists (
            select 1
            from public.kelas_mata_pelajaran as class_subject
            join public.mata_pelajaran as subject
              on subject.school_id = class_subject.school_id
             and subject.id = class_subject.mapel_id
            where class_subject.school_id = classify_announcements.school_id
              and class_subject.kelas_id = classify_announcements.class_id
              and subject.guru_id = member.id
          )
        )
    )
  );

create table if not exists public.classify_user_feedback (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_id text not null,
  category text not null,
  message text not null,
  status text not null default 'new' check (status in ('new', 'in_review', 'resolved')),
  created_at timestamptz not null default now(),
  foreign key (school_id, profile_id) references public.pengguna(school_id, id) on delete cascade,
  constraint classify_user_feedback_category_length check (char_length(category) between 1 and 80),
  constraint classify_user_feedback_message_length check (char_length(message) between 10 and 4000)
);

create index if not exists classify_user_feedback_school_created_idx
  on public.classify_user_feedback (school_id, created_at desc);

alter table public.classify_user_feedback enable row level security;
revoke all privileges on table public.classify_user_feedback from public, anon, authenticated;
grant select on table public.classify_user_feedback to authenticated;

drop policy if exists "Users can read their own feedback" on public.classify_user_feedback;
create policy "Users can read their own feedback"
  on public.classify_user_feedback
  for select to authenticated
  using (user_id = (select auth.uid()));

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
  announcement_id uuid;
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
      and (
        class.wali_kelas_id = teacher_id
        or exists (
          select 1
          from public.kelas_mata_pelajaran as class_subject
          join public.mata_pelajaran as subject
            on subject.school_id = class_subject.school_id
           and subject.id = class_subject.mapel_id
          where class_subject.school_id = class.school_id
            and class_subject.kelas_id = class.id
            and subject.guru_id = teacher_id
            and subject.status = 'active'
        )
      )
  ) then
    raise exception 'This class is not assigned to your teacher account.' using errcode = '42501';
  end if;

  insert into public.classify_announcements (
    school_id, class_id, author_id, author_user_id, title, message
  ) values (
    teacher_school_id, p_class_id, teacher_id, (select auth.uid()), clean_title, clean_message
  ) returning id into announcement_id;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, announcement_id, notification_type, title, message
  )
  select distinct
    teacher_school_id,
    app_user.id,
    null,
    announcement_id,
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
    announcement_id::text,
    jsonb_build_object('classId', p_class_id, 'title', clean_title, 'notificationsQueued', notification_count)
  );

  return jsonb_build_object('announcementId', announcement_id, 'notificationsQueued', notification_count);
end;
$function$;

revoke all privileges on function public.classify_publish_class_announcement(text, text, text)
  from public, anon, authenticated;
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
      and (
        class.wali_kelas_id = teacher_id
        or exists (
          select 1
          from public.kelas_mata_pelajaran as class_subject
          join public.mata_pelajaran as subject
            on subject.school_id = class_subject.school_id
           and subject.id = class_subject.mapel_id
          where class_subject.school_id = class.school_id
            and class_subject.kelas_id = class.id
            and subject.guru_id = teacher_id
        )
      )
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_get_teacher_announcements() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_announcements() to authenticated;

create or replace function public.classify_mobile_student_announcements()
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

  return jsonb_build_object('announcements', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', announcement.id,
      'className', class.nama_kelas,
      'title', announcement.title,
      'message', announcement.message,
      'createdAt', announcement.created_at
    ) order by announcement.created_at desc)
    from public.pengguna_kelas as membership
    join public.kelas as class
      on class.school_id = membership.school_id
     and class.id = membership.kelas_id
     and class.status = 'active'
    join public.classify_announcements as announcement
      on announcement.school_id = class.school_id
     and announcement.class_id = class.id
    where membership.school_id = student_school_id
      and membership.pengguna_id = student_id
      and membership.peran = 'siswa'
  ), '[]'::jsonb));
end;
$function$;

revoke all privileges on function public.classify_mobile_student_announcements() from public, anon, authenticated;
grant execute on function public.classify_mobile_student_announcements() to authenticated;

create or replace function public.classify_update_teacher_profile(p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
  teacher_user_id uuid := (select auth.uid());
  teacher_email text;
  clean_name text := btrim(coalesce(p_full_name, ''));
begin
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Name must be between 1 and 120 characters.' using errcode = '22023';
  end if;

  update public.pengguna as teacher
  set nama = clean_name
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  returning teacher.id, teacher.school_id into teacher_id, teacher_school_id;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  update public.classify_teacher_profiles
  set display_name = clean_name, updated_at = now()
  where user_id = teacher_user_id;

  select email into teacher_email from auth.users where id = teacher_user_id;
  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  ) values (
    teacher_school_id,
    'teacher-profile-' || gen_random_uuid()::text,
    teacher_user_id::text,
    coalesce(teacher_email, ''),
    'update',
    'teacher_profile',
    teacher_id,
    jsonb_build_object('name', clean_name)
  );

  return jsonb_build_object('teacherId', teacher_id, 'name', clean_name);
end;
$function$;

revoke all privileges on function public.classify_update_teacher_profile(text) from public, anon, authenticated;
grant execute on function public.classify_update_teacher_profile(text) to authenticated;

create or replace function public.classify_submit_user_feedback(p_category text, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  user_id uuid := (select auth.uid());
  school text;
  profile_id text;
  user_email text;
  clean_category text := btrim(coalesce(p_category, ''));
  clean_message text := btrim(coalesce(p_message, ''));
  feedback_id uuid;
begin
  if user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;
  if char_length(clean_category) not between 1 and 80 then
    raise exception 'Choose a valid feedback category.' using errcode = '22023';
  end if;
  if char_length(clean_message) not between 10 and 4000 then
    raise exception 'Feedback must be between 10 and 4,000 characters.' using errcode = '22023';
  end if;

  select profile.school_id, profile.id, app_user.email
  into school, profile_id, user_email
  from public.pengguna as profile
  left join auth.users as app_user on app_user.id = user_id
  where profile.auth_uid = user_id::text
    and profile.status = 'active'
  order by profile.school_id, profile.id
  limit 1;

  if profile_id is null then
    raise exception 'No active school profile is linked to this sign-in.' using errcode = '42501';
  end if;

  insert into public.classify_user_feedback (school_id, user_id, profile_id, category, message)
  values (school, user_id, profile_id, clean_category, clean_message)
  returning id into feedback_id;

  insert into public.audit_logs (school_id, id, actor_uid, actor_email, action, entity, entity_id, detail)
  values (
    school,
    'feedback-' || gen_random_uuid()::text,
    user_id::text,
    coalesce(user_email, ''),
    'submit',
    'user_feedback',
    feedback_id::text,
    jsonb_build_object('category', clean_category)
  );

  return jsonb_build_object('feedbackId', feedback_id, 'status', 'new');
end;
$function$;

revoke all privileges on function public.classify_submit_user_feedback(text, text) from public, anon, authenticated;
grant execute on function public.classify_submit_user_feedback(text, text) to authenticated;
