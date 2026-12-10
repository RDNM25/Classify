create table if not exists public.classify_workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.classify_workspaces enable row level security;

revoke all on table public.classify_workspaces from anon, authenticated;
grant select, insert, update on table public.classify_workspaces to authenticated;

drop policy if exists "Users can read their own Classify workspace" on public.classify_workspaces;
create policy "Users can read their own Classify workspace"
  on public.classify_workspaces for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own Classify workspace" on public.classify_workspaces;
create policy "Users can create their own Classify workspace"
  on public.classify_workspaces for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own Classify workspace" on public.classify_workspaces;
create policy "Users can update their own Classify workspace"
  on public.classify_workspaces for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
