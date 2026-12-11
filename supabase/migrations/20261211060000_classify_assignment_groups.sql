alter table public.tugas
  add column if not exists allow_resubmission boolean not null default false,
  add column if not exists allow_late_submissions boolean not null default false;

create table if not exists public.classify_assignment_groups (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  assignment_id text not null,
  group_name text not null check (char_length(btrim(group_name)) between 1 and 120),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (school_id, assignment_id, id),
  foreign key (school_id, assignment_id)
    references public.tugas (school_id, id) on delete cascade
);

alter table public.classify_assignment_groups
  add column if not exists is_archived boolean not null default false;

drop index if exists public.classify_assignment_groups_name_key;
create unique index classify_assignment_groups_name_key
  on public.classify_assignment_groups (school_id, assignment_id, lower(group_name))
  where not is_archived;

alter table public.classify_assignment_group_members
  add column if not exists group_id uuid;

with group_names as (
  select
    school_id,
    assignment_id,
    lower(btrim(group_name)) as name_key,
    min(btrim(group_name)) as group_name
  from public.classify_assignment_group_members
  group by school_id, assignment_id, lower(btrim(group_name))
)
insert into public.classify_assignment_groups (school_id, assignment_id, group_name, sort_order)
select
  group_names.school_id,
  group_names.assignment_id,
  group_names.group_name,
  row_number() over (partition by group_names.school_id, group_names.assignment_id order by group_names.name_key)::integer
from group_names
on conflict do nothing;

update public.classify_assignment_group_members as group_member
set group_id = assignment_group.id
from public.classify_assignment_groups as assignment_group
where assignment_group.school_id = group_member.school_id
  and assignment_group.assignment_id = group_member.assignment_id
  and lower(btrim(assignment_group.group_name)) = lower(btrim(group_member.group_name))
  and group_member.group_id is null;

alter table public.classify_assignment_group_members
  alter column group_id set not null,
  drop constraint if exists classify_assignment_group_members_group_fk,
  add constraint classify_assignment_group_members_group_fk
    foreign key (school_id, assignment_id, group_id)
    references public.classify_assignment_groups (school_id, assignment_id, id) on delete cascade;

create index if not exists classify_assignment_group_members_group_idx
  on public.classify_assignment_group_members (school_id, assignment_id, group_id);

alter table public.classify_assignment_submissions
  add column if not exists group_id uuid;

with legacy_group_submissions as (
  select
    submission.id,
    group_member.group_id,
    row_number() over (
      partition by group_member.school_id, group_member.assignment_id, group_member.group_id
      order by submission.submitted_at desc, submission.id desc
    ) as group_rank
  from public.classify_assignment_submissions as submission
  join public.tugas as assignment
    on assignment.school_id = submission.school_id
   and assignment.id = submission.assignment_id
   and assignment.work_mode = 'group'
  join public.classify_assignment_group_members as group_member
    on group_member.school_id = submission.school_id
   and group_member.assignment_id = submission.assignment_id
   and group_member.student_id = submission.student_id
  where submission.group_id is null
)
update public.classify_assignment_submissions as submission
set group_id = legacy_group_submissions.group_id
from legacy_group_submissions
where legacy_group_submissions.id = submission.id
  and legacy_group_submissions.group_rank = 1;

alter table public.classify_assignment_submissions
  drop constraint if exists classify_assignment_submissions_school_assignment_student_key;

create unique index if not exists classify_assignment_submissions_individual_key
  on public.classify_assignment_submissions (school_id, assignment_id, student_id)
  where group_id is null;

alter table public.classify_assignment_submissions
  drop constraint if exists classify_assignment_submissions_group_fk;
alter table public.classify_assignment_submissions
  add constraint classify_assignment_submissions_group_fk
  foreign key (school_id, assignment_id, group_id)
  references public.classify_assignment_groups (school_id, assignment_id, id)
  on delete restrict;

create unique index if not exists classify_assignment_submissions_group_key
  on public.classify_assignment_submissions (school_id, assignment_id, group_id)
  where group_id is not null;

alter table public.classify_assignment_groups enable row level security;
alter table public.classify_assignment_group_members enable row level security;
revoke all privileges on table public.classify_assignment_groups from public, anon, authenticated;
revoke all privileges on table public.classify_assignment_group_members from public, anon, authenticated;

