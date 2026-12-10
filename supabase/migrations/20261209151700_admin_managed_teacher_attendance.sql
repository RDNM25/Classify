create table if not exists public.classify_teacher_attendance (
  school_id text not null,
  id text not null default ('teacher-attendance-' || gen_random_uuid()::text),
  teacher_id text not null,
  attendance_date date not null,
  subject text not null check (length(btrim(subject)) between 1 and 120),
  session text not null check (length(btrim(session)) between 1 and 120),
  status text not null check (status in ('present', 'late', 'permission', 'sick', 'absent')),
  notes text not null default '' check (length(notes) <= 1000),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (school_id, id),
  unique (school_id, teacher_id, attendance_date, subject, session),
  foreign key (school_id) references public.schools(id) on delete cascade,
  foreign key (school_id, teacher_id) references public.pengguna(school_id, id) on delete restrict
);

create index if not exists classify_teacher_attendance_teacher_date_idx
  on public.classify_teacher_attendance (school_id, teacher_id, attendance_date desc, updated_at desc);

create or replace function public.classify_is_active_admin(p_school_id text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select exists (
    select 1
    from public.pengguna as admin_user
    where admin_user.school_id = p_school_id
      and admin_user.auth_uid = (select auth.uid())::text
      and lower(admin_user.role) in ('admin', 'administrator')
      and admin_user.status = 'active'
  );
$function$;

revoke all on function public.classify_is_active_admin(text) from public, anon;
grant execute on function public.classify_is_active_admin(text) to authenticated;

create or replace function public.classify_normalize_teacher_attendance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  actor_id text;
begin
  new.status := case lower(btrim(new.status))
    when 'present' then 'present'
    when 'late' then 'late'
    when 'permission' then 'permission'
    when 'excused' then 'permission'
    when 'excused / permit' then 'permission'
    when 'izin' then 'permission'
    when 'sick' then 'sick'
    when 'sick leave' then 'sick'
    when 'sakit' then 'sick'
    when 'absent' then 'absent'
    when 'alpa' then 'absent'
    else null
  end;

  if new.status is null then
    raise exception 'Unsupported teacher attendance status.';
  end if;

  if not exists (
    select 1
    from public.pengguna as teacher
    where teacher.school_id = new.school_id
      and teacher.id = new.teacher_id
      and lower(teacher.role) in ('teacher', 'guru')
      and teacher.status = 'active'
  ) then
    raise exception 'Teacher attendance must reference an active teacher in this school.';
  end if;

  if (select auth.uid()) is not null then
    select actor.id
    into actor_id
    from public.pengguna as actor
    where actor.school_id = new.school_id
      and actor.auth_uid = (select auth.uid())::text
      and lower(actor.role) in ('admin', 'administrator')
      and actor.status = 'active'
    limit 1;

    if actor_id is not null then
      new.updated_by := actor_id;
    end if;
  end if;

  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$function$;

revoke all on function public.classify_normalize_teacher_attendance() from public, anon, authenticated;
drop trigger if exists classify_teacher_attendance_normalize on public.classify_teacher_attendance;
create trigger classify_teacher_attendance_normalize
  before insert or update on public.classify_teacher_attendance
  for each row execute function public.classify_normalize_teacher_attendance();

alter table public.classify_teacher_attendance enable row level security;
revoke all on table public.classify_teacher_attendance from public, anon, authenticated;
grant select, insert, update, delete on table public.classify_teacher_attendance to authenticated;

drop policy if exists "Admins manage teacher attendance" on public.classify_teacher_attendance;
create policy "Admins manage teacher attendance"
  on public.classify_teacher_attendance
  for all
  to authenticated
  using (public.classify_is_active_admin(school_id))
  with check (public.classify_is_active_admin(school_id));

create or replace function public.classify_get_teacher_attendance()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  current_teacher_id text;
  current_school_id text;
  payload jsonb;
begin
  select teacher.id, teacher.school_id
  into current_teacher_id, current_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if current_teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', attendance.id,
      'date', attendance.attendance_date,
      'session', attendance.session,
      'subject', attendance.subject,
      'status', attendance.status,
      'notes', attendance.notes,
      'updatedAt', attendance.updated_at,
      'recordedBy', editor.nama
    )
    order by attendance.attendance_date desc, attendance.updated_at desc, attendance.id
  ), '[]'::jsonb)
  into payload
  from (
    select *
    from public.classify_teacher_attendance
    where school_id = current_school_id
      and teacher_id = current_teacher_id
    order by attendance_date desc, updated_at desc, id
    limit 100
  ) as attendance
  left join public.pengguna as editor
    on editor.school_id = attendance.school_id
   and editor.id = attendance.updated_by;

  return payload;
end;
$function$;

revoke all on function public.classify_get_teacher_attendance() from public, anon;
grant execute on function public.classify_get_teacher_attendance() to authenticated;

notify pgrst, 'reload schema';
