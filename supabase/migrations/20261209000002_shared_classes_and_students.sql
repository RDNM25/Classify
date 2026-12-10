-- Keep the sign-in profile private; the app resolves only the authenticated teacher.
drop policy if exists "Anyone can view teacher profile cards" on public.classify_teacher_profiles;
revoke select on table public.classify_teacher_profiles from anon;
grant select on table public.classify_teacher_profiles to authenticated;
drop policy if exists "Teachers can read their own profile" on public.classify_teacher_profiles;
create policy "Teachers can read their own profile"
  on public.classify_teacher_profiles for select to authenticated
  using (auth.uid() = user_id);

create table if not exists public.classify_classes (
  class_name text primary key,
  homeroom_teacher_id uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.classify_students (
  id text primary key,
  class_name text not null references public.classify_classes (class_name) on update cascade on delete restrict,
  nis text not null,
  record jsonb not null,
  updated_at timestamptz not null default now(),
  unique (class_name, nis)
);

alter table public.classify_classes enable row level security;
alter table public.classify_students enable row level security;
revoke all on table public.classify_classes, public.classify_students from anon, authenticated;
grant select, insert, update on table public.classify_classes to authenticated;
grant select, insert, update, delete on table public.classify_students to authenticated;

drop policy if exists "Teachers can view classes" on public.classify_classes;
create policy "Teachers can view classes" on public.classify_classes for select to authenticated using (auth.uid() is not null);
drop policy if exists "Teachers can manage classes" on public.classify_classes;
create policy "Teachers can manage classes" on public.classify_classes for all to authenticated using (auth.uid() is not null) with check (auth.uid() is not null);
drop policy if exists "Teachers can view students" on public.classify_students;
create policy "Teachers can view students" on public.classify_students for select to authenticated using (auth.uid() is not null);
drop policy if exists "Teachers can manage students" on public.classify_students;
create policy "Teachers can manage students" on public.classify_students for all to authenticated using (auth.uid() is not null) with check (auth.uid() is not null);

-- Move student rows from existing per-teacher workspace snapshots into the shared roster.
insert into public.classify_classes (class_name)
select distinct student->>'className'
from public.classify_workspaces workspace
cross join lateral jsonb_array_elements(coalesce(workspace.state->'students', '[]'::jsonb)) as student
where nullif(student->>'className', '') is not null
on conflict (class_name) do nothing;

with student_rows as (
  select student->>'id' as id, student->>'className' as class_name, student->>'nis' as nis,
         student as record, workspace.updated_at as snapshot_updated
  from public.classify_workspaces workspace
  cross join lateral jsonb_array_elements(coalesce(workspace.state->'students', '[]'::jsonb)) as student
  where nullif(student->>'id', '') is not null
    and nullif(student->>'className', '') is not null
    and nullif(student->>'nis', '') is not null
), ranked_students as (
  select student_rows.*,
         row_number() over (partition by id order by snapshot_updated desc) as id_rank,
         row_number() over (partition by class_name, nis order by snapshot_updated desc) as roster_rank
  from student_rows
)
insert into public.classify_students (id, class_name, nis, record)
select id, class_name, nis, record from ranked_students
where id_rank = 1 and roster_rank = 1
on conflict (id) do update set
  class_name = excluded.class_name,
  nis = excluded.nis,
  record = excluded.record,
  updated_at = now();

-- The requested homeroom starts empty, even if a draft record used this class label.
delete from public.classify_students where class_name = 'XII PPLG 1';

-- Create the requested empty class and assign Sarah when her account is present.
insert into public.classify_classes (class_name)
values ('XII PPLG 1')
on conflict (class_name) do nothing;

update public.classify_classes
set homeroom_teacher_id = profile.user_id, updated_at = now()
from public.classify_teacher_profiles profile
where public.classify_classes.class_name = 'XII PPLG 1'
  and lower(profile.display_name) = 'sarah wijaya';

update public.classify_teacher_profiles
set homeroom_class = 'XII PPLG 1', updated_at = now()
where lower(display_name) = 'sarah wijaya';

create or replace function public.assign_classify_sarah_homeroom()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if lower(coalesce(new.email, '')) = 'sarah.wijaya@classify.sch.id'
    or lower(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')) = 'sarah wijaya' then
    insert into public.classify_classes (class_name, homeroom_teacher_id)
    values ('XII PPLG 1', new.id)
    on conflict (class_name) do update set homeroom_teacher_id = excluded.homeroom_teacher_id, updated_at = now();

    update public.classify_teacher_profiles
    set homeroom_class = 'XII PPLG 1', updated_at = now()
    where user_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.assign_classify_sarah_homeroom() from public, anon, authenticated;
drop trigger if exists zz_auth_user_assign_classify_sarah_homeroom on auth.users;
create trigger zz_auth_user_assign_classify_sarah_homeroom
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.assign_classify_sarah_homeroom();
