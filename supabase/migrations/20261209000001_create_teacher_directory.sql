-- Public sign-in directory. Email addresses stay in Supabase Auth and are never exposed here.
create table if not exists public.classify_teacher_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  avatar_url text,
  subjects text[] not null default '{}',
  homeroom_class text,
  updated_at timestamptz not null default now()
);

alter table public.classify_teacher_profiles enable row level security;
revoke all on table public.classify_teacher_profiles from anon, authenticated;
grant select on table public.classify_teacher_profiles to anon, authenticated;
grant insert, update on table public.classify_teacher_profiles to authenticated;

drop policy if exists "Anyone can view teacher profile cards" on public.classify_teacher_profiles;
create policy "Anyone can view teacher profile cards"
  on public.classify_teacher_profiles for select to anon, authenticated
  using (true);

drop policy if exists "Teachers can create their own profile card" on public.classify_teacher_profiles;
create policy "Teachers can create their own profile card"
  on public.classify_teacher_profiles for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Teachers can update their own profile card" on public.classify_teacher_profiles;
create policy "Teachers can update their own profile card"
  on public.classify_teacher_profiles for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.sync_classify_teacher_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.classify_teacher_profiles (
    user_id, display_name, avatar_url, subjects, homeroom_class, updated_at
  ) values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', ''),
      initcap(replace(replace(split_part(coalesce(new.email, 'Teacher'), '@', 1), '.', ' '), '_', ' '))
    ),
    nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
    case
      when jsonb_typeof(new.raw_user_meta_data -> 'subjects') = 'array'
      then array(select jsonb_array_elements_text(new.raw_user_meta_data -> 'subjects'))
      else '{}'::text[]
    end,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'homeroom_class', ''),
      nullif(new.raw_user_meta_data ->> 'waliKelasClass', '')
    ),
    now()
  )
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    avatar_url = excluded.avatar_url,
    updated_at = now();
  return new;
end;
$$;

revoke all on function public.sync_classify_teacher_profile() from public, anon, authenticated;
drop trigger if exists on_auth_user_sync_classify_teacher_profile on auth.users;
create trigger on_auth_user_sync_classify_teacher_profile
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.sync_classify_teacher_profile();

-- Existing Auth users are added too, so the directory works for accounts already created.
insert into public.classify_teacher_profiles (
  user_id, display_name, avatar_url, subjects, homeroom_class, updated_at
)
select
  u.id,
  coalesce(
    nullif(u.raw_user_meta_data ->> 'full_name', ''),
    nullif(u.raw_user_meta_data ->> 'name', ''),
    initcap(replace(replace(split_part(coalesce(u.email, 'Teacher'), '@', 1), '.', ' '), '_', ' '))
  ),
  nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
  case
    when jsonb_typeof(u.raw_user_meta_data -> 'subjects') = 'array'
    then array(select jsonb_array_elements_text(u.raw_user_meta_data -> 'subjects'))
    else '{}'::text[]
  end,
  coalesce(
    nullif(u.raw_user_meta_data ->> 'homeroom_class', ''),
    nullif(u.raw_user_meta_data ->> 'waliKelasClass', '')
  ),
  now()
from auth.users as u
on conflict (user_id) do update set
  display_name = excluded.display_name,
  avatar_url = excluded.avatar_url,
  updated_at = now();
