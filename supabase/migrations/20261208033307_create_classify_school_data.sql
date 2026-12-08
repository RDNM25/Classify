create table if not exists public.schools (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.school_records (
  school_id text not null references public.schools(id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (school_id, collection, id)
);

create index if not exists school_records_collection_idx
  on public.school_records (school_id, collection);

create index if not exists school_records_data_created_idx
  on public.school_records (school_id, collection, (data ->> 'createdAt'));

alter table public.schools enable row level security;
alter table public.school_records enable row level security;

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.schools, public.school_records to authenticated;

create policy "school admins read own school" on public.schools
  for select to authenticated
  using (
    id = (select auth.jwt() -> 'app_metadata' ->> 'schoolId')
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'school-admin'
  );

create policy "school admins update own school" on public.schools
  for update to authenticated
  using (
    id = (select auth.jwt() -> 'app_metadata' ->> 'schoolId')
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'school-admin'
  )
  with check (
    id = (select auth.jwt() -> 'app_metadata' ->> 'schoolId')
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'school-admin'
  );

create policy "school admins manage own records" on public.school_records
  for all to authenticated
  using (
    school_id = (select auth.jwt() -> 'app_metadata' ->> 'schoolId')
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'school-admin'
  )
  with check (
    school_id = (select auth.jwt() -> 'app_metadata' ->> 'schoolId')
    and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'school-admin'
  );
