revoke all privileges on table public.schools, public.school_records
  from public, anon, authenticated, service_role;

grant select, insert, update, delete on table public.schools, public.school_records
  to authenticated, service_role;

drop index if exists public.school_records_collection_idx;
drop index if exists public.school_records_created_at_idx;