create or replace function public.classify_publish_assignment_managed(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric,
  p_work_mode text,
  p_groups jsonb,
  p_allow_resubmission boolean default false,
  p_allow_late_submissions boolean default false,
  p_storage_path text default null,
  p_original_file_name text default null,
  p_content_type text default null,
  p_size_bytes bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  publish_result jsonb;
  assignment_key text;
  school_key text;
  assignment_year text;
  group_row jsonb;
  group_key uuid;
  group_name text;
  member_ids text[];
  member_count integer;
  group_order integer := 0;
  notification_count integer;
begin
  if lower(btrim(coalesce(p_work_mode, 'individual'))) = 'group' then
    if jsonb_typeof(p_groups) is distinct from 'array' then
      raise exception 'Add at least one group and select its members.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_groups) = 0 then
      raise exception 'Add at least one group and select its members.' using errcode = '22023';
    end if;
  end if;

  if lower(btrim(coalesce(p_work_mode, 'individual'))) <> 'group'
    and jsonb_typeof(coalesce(p_groups, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'Group assignments must be a list.' using errcode = '22023';
  end if;

  publish_result := public.classify_publish_assignment(
    p_class_id, p_subject_id, p_title, p_description, p_kind, p_due_at,
    p_max_score, p_work_mode, p_storage_path, p_original_file_name,
    p_content_type, p_size_bytes
  );
  assignment_key := publish_result ->> 'assignmentId';

  select assignment.school_id, assignment.tahun_ajaran
  into school_key, assignment_year
  from public.tugas as assignment
  where assignment.id = assignment_key
    and assignment.kelas_id = p_class_id
  limit 1;

  if school_key is null then
    raise exception 'The published assignment could not be found.' using errcode = 'P0002';
  end if;

  update public.tugas as assignment
  set allow_resubmission = coalesce(p_allow_resubmission, false),
      allow_late_submissions = coalesce(p_allow_late_submissions, false)
  where assignment.school_id = school_key
    and assignment.id = assignment_key;

  if lower(btrim(coalesce(p_work_mode, 'individual'))) = 'group' then
    for group_row in
      select item.value
      from jsonb_array_elements(p_groups) with ordinality as item(value, position)
      order by item.position
    loop
      group_name := btrim(coalesce(group_row ->> 'name', ''));
      if char_length(group_name) not between 1 and 120 then
        raise exception 'Each group needs a name of up to 120 characters.' using errcode = '22023';
      end if;
      if jsonb_typeof(group_row -> 'studentIds') is distinct from 'array' then
        raise exception 'Choose members for each group.' using errcode = '22023';
      end if;

      select array_agg(nullif(btrim(member.value), '') order by member.position)
      into member_ids
      from jsonb_array_elements_text(group_row -> 'studentIds') with ordinality as member(value, position);

      if coalesce(cardinality(member_ids), 0) = 0 or array_position(member_ids, null) is not null then
        raise exception 'Choose at least one valid student for each group.' using errcode = '22023';
      end if;
      if cardinality(member_ids) <> (select count(distinct member_id) from unnest(member_ids) as chosen(member_id)) then
        raise exception 'A student cannot be listed more than once in a group.' using errcode = '22023';
      end if;

      select count(distinct student.id)::integer
      into member_count
      from unnest(member_ids) as selected(student_id)
      join public.pengguna as student
        on student.school_id = school_key
       and student.id = selected.student_id
       and student.status = 'active'
       and lower(student.role) in ('siswa', 'student')
      join public.pengguna_kelas as membership
        on membership.school_id = student.school_id
       and membership.pengguna_id = student.id
       and membership.kelas_id = p_class_id
       and membership.peran = 'siswa'
       and membership.is_primary
       and (
         nullif(membership.tahun_ajaran, '') is null
         or nullif(assignment_year, '') is null
         or membership.tahun_ajaran = assignment_year
       );

      if member_count <> cardinality(member_ids) then
        raise exception 'Every group member must be an active student in the selected class.' using errcode = '22023';
      end if;

      group_order := group_order + 1;
      insert into public.classify_assignment_groups (school_id, assignment_id, group_name, sort_order)
      values (school_key, assignment_key, group_name, group_order)
      returning id into group_key;

      insert into public.classify_assignment_group_members (school_id, assignment_id, group_id, student_id, group_name)
      select school_key, assignment_key, group_key, selected.student_id, group_name
      from unnest(member_ids) as selected(student_id);
    end loop;

    delete from public.classify_notifications as notification
    where notification.school_id = school_key
      and notification.assignment_id = assignment_key
      and not exists (
        select 1
        from public.classify_assignment_group_members as group_member
        join public.pengguna as student
          on student.school_id = group_member.school_id
         and student.id = group_member.student_id
        where group_member.school_id = notification.school_id
          and group_member.assignment_id = notification.assignment_id
          and student.auth_uid = notification.recipient_user_id::text
      );

    select count(*)::integer
    into notification_count
    from public.classify_notifications as notification
    where notification.school_id = school_key
      and notification.assignment_id = assignment_key;

    publish_result := jsonb_set(publish_result, '{notificationsSent}', to_jsonb(notification_count), true);
  end if;

  return publish_result || jsonb_build_object(
    'allowResubmission', coalesce(p_allow_resubmission, false),
    'allowLateSubmissions', coalesce(p_allow_late_submissions, false),
    'groupsCreated', group_order
  );
end;
$function$;

revoke all privileges on function public.classify_publish_assignment_managed(text, text, text, text, text, timestamptz, numeric, text, jsonb, boolean, boolean, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.classify_publish_assignment_managed(text, text, text, text, text, timestamptz, numeric, text, jsonb, boolean, boolean, text, text, text, bigint)
  to authenticated;

create or replace function public.classify_resolve_assignment_group_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  resolved_group_id uuid;
  next_sort_order integer;
begin
  if new.group_id is not null then
    return new;
  end if;

  select assignment_group.id
  into resolved_group_id
  from public.classify_assignment_groups as assignment_group
  where assignment_group.school_id = new.school_id
    and assignment_group.assignment_id = new.assignment_id
    and lower(assignment_group.group_name) = lower(btrim(new.group_name))
    and not assignment_group.is_archived
  limit 1;

  if resolved_group_id is null then
    select coalesce(max(assignment_group.sort_order), 0) + 1
    into next_sort_order
    from public.classify_assignment_groups as assignment_group
    where assignment_group.school_id = new.school_id
      and assignment_group.assignment_id = new.assignment_id
      and not assignment_group.is_archived;

    insert into public.classify_assignment_groups (school_id, assignment_id, group_name, sort_order)
    values (new.school_id, new.assignment_id, btrim(new.group_name), next_sort_order)
    returning id into resolved_group_id;
  end if;

  new.group_id := resolved_group_id;
  new.group_name := btrim(new.group_name);
  return new;
end;
$function$;

revoke all privileges on function public.classify_resolve_assignment_group_member() from public, anon, authenticated;
drop trigger if exists classify_resolve_assignment_group_member on public.classify_assignment_group_members;
create trigger classify_resolve_assignment_group_member
  before insert or update of group_id, group_name
  on public.classify_assignment_group_members
  for each row execute function public.classify_resolve_assignment_group_member();

create or replace function public.classify_teacher_assignment_groups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
begin
  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object('assignmentId', assignment.id, 'groups', assignment_groups.groups)
      order by assignment.created_at desc, assignment.id
    )
    from public.tugas as assignment
    join public.kelas as class
      on class.school_id = assignment.school_id
     and class.id = assignment.kelas_id
     and class.status = 'active'
    cross join lateral (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', assignment_group.id::text,
          'name', assignment_group.group_name,
          'studentIds', coalesce(roster.student_ids, '[]'::jsonb),
          'members', coalesce(roster.members, '[]'::jsonb)
        ) order by assignment_group.sort_order, assignment_group.created_at, assignment_group.id
      ), '[]'::jsonb) as groups
      from public.classify_assignment_groups as assignment_group
      left join lateral (
        select
          jsonb_agg(group_member.student_id order by member.nama, member.id) as student_ids,
          jsonb_agg(jsonb_build_object(
            'id', member.id,
            'name', member.nama,
            'nis', coalesce(member.nis, '')
          ) order by member.nama, member.id) as members
        from public.classify_assignment_group_members as group_member
        join public.pengguna as member
          on member.school_id = group_member.school_id
         and member.id = group_member.student_id
        where group_member.school_id = assignment_group.school_id
          and group_member.assignment_id = assignment_group.assignment_id
          and group_member.group_id = assignment_group.id
      ) as roster on true
      where assignment_group.school_id = assignment.school_id
        and assignment_group.assignment_id = assignment.id
        and not assignment_group.is_archived
    ) as assignment_groups
    where assignment.school_id = teacher_school_id
      and assignment.status = 'active'
      and assignment.work_mode = 'group'
      and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_teacher_assignment_groups() from public, anon, authenticated;
