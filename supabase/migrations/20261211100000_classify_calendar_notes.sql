create table if not exists public.calendar_notes (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null default gen_random_uuid()::text,
  note_date date not null,
  content text not null check (char_length(btrim(content)) between 1 and 500),
  color text not null default 'yellow' check (color in ('yellow', 'mint', 'blue', 'pink')),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (school_id, id)
);

create index if not exists calendar_notes_school_date_idx
  on public.calendar_notes (school_id, note_date, created_at);

alter table public.calendar_notes enable row level security;
revoke all privileges on table public.calendar_notes from public, anon, authenticated;
grant select, insert, update, delete on table public.calendar_notes to service_role;

create policy deny_client_access on public.calendar_notes
  for all to anon, authenticated
  using (false)
  with check (false);
