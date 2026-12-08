drop policy if exists "school admins read own school" on public.schools;
drop policy if exists "school admins update own school" on public.schools;
drop policy if exists "school admins manage own records" on public.school_records;

create policy "school admins read own school" on public.schools
  for select to authenticated
  using (
    id = ((select auth.jwt()) -> 'app_metadata' ->> 'schoolId')
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'school-admin'
  );

create policy "school admins update own school" on public.schools
  for update to authenticated
  using (
    id = ((select auth.jwt()) -> 'app_metadata' ->> 'schoolId')
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'school-admin'
  )
  with check (
    id = ((select auth.jwt()) -> 'app_metadata' ->> 'schoolId')
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'school-admin'
  );

create policy "school admins manage own records" on public.school_records
  for all to authenticated
  using (
    school_id = ((select auth.jwt()) -> 'app_metadata' ->> 'schoolId')
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'school-admin'
  )
  with check (
    school_id = ((select auth.jwt()) -> 'app_metadata' ->> 'schoolId')
    and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'school-admin'
  );