grant execute on function public.classify_teacher_assignment_groups() to authenticated;

create or replace function public.classify_update_teacher_assignment_groups(
  p_assignment_id text,
  p_groups jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
  assignment_class_id text;
  assignment_year text;
  assignment_mode text;
  group_row jsonb;
  group_key uuid;
  desired_group_name text;
  member_ids text[];
  group_order integer := 0;
begin
  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_groups) is distinct from 'array' then
    raise exception 'Groups must be sent as a list.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_groups) = 0 then
    raise exception 'Keep at least one group and select its members.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) as item(value)
    where char_length(btrim(coalesce(item.value ->> 'name', ''))) not between 1 and 120
       or jsonb_typeof(item.value -> 'studentIds') is distinct from 'array'
       or case
         when jsonb_typeof(item.value -> 'studentIds') = 'array'
           then jsonb_array_length(item.value -> 'studentIds') = 0
         else false
       end
  ) then
    raise exception 'Each group needs a name and at least one member.' using errcode = '22023';
  end if;
  if exists (
    select lower(btrim(item.value ->> 'name'))
    from jsonb_array_elements(p_groups) as item(value)
    group by lower(btrim(item.value ->> 'name'))
    having count(*) > 1
  ) then
    raise exception 'Group names must be unique within the assignment.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) as item(value)
    where nullif(btrim(item.value ->> 'id'), '') is not null
      and btrim(item.value ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'A group identifier is invalid.' using errcode = '22023';
  end if;
  if exists (
    select nullif(btrim(item.value ->> 'id'), '')::uuid
    from jsonb_array_elements(p_groups) as item(value)
    where nullif(btrim(item.value ->> 'id'), '') is not null
    group by nullif(btrim(item.value ->> 'id'), '')::uuid
    having count(*) > 1
  ) then
    raise exception 'A group cannot be listed more than once.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_groups) as item(value)
    cross join lateral jsonb_array_elements_text(item.value -> 'studentIds') as selected(student_id)
    where btrim(selected.student_id) = ''
  ) then
    raise exception 'Every group member must have a valid student account.' using errcode = '22023';
  end if;
  if exists (
    select btrim(selected.student_id)
    from jsonb_array_elements(p_groups) as item(value)
    cross join lateral jsonb_array_elements_text(item.value -> 'studentIds') as selected(student_id)
    group by btrim(selected.student_id)
    having count(*) > 1
  ) then
    raise exception 'A student can belong to only one group for this assignment.' using errcode = '22023';
  end if;

  select assignment.kelas_id, assignment.tahun_ajaran, assignment.work_mode
  into assignment_class_id, assignment_year, assignment_mode
  from public.tugas as assignment
  join public.kelas as class
    on class.school_id = assignment.school_id
   and class.id = assignment.kelas_id
   and class.status = 'active'
  where assignment.school_id = teacher_school_id
    and assignment.id = p_assignment_id
    and assignment.status = 'active'
    and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
  for update of assignment;

  if assignment_class_id is null or assignment_mode <> 'group' then
    raise exception 'This group assignment is unavailable to your account.' using errcode = '42501';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_groups) as item(value)
    where nullif(btrim(item.value ->> 'id'), '') is not null
      and not exists (
        select 1
        from public.classify_assignment_groups as existing_group
        where existing_group.school_id = teacher_school_id
          and existing_group.assignment_id = p_assignment_id
          and existing_group.id = nullif(btrim(item.value ->> 'id'), '')::uuid
          and not existing_group.is_archived
      )
  ) then
    raise exception 'A group no longer belongs to this assignment.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_groups) as item(value)
    cross join lateral jsonb_array_elements_text(item.value -> 'studentIds') as selected(student_id)
    left join public.pengguna as student
      on student.school_id = teacher_school_id
     and student.id = btrim(selected.student_id)
     and student.status = 'active'
     and lower(student.role) in ('siswa', 'student')
    left join public.pengguna_kelas as membership
      on membership.school_id = student.school_id
     and membership.pengguna_id = student.id
     and membership.kelas_id = assignment_class_id
     and membership.peran = 'siswa'
     and membership.is_primary
     and (nullif(membership.tahun_ajaran, '') is null or nullif(assignment_year, '') is null or membership.tahun_ajaran = assignment_year)
    where student.id is null or membership.pengguna_id is null
  ) then
    raise exception 'Every group member must be an active student in the selected class.' using errcode = '22023';
  end if;

  update public.classify_assignment_groups as assignment_group
  set is_archived = true
  where assignment_group.school_id = teacher_school_id
    and assignment_group.assignment_id = p_assignment_id
    and not assignment_group.is_archived
    and not exists (
      select 1
      from jsonb_array_elements(p_groups) as item(value)
      where nullif(btrim(item.value ->> 'id'), '') is not null
        and assignment_group.id = nullif(btrim(item.value ->> 'id'), '')::uuid
    )
    and exists (
      select 1
      from public.classify_assignment_submissions as submission
      where submission.school_id = assignment_group.school_id
        and submission.assignment_id = assignment_group.assignment_id
        and submission.group_id = assignment_group.id
    );

  delete from public.classify_assignment_group_members as group_member
  using public.classify_assignment_groups as assignment_group
  where assignment_group.school_id = group_member.school_id
    and assignment_group.assignment_id = group_member.assignment_id
    and assignment_group.id = group_member.group_id
    and assignment_group.school_id = teacher_school_id
    and assignment_group.assignment_id = p_assignment_id
    and assignment_group.is_archived;

  delete from public.classify_assignment_groups as assignment_group
  where assignment_group.school_id = teacher_school_id
    and assignment_group.assignment_id = p_assignment_id
    and not assignment_group.is_archived
    and not exists (
      select 1
      from jsonb_array_elements(p_groups) as item(value)
      where nullif(btrim(item.value ->> 'id'), '') is not null
        and assignment_group.id = nullif(btrim(item.value ->> 'id'), '')::uuid
    )
    and not exists (
      select 1
      from public.classify_assignment_submissions as submission
      where submission.school_id = assignment_group.school_id
        and submission.assignment_id = assignment_group.assignment_id
        and submission.group_id = assignment_group.id
    );

  delete from public.classify_assignment_group_members as group_member
  where group_member.school_id = teacher_school_id
    and group_member.assignment_id = p_assignment_id;

  update public.classify_assignment_groups as assignment_group
  set group_name = '__reconcile__' || replace(assignment_group.id::text, '-', '')
  where assignment_group.school_id = teacher_school_id
    and assignment_group.assignment_id = p_assignment_id
    and not assignment_group.is_archived
    and exists (
      select 1
      from jsonb_array_elements(p_groups) as item(value)
      where nullif(btrim(item.value ->> 'id'), '') is not null
        and assignment_group.id = nullif(btrim(item.value ->> 'id'), '')::uuid
    );

  for group_row in
    select item.value
    from jsonb_array_elements(p_groups) with ordinality as item(value, position)
    order by item.position
  loop
    desired_group_name := btrim(group_row ->> 'name');
    group_key := nullif(btrim(group_row ->> 'id'), '')::uuid;
    select array_agg(nullif(btrim(member.value), '') order by member.position)
    into member_ids
    from jsonb_array_elements_text(group_row -> 'studentIds') with ordinality as member(value, position);

    group_order := group_order + 1;
    if group_key is null then
      insert into public.classify_assignment_groups (school_id, assignment_id, group_name, sort_order)
      values (teacher_school_id, p_assignment_id, desired_group_name, group_order)
      returning id into group_key;
    else
      update public.classify_assignment_groups as assignment_group
      set group_name = desired_group_name,
          sort_order = group_order,
          is_archived = false
      where assignment_group.school_id = teacher_school_id
        and assignment_group.assignment_id = p_assignment_id
        and assignment_group.id = group_key;
    end if;

    insert into public.classify_assignment_group_members (school_id, assignment_id, group_id, student_id, group_name)
    select teacher_school_id, p_assignment_id, group_key, selected.student_id, desired_group_name
    from unnest(member_ids) as selected(student_id);
  end loop;

  return jsonb_build_object('assignmentId', p_assignment_id, 'groupsSaved', group_order);
