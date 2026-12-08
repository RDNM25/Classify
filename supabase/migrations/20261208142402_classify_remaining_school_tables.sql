create table public.agenda (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  title text not null,
  event_type text not null,
  location text,
  description text,
  class_id text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, class_id)
    references public.kelas(school_id, id) on delete restrict
);

create table public.seragam (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  name text not null,
  day text not null,
  description text,
  notes text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id)
);

create table public.jadwal_piket (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  class_id text,
  day_of_week text not null,
  student_names text not null default '',
  notes text,
  status text not null default 'active',
  created_at timestamptz,
  updated_at timestamptz,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id),
  foreign key (school_id, class_id)
    references public.kelas(school_id, id) on delete restrict
);

create table public.audit_logs (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  actor_uid text,
  actor_email text,
  action text not null,
  entity text not null,
  entity_id text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id)
);

create table public.school_seed_state (
  school_id text not null references public.schools(id) on delete cascade,
  id text not null,
  version integer not null default 1,
  seeded_at timestamptz,
  record_counts jsonb not null default '{}'::jsonb,
  data_tambahan jsonb not null default '{}'::jsonb,
  primary key (school_id, id)
);

create index agenda_school_start_idx on public.agenda(school_id, starts_at);
create index agenda_school_class_idx on public.agenda(school_id, class_id);
create index seragam_school_day_idx on public.seragam(school_id, day);
create index jadwal_piket_school_class_idx on public.jadwal_piket(school_id, class_id);
create index audit_logs_school_created_idx on public.audit_logs(school_id, created_at desc);

alter table public.agenda enable row level security;
alter table public.seragam enable row level security;
alter table public.jadwal_piket enable row level security;
alter table public.audit_logs enable row level security;
alter table public.school_seed_state enable row level security;

revoke all on public.agenda, public.seragam, public.jadwal_piket,
  public.audit_logs, public.school_seed_state from anon, authenticated;
grant all on public.agenda, public.seragam, public.jadwal_piket,
  public.audit_logs, public.school_seed_state to service_role;

create policy deny_client_access on public.agenda
  for all to anon, authenticated using (false) with check (false);
create policy deny_client_access on public.seragam
  for all to anon, authenticated using (false) with check (false);
create policy deny_client_access on public.jadwal_piket
  for all to anon, authenticated using (false) with check (false);
create policy deny_client_access on public.audit_logs
  for all to anon, authenticated using (false) with check (false);
create policy deny_client_access on public.school_seed_state
  for all to anon, authenticated using (false) with check (false);

insert into public.agenda (
  school_id, id, title, event_type, location, description, class_id,
  starts_at, ends_at, status, created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'title', id),
  coalesce(data->>'type', 'Kegiatan sekolah'), nullif(data->>'location', ''),
  nullif(data->>'description', ''), nullif(data->>'classId', ''),
  (data->>'startsAt')::timestamptz, nullif(data->>'endsAt', '')::timestamptz,
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['title','type','location','description','classId','className','startsAt','endsAt','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'events'
on conflict (school_id, id) do update set
  title = excluded.title, event_type = excluded.event_type, location = excluded.location,
  description = excluded.description, class_id = excluded.class_id,
  starts_at = excluded.starts_at, ends_at = excluded.ends_at, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.seragam (
  school_id, id, name, day, description, notes, status, created_at, updated_at, data_tambahan
)
select school_id, id, coalesce(data->>'name', id), coalesce(data->>'day', ''),
  nullif(data->>'description', ''), nullif(data->>'notes', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['name','day','description','notes','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'uniforms'
on conflict (school_id, id) do update set
  name = excluded.name, day = excluded.day, description = excluded.description,
  notes = excluded.notes, status = excluded.status, created_at = excluded.created_at,
  updated_at = excluded.updated_at, data_tambahan = excluded.data_tambahan;

insert into public.jadwal_piket (
  school_id, id, class_id, day_of_week, student_names, notes, status,
  created_at, updated_at, data_tambahan
)
select school_id, id, nullif(data->>'classId', ''), coalesce(data->>'dayOfWeek', ''),
  coalesce(data->>'studentNames', ''), nullif(data->>'notes', ''),
  coalesce(data->>'status', 'active'), nullif(data->>'createdAt', '')::timestamptz,
  nullif(data->>'updatedAt', '')::timestamptz,
  data - array['classId','className','dayOfWeek','studentNames','notes','status','createdAt','updatedAt']::text[]
from public.school_records where collection = 'duties'
on conflict (school_id, id) do update set
  class_id = excluded.class_id, day_of_week = excluded.day_of_week,
  student_names = excluded.student_names, notes = excluded.notes, status = excluded.status,
  created_at = excluded.created_at, updated_at = excluded.updated_at,
  data_tambahan = excluded.data_tambahan;

insert into public.audit_logs (
  school_id, id, actor_uid, actor_email, action, entity, entity_id,
  detail, created_at, data_tambahan
)
select school_id, id, nullif(data->>'actorUid', ''), nullif(data->>'actorEmail', ''),
  coalesce(data->>'action', 'unknown'), coalesce(data->>'entity', 'unknown'),
  coalesce(data->>'entityId', id), coalesce(data->'detail', '{}'::jsonb),
  coalesce(nullif(data->>'createdAt', '')::timestamptz, now()),
  data - array['actorUid','actorEmail','action','entity','entityId','detail','createdAt']::text[]
from public.school_records where collection = 'auditLogs'
on conflict (school_id, id) do update set
  actor_uid = excluded.actor_uid, actor_email = excluded.actor_email,
  action = excluded.action, entity = excluded.entity, entity_id = excluded.entity_id,
  detail = excluded.detail, created_at = excluded.created_at,
  data_tambahan = excluded.data_tambahan;

insert into public.school_seed_state (
  school_id, id, version, seeded_at, record_counts, data_tambahan
)
select school_id, id, coalesce(nullif(data->>'version', '')::integer, 1),
  nullif(data->>'seededAt', '')::timestamptz,
  coalesce(data->'recordCounts', '{}'::jsonb),
  data - array['version','seededAt','recordCounts']::text[]
from public.school_records where collection = '_system'
on conflict (school_id, id) do update set
  version = excluded.version, seeded_at = excluded.seeded_at,
  record_counts = excluded.record_counts, data_tambahan = excluded.data_tambahan;
