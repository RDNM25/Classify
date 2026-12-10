create table public.classify_push_devices (
  fcm_token text primary key,
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint classify_push_devices_token_length
    check (char_length(fcm_token) between 20 and 4096)
);

create index classify_push_devices_recipient_idx
  on public.classify_push_devices (recipient_user_id);

alter table public.classify_push_devices enable row level security;
revoke all privileges on table public.classify_push_devices from public, anon, authenticated;

create or replace function public.classify_register_push_device(p_fcm_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := (select auth.uid());
  clean_token text := btrim(p_fcm_token);
begin
  if current_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  if clean_token is null or char_length(clean_token) < 20 or char_length(clean_token) > 4096 then
    raise exception 'A valid FCM registration token is required.' using errcode = '22023';
  end if;

  insert into public.classify_push_devices (fcm_token, recipient_user_id)
  values (clean_token, current_user_id)
  on conflict (fcm_token) do update
    set recipient_user_id = excluded.recipient_user_id,
        last_seen_at = now();
end;
$function$;

revoke all privileges on function public.classify_register_push_device(text) from public, anon, authenticated;
grant execute on function public.classify_register_push_device(text) to authenticated;

create or replace function public.classify_unregister_push_device(p_fcm_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  delete from public.classify_push_devices
  where fcm_token = btrim(p_fcm_token)
    and recipient_user_id = current_user_id;
end;
$function$;

revoke all privileges on function public.classify_unregister_push_device(text) from public, anon, authenticated;
grant execute on function public.classify_unregister_push_device(text) to authenticated;