end;
$function$;

revoke all privileges on function public.classify_update_teacher_assignment_groups(text, jsonb) from public, anon, authenticated;
grant execute on function public.classify_update_teacher_assignment_groups(text, jsonb) to authenticated;

create or replace function public.classify_enforce_teacher_assigned_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  assignment_mode text;
  assigned_group_id uuid;
  assigned_group_name text;
  assigned_group_members text;
begin
  select assignment.work_mode
  into assignment_mode
  from public.tugas as assignment
  where assignment.school_id = new.school_id
    and assignment.id = new.assignment_id;

  if assignment_mode = 'group' then
    select assignment_group.id, assignment_group.group_name
    into assigned_group_id, assigned_group_name
    from public.classify_assignment_group_members as group_member
    join public.classify_assignment_groups as assignment_group
      on assignment_group.school_id = group_member.school_id
     and assignment_group.assignment_id = group_member.assignment_id
     and assignment_group.id = group_member.group_id
    where group_member.school_id = new.school_id
      and group_member.assignment_id = new.assignment_id
      and group_member.student_id = new.student_id
      and not assignment_group.is_archived
    for update of assignment_group;

    if assigned_group_id is null then
      raise exception 'This group assignment was not assigned to your account.' using errcode = '42501';
    end if;

    select string_agg(
      member.nama || ' (' || case
        when nullif(btrim(coalesce(member.nis, '')), '') is null then member.id
        else 'NIS ' || btrim(member.nis)
      end || ')',
      ', ' order by member.nama, member.id
    )
    into assigned_group_members
    from public.classify_assignment_group_members as group_member
    join public.pengguna as member
      on member.school_id = group_member.school_id
     and member.id = group_member.student_id
    where group_member.school_id = new.school_id
      and group_member.assignment_id = new.assignment_id
      and group_member.group_id = assigned_group_id;

    new.group_id := assigned_group_id;
    new.group_name := assigned_group_name;
    new.group_members := coalesce(assigned_group_members, '');
  else
    new.group_id := null;
    new.group_name := null;
    new.group_members := null;
  end if;

  return new;
