create table if not exists public.classify_user_presence (
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  last_seen_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (user_id, session_id)
);

create index if not exists classify_user_presence_user_seen_idx
  on public.classify_user_presence (user_id, last_seen_at desc);

alter table public.classify_user_presence enable row level security;

revoke all on table public.classify_user_presence from anon, authenticated;
grant all on table public.classify_user_presence to service_role;
grant select, delete on table public.classify_user_presence to authenticated;
grant insert (user_id, session_id) on table public.classify_user_presence to authenticated;
grant update (user_id, session_id) on table public.classify_user_presence to authenticated;

drop policy if exists "Users can read their own presence" on public.classify_user_presence;
create policy "Users can read their own presence"
  on public.classify_user_presence for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own presence" on public.classify_user_presence;
create policy "Users can create their own presence"
  on public.classify_user_presence for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can refresh their own presence" on public.classify_user_presence;
create policy "Users can refresh their own presence"
  on public.classify_user_presence for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can clear their own presence" on public.classify_user_presence;
create policy "Users can clear their own presence"
  on public.classify_user_presence for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.touch_classify_user_presence()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.last_seen_at := pg_catalog.clock_timestamp();
  return new;
end;
$function$;

revoke all on function public.touch_classify_user_presence() from public, anon, authenticated;
drop trigger if exists classify_user_presence_touch on public.classify_user_presence;
create trigger classify_user_presence_touch
  before insert or update on public.classify_user_presence
  for each row execute function public.touch_classify_user_presence();

notify pgrst, 'reload schema';