end;
$function$;

revoke all privileges on function public.classify_enforce_teacher_assigned_group() from public, anon, authenticated;
drop trigger if exists classify_enforce_teacher_assigned_group on public.classify_assignment_submissions;
create trigger classify_enforce_teacher_assigned_group
  before insert or update
  on public.classify_assignment_submissions
  for each row execute function public.classify_enforce_teacher_assigned_group();

create or replace function public.classify_mobile_student_assignments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  student_profile_id text;
  student_school_id text;
  student_user_id uuid := (select auth.uid());
  student_class_id text;
  student_school_year text;
begin
  if student_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select student.id, student.school_id
  into student_profile_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = student_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_profile_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = '42501';
  end if;

  select class.id, membership.tahun_ajaran
  into student_class_id, student_school_year
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_profile_id
    and membership.peran = 'siswa'
    and membership.is_primary
  order by membership.tahun_ajaran desc, class.nama_kelas
  limit 1;

  return jsonb_build_object(
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', assignment.id,
        'title', assignment.judul_tugas,
        'description', coalesce(assignment.deskripsi, ''),
        'kind', assignment.jenis,
        'workMode', coalesce(assignment.work_mode, 'individual'),
        'subject', subject.nama_mapel,
        'teacher', coalesce(teacher.nama, ''),
        'maxScore', assignment.nilai_maksimal,
        'dueAt', assignment.tanggal_deadline,
        'allowResubmission', coalesce(assignment.allow_resubmission, false),
        'allowLateSubmissions', coalesce(assignment.allow_late_submissions, false),
        'submissionStatus', coalesce(submission.status, ''),
        'answer', coalesce(submission.answer_text, ''),
        'groupId', assignment_group.id,
        'groupName', coalesce(assignment_group.group_name, ''),
        'groupMembers', coalesce(group_roster.member_names, ''),
        'representativeName', coalesce(representative.nama, ''),
        'submittedByCurrentUser', coalesce(submission.student_user_id = student_user_id, false),
        'score', submission.score,
        'feedback', coalesce(submission.feedback, ''),
        'submittedAt', submission.submitted_at,
        'gradedAt', submission.graded_at,
        'attachment', case when attachment.id is null then null else jsonb_build_object(
          'assignmentId', assignment.id,
          'originalFileName', attachment.original_file_name,
          'contentType', attachment.content_type,
          'sizeBytes', attachment.size_bytes,
          'storagePath', attachment.storage_path
        ) end
      ) order by assignment.tanggal_deadline nulls last, assignment.created_at desc)
      from public.tugas as assignment
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
       and subject.status = 'active'
      left join public.pengguna as teacher
        on teacher.school_id = assignment.school_id
       and teacher.id = assignment.guru_id
      left join public.classify_assignment_group_members as group_member
        on assignment.work_mode = 'group'
       and group_member.school_id = assignment.school_id
       and group_member.assignment_id = assignment.id
       and group_member.student_id = student_profile_id
      left join public.classify_assignment_groups as assignment_group
        on assignment_group.school_id = group_member.school_id
       and assignment_group.assignment_id = group_member.assignment_id
       and assignment_group.id = group_member.group_id
       and not assignment_group.is_archived
      left join lateral (
        select string_agg(
          member.nama || ' (' || case when nullif(btrim(coalesce(member.nis, '')), '') is null then member.id else 'NIS ' || btrim(member.nis) end || ')',
          ', ' order by member.nama, member.id
        ) as member_names
        from public.classify_assignment_group_members as roster_member
        join public.pengguna as member
          on member.school_id = roster_member.school_id
         and member.id = roster_member.student_id
        where roster_member.school_id = assignment_group.school_id
          and roster_member.assignment_id = assignment_group.assignment_id
          and roster_member.group_id = assignment_group.id
      ) as group_roster on true
      left join public.classify_assignment_submissions as submission
        on submission.school_id = assignment.school_id
       and submission.assignment_id = assignment.id
       and (
         (assignment.work_mode = 'group' and submission.group_id = assignment_group.id)
         or (coalesce(assignment.work_mode, 'individual') <> 'group'
           and submission.group_id is null
           and submission.student_id = student_profile_id
           and submission.student_user_id = student_user_id)
       )
      left join public.pengguna as representative
        on representative.school_id = submission.school_id
       and representative.id = submission.student_id
      left join public.classify_assignment_attachments as attachment
        on attachment.school_id = assignment.school_id
       and attachment.assignment_id = assignment.id
      where assignment.school_id = student_school_id
        and assignment.kelas_id = student_class_id
        and assignment.status = 'active'
        and (
          nullif(student_school_year, '') is null
          or nullif(assignment.tahun_ajaran, '') is null
          or assignment.tahun_ajaran = student_school_year
        )
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all privileges on function public.classify_mobile_student_assignments() from public, anon, authenticated;
grant execute on function public.classify_mobile_student_assignments() to authenticated;

create or replace function public.classify_mobile_submit_assignment(
  p_assignment_id text,
  p_answer text,
  p_group_name text default null,
  p_group_members text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  request_user_id uuid := (select auth.uid());
  student_profile_id text;
  student_school_id text;
  student_class_id text;
  assignment_row public.tugas%rowtype;
  assignment_group_id uuid;
  assignment_group_name text;
  assignment_group_members text;
  submission_id uuid;
  existing_status text;
  clean_answer text := btrim(coalesce(p_answer, ''));
begin
  if request_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;
  if clean_answer = '' or char_length(clean_answer) > 10000 then
    raise exception 'Write an answer of up to 10,000 characters before submitting.' using errcode = '22023';
  end if;

  select student.id, student.school_id
  into student_profile_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = request_user_id::text
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  order by student.school_id, student.id
  limit 1;

  if student_profile_id is null then
    raise exception 'No active student profile is linked to this sign-in.' using errcode = '42501';
  end if;

  select task.*
  into assignment_row
  from public.tugas as task
  where task.school_id = student_school_id
    and task.id = p_assignment_id
    and task.status = 'active'
  limit 1
  for share of task;

  if not found or lower(btrim(coalesce(assignment_row.jenis, ''))) not in ('tugas', 'assignment', 'homework') then
    raise exception 'This assignment is no longer available for submission.' using errcode = 'P0002';
  end if;

  select class.id
  into student_class_id
  from public.pengguna_kelas as membership
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active'
  where membership.school_id = student_school_id
    and membership.pengguna_id = student_profile_id
    and membership.peran = 'siswa'
    and membership.kelas_id = assignment_row.kelas_id
    and membership.is_primary
    and (
      nullif(membership.tahun_ajaran, '') is null
      or nullif(assignment_row.tahun_ajaran, '') is null
      or membership.tahun_ajaran = assignment_row.tahun_ajaran
    )
  limit 1;

  if student_class_id is null then
    raise exception 'This assignment is not assigned to your active class.' using errcode = '42501';
  end if;
  if not coalesce(assignment_row.allow_late_submissions, false)
    and assignment_row.tanggal_deadline is not null
    and now() > assignment_row.tanggal_deadline then
    raise exception 'The deadline for this assignment has passed.' using errcode = '55000';
  end if;

  if coalesce(assignment_row.work_mode, 'individual') = 'group' then
    select assignment_group.id, assignment_group.group_name
    into assignment_group_id, assignment_group_name
    from public.classify_assignment_group_members as group_member
    join public.classify_assignment_groups as assignment_group
      on assignment_group.school_id = group_member.school_id
     and assignment_group.assignment_id = group_member.assignment_id
     and assignment_group.id = group_member.group_id
     and not assignment_group.is_archived
    where group_member.school_id = student_school_id
      and group_member.assignment_id = assignment_row.id
      and group_member.student_id = student_profile_id
    for update of assignment_group;

    if assignment_group_id is null then
      raise exception 'Your teacher has not assigned you to a group for this assignment.' using errcode = '42501';
    end if;

    select string_agg(
      member.nama || ' (' || case when nullif(btrim(coalesce(member.nis, '')), '') is null then member.id else 'NIS ' || btrim(member.nis) end || ')',
      ', ' order by member.nama, member.id
    )
    into assignment_group_members
    from public.classify_assignment_group_members as group_member
    join public.pengguna as member
      on member.school_id = group_member.school_id
     and member.id = group_member.student_id
    where group_member.school_id = student_school_id
      and group_member.assignment_id = assignment_row.id
      and group_member.group_id = assignment_group_id;
  else
    perform 1
    from public.pengguna as student
    where student.school_id = student_school_id
      and student.id = student_profile_id
    for update;
  end if;

  select submission.id, submission.status
  into submission_id, existing_status
  from public.classify_assignment_submissions as submission
  where submission.school_id = student_school_id
    and submission.assignment_id = assignment_row.id
    and (
      (assignment_group_id is not null and submission.group_id = assignment_group_id)
      or (assignment_group_id is null and submission.group_id is null and submission.student_id = student_profile_id)
    )
  for update;

  if submission_id is not null then
    if existing_status = 'graded' then
      raise exception 'This submission has already been graded.' using errcode = '55000';
    end if;
    if not coalesce(assignment_row.allow_resubmission, false) then
      raise exception 'A submission has already been recorded for this assignment.' using errcode = '55000';
    end if;

    update public.classify_assignment_submissions as submission
    set student_id = student_profile_id,
        student_user_id = request_user_id,
        answer_text = clean_answer,
        group_id = assignment_group_id,
        group_name = assignment_group_name,
        group_members = assignment_group_members,
        status = 'submitted',
        score = null,
        feedback = '',
        submitted_at = now(),
        graded_at = null,
        graded_by = null,
        updated_at = now()
    where submission.id = submission_id;
  else
    insert into public.classify_assignment_submissions (
      school_id, assignment_id, student_id, student_user_id, answer_text,
      group_id, group_name, group_members, status, submitted_at, updated_at
    ) values (
      student_school_id, assignment_row.id, student_profile_id, request_user_id, clean_answer,
      assignment_group_id, assignment_group_name, assignment_group_members, 'submitted', now(), now()
    ) returning id into submission_id;
  end if;

  insert into public.audit_logs (
    school_id, id, actor_uid, actor_email, action, entity, entity_id, detail
  )
  select
    student_school_id,
    'assignment-submission-' || gen_random_uuid()::text,
    request_user_id::text,
    coalesce(app_user.email, ''),
    case when assignment_group_id is null then 'submit' else 'submit_for_group' end,
    'assignment_submission',
    submission_id::text,
    jsonb_build_object('assignmentId', assignment_row.id, 'studentId', student_profile_id, 'groupId', assignment_group_id)
  from auth.users as app_user
  where app_user.id = request_user_id;

  return jsonb_build_object(
    'submissionId', submission_id,
    'assignmentId', assignment_row.id,
    'groupId', assignment_group_id,
    'representativeId', student_profile_id,
    'representativeName', (select student.nama from public.pengguna as student where student.school_id = student_school_id and student.id = student_profile_id),
    'status', 'submitted',
    'submittedAt', now()
  );
end;
$function$;

revoke all privileges on function public.classify_mobile_submit_assignment(text, text, text, text) from public, anon, authenticated;
grant execute on function public.classify_mobile_submit_assignment(text, text, text, text) to authenticated;

create or replace function public.classify_get_teacher_assignment_submissions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  teacher_id text;
  teacher_school_id text;
begin
  select teacher.id, teacher.school_id
  into teacher_id, teacher_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', result.id,
      'assignmentId', result.assignment_id,
      'assignmentTitle', result.assignment_title,
      'workMode', result.work_mode,
      'studentId', result.student_id,
      'studentName', result.student_name,
      'representativeNis', result.representative_nis,
      'representativeAccount', result.representative_account,
      'groupId', result.group_id,
      'classId', result.class_id,
      'className', result.class_name,
      'subjectId', result.subject_id,
      'subject', result.subject_name,
      'answer', result.answer,
      'groupName', result.group_name,
      'groupMembers', result.group_members,
      'status', result.status,
      'submittedAt', result.submitted_at,
      'score', result.score,
      'maxScore', result.max_score,
      'feedback', result.feedback,
      'gradedAt', result.graded_at
    ) order by result.assignment_created_at desc, result.submitted_at desc nulls last, result.group_name, result.student_name)
    from (
      select
        coalesce(submission.id::text, 'pending-group-' || assignment_group.id::text) as id,
        assignment.id as assignment_id,
        assignment.judul_tugas as assignment_title,
        'group'::text as work_mode,
        coalesce(representative.id, '') as student_id,
        coalesce(representative.nama, '') as student_name,
        coalesce(representative.nis, '') as representative_nis,
        coalesce(representative_account.email, '') as representative_account,
        assignment_group.id::text as group_id,
        class.id as class_id,
        class.nama_kelas as class_name,
        subject.id as subject_id,
        subject.nama_mapel as subject_name,
        coalesce(submission.answer_text, '') as answer,
        coalesce(nullif(submission.group_name, ''), assignment_group.group_name) as group_name,
        coalesce(nullif(submission.group_members, ''), roster.member_names, '') as group_members,
        coalesce(submission.status, 'not_submitted') as status,
        submission.submitted_at,
        submission.score,
        coalesce(assignment.nilai_maksimal, 100)::numeric as max_score,
        coalesce(submission.feedback, '') as feedback,
        submission.graded_at,
        assignment.created_at as assignment_created_at
      from public.tugas as assignment
      join public.kelas as class
        on class.school_id = assignment.school_id and class.id = assignment.kelas_id and class.status = 'active'
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id and subject.id = assignment.mapel_id and subject.status = 'active'
      join public.classify_assignment_groups as assignment_group
        on assignment_group.school_id = assignment.school_id and assignment_group.assignment_id = assignment.id
      left join public.classify_assignment_submissions as submission
        on submission.school_id = assignment.school_id
       and submission.assignment_id = assignment.id
       and submission.group_id = assignment_group.id
      left join public.pengguna as representative
        on representative.school_id = submission.school_id and representative.id = submission.student_id
      left join auth.users as representative_account
        on representative_account.id = submission.student_user_id
      left join lateral (
        select string_agg(
          member.nama || ' (' || case when nullif(btrim(coalesce(member.nis, '')), '') is null then member.id else 'NIS ' || btrim(member.nis) end || ')',
          ', ' order by member.nama, member.id
        ) as member_names
        from public.classify_assignment_group_members as group_member
        join public.pengguna as member
          on member.school_id = group_member.school_id and member.id = group_member.student_id
        where group_member.school_id = assignment_group.school_id
          and group_member.assignment_id = assignment_group.assignment_id
          and group_member.group_id = assignment_group.id
      ) as roster on true
      where assignment.school_id = teacher_school_id
        and assignment.status = 'active'
        and assignment.work_mode = 'group'
        and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)

      union all

      select
        'unassigned-' || assignment.id || '-' || student.id as id,
        assignment.id as assignment_id,
        assignment.judul_tugas as assignment_title,
        'group'::text as work_mode,
        student.id as student_id,
        student.nama as student_name,
        coalesce(student.nis, '') as representative_nis,
        ''::text as representative_account,
        null::text as group_id,
        class.id as class_id,
        class.nama_kelas as class_name,
        subject.id as subject_id,
        subject.nama_mapel as subject_name,
        ''::text as answer,
        'Not assigned'::text as group_name,
        student.nama || ' (' || case when nullif(btrim(coalesce(student.nis, '')), '') is null then student.id else 'NIS ' || btrim(student.nis) end || ')' as group_members,
        'not_submitted'::text as status,
        null::timestamptz as submitted_at,
        null::numeric as score,
        coalesce(assignment.nilai_maksimal, 100)::numeric as max_score,
        ''::text as feedback,
        null::timestamptz as graded_at,
        assignment.created_at as assignment_created_at
      from public.tugas as assignment
      join public.kelas as class
        on class.school_id = assignment.school_id and class.id = assignment.kelas_id and class.status = 'active'
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id and subject.id = assignment.mapel_id and subject.status = 'active'
      join public.pengguna_kelas as membership
        on membership.school_id = assignment.school_id
       and membership.kelas_id = assignment.kelas_id
       and membership.peran = 'siswa'
       and membership.is_primary
       and (nullif(membership.tahun_ajaran, '') is null or nullif(assignment.tahun_ajaran, '') is null or membership.tahun_ajaran = assignment.tahun_ajaran)
      join public.pengguna as student
        on student.school_id = membership.school_id
       and student.id = membership.pengguna_id
       and student.status = 'active'
       and lower(student.role) in ('siswa', 'student')
      left join public.classify_assignment_group_members as assigned_member
        on assigned_member.school_id = assignment.school_id
       and assigned_member.assignment_id = assignment.id
       and assigned_member.student_id = student.id
      where assignment.school_id = teacher_school_id
        and assignment.status = 'active'
        and assignment.work_mode = 'group'
        and assigned_member.student_id is null
        and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)

      union all

      select
        coalesce(submission.id::text, 'pending-' || assignment.id || '-' || student.id) as id,
        assignment.id as assignment_id,
        assignment.judul_tugas as assignment_title,
        'individual'::text as work_mode,
        student.id as student_id,
        student.nama as student_name,
        coalesce(student.nis, '') as representative_nis,
        coalesce(app_user.email, '') as representative_account,
        null::text as group_id,
        class.id as class_id,
        class.nama_kelas as class_name,
        subject.id as subject_id,
        subject.nama_mapel as subject_name,
        coalesce(submission.answer_text, '') as answer,
        ''::text as group_name,
        ''::text as group_members,
        coalesce(submission.status, 'not_submitted') as status,
        submission.submitted_at,
        submission.score,
        coalesce(assignment.nilai_maksimal, 100)::numeric as max_score,
        coalesce(submission.feedback, '') as feedback,
        submission.graded_at,
        assignment.created_at as assignment_created_at
      from public.tugas as assignment
      join public.kelas as class
        on class.school_id = assignment.school_id and class.id = assignment.kelas_id and class.status = 'active'
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id and subject.id = assignment.mapel_id and subject.status = 'active'
      join public.pengguna_kelas as membership
        on membership.school_id = assignment.school_id
       and membership.kelas_id = assignment.kelas_id
       and membership.peran = 'siswa'
       and membership.is_primary
       and (nullif(membership.tahun_ajaran, '') is null or nullif(assignment.tahun_ajaran, '') is null or membership.tahun_ajaran = assignment.tahun_ajaran)
      join public.pengguna as student
        on student.school_id = membership.school_id
       and student.id = membership.pengguna_id
       and student.status = 'active'
       and lower(student.role) in ('siswa', 'student')
      left join public.classify_assignment_submissions as submission
        on submission.school_id = assignment.school_id
       and submission.assignment_id = assignment.id
       and submission.student_id = student.id
       and submission.group_id is null
      left join auth.users as app_user
        on app_user.id = submission.student_user_id
      where assignment.school_id = teacher_school_id
        and assignment.status = 'active'
        and coalesce(assignment.work_mode, 'individual') <> 'group'
        and (assignment.guru_id = teacher_id or class.wali_kelas_id = teacher_id)
    ) as result
  ), '[]'::jsonb);
end;
$function$;

revoke all privileges on function public.classify_get_teacher_assignment_submissions() from public, anon, authenticated;
grant execute on function public.classify_get_teacher_assignment_submissions() to authenticated;
