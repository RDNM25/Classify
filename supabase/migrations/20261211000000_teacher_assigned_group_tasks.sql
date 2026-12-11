-- Persist teacher-selected recipients for group work. The student's existing
-- assignment feed and submission RPC remain the mobile app integration points.
create table if not exists public.classify_assignment_group_members (
  school_id text not null,
  assignment_id text not null,
  student_id text not null,
  group_name text not null,
  created_at timestamptz not null default now(),
  primary key (school_id, assignment_id, student_id),
  foreign key (school_id, assignment_id)
    references public.tugas(school_id, id) on delete cascade,
  foreign key (school_id, student_id)
    references public.pengguna(school_id, id) on delete cascade
);
create index if not exists classify_assignment_group_members_student_idx
  on public.classify_assignment_group_members(school_id, student_id, assignment_id);
alter table public.classify_assignment_group_members enable row level security;
revoke all privileges on table public.classify_assignment_group_members from public, anon, authenticated;

-- Wrap the existing publish RPC so its existing attachment, audit and class
-- checks are preserved while notifications for group work reach assigned members only.
create or replace function public.classify_publish_teacher_assignment(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric default 100,
  p_work_mode text default 'individual',
  p_storage_path text default null,
  p_original_file_name text default null,
  p_content_type text default null,
  p_size_bytes bigint default null,
  p_group_name text default null,
  p_group_student_ids text[] default '{}'::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_teacher_id text;
  v_school_id text;
  v_assignment_id text;
  v_group_name text := nullif(btrim(coalesce(p_group_name, '')), '');
  v_requested_count integer;
  v_valid_count integer;
  v_notification_count integer;
  v_result jsonb;
begin
  if lower(btrim(coalesce(p_work_mode, 'individual'))) not in ('individual', 'group') then
    raise exception 'Choose individual or group work.' using errcode = '22023';
  end if;

  select teacher.id, teacher.school_id
  into v_teacher_id, v_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;
  if v_teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;

  if lower(btrim(coalesce(p_work_mode, 'individual'))) = 'group' then
    if lower(btrim(coalesce(p_kind, ''))) <> 'tugas' then
      raise exception 'Group work is only available for assignments.' using errcode = '22023';
    end if;
    if v_group_name is null or char_length(v_group_name) > 120 then
      raise exception 'Enter a group name of 120 characters or fewer.' using errcode = '22023';
    end if;
    select count(distinct btrim(requested.student_id))
    into v_requested_count
    from unnest(coalesce(p_group_student_ids, '{}'::text[])) as requested(student_id)
    where nullif(btrim(requested.student_id), '') is not null;
    if v_requested_count < 1 then
      raise exception 'Select at least one student for this group assignment.' using errcode = '22023';
    end if;

    select count(distinct student.id)
    into v_valid_count
    from unnest(coalesce(p_group_student_ids, '{}'::text[])) as requested(student_id)
    join public.pengguna as student
      on student.school_id = v_school_id
     and student.id = btrim(requested.student_id)
     and student.status = 'active'
     and lower(student.role) in ('siswa', 'student')
    join public.pengguna_kelas as membership
      on membership.school_id = student.school_id
     and membership.pengguna_id = student.id
     and membership.kelas_id = p_class_id
     and membership.peran = 'siswa'
     and membership.is_primary
    join public.kelas as class
      on class.school_id = membership.school_id
     and class.id = membership.kelas_id
     and class.status = 'active'
    where nullif(btrim(requested.student_id), '') is not null
      and (nullif(membership.tahun_ajaran, '') is null
        or nullif(class.tahun_ajaran, '') is null
        or membership.tahun_ajaran = class.tahun_ajaran);
    if v_valid_count <> v_requested_count then
      raise exception 'Every selected group member must be an active student in the chosen class.' using errcode = '22023';
    end if;
  end if;

  v_result := public.classify_publish_assignment(
    p_class_id, p_subject_id, p_title, p_description, p_kind, p_due_at,
    p_max_score, p_work_mode, p_storage_path, p_original_file_name,
    p_content_type, p_size_bytes
  );
  v_assignment_id := v_result ->> 'assignmentId';

  if lower(btrim(coalesce(p_work_mode, 'individual'))) = 'group' then
    insert into public.classify_assignment_group_members (school_id, assignment_id, student_id, group_name)
    select v_school_id, v_assignment_id, student.id, v_group_name
    from unnest(coalesce(p_group_student_ids, '{}'::text[])) as requested(student_id)
    join public.pengguna as student
      on student.school_id = v_school_id and student.id = btrim(requested.student_id)
    where nullif(btrim(requested.student_id), '') is not null
    on conflict (school_id, assignment_id, student_id) do nothing;

    delete from public.classify_notifications as notification
    where notification.school_id = v_school_id
      and notification.assignment_id = v_assignment_id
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
    select count(*) into v_notification_count
    from public.classify_notifications as notification
    where notification.school_id = v_school_id and notification.assignment_id = v_assignment_id;
    v_result := jsonb_set(v_result, '{notificationsSent}', to_jsonb(v_notification_count), true)
      || jsonb_build_object(
        'groupName', v_group_name,
        'groupMembers', coalesce((
          select jsonb_agg(student.nama order by student.nama)
          from public.classify_assignment_group_members as group_member
          join public.pengguna as student
            on student.school_id = group_member.school_id and student.id = group_member.student_id
          where group_member.school_id = v_school_id and group_member.assignment_id = v_assignment_id
        ), '[]'::jsonb)
      );
  end if;
  return v_result;
end;
$function$;

revoke all privileges on function public.classify_publish_teacher_assignment(text,text,text,text,text,timestamptz,numeric,text,text,text,text,bigint,text,text[])
  from public, anon, authenticated;
grant execute on function public.classify_publish_teacher_assignment(text,text,text,text,text,timestamptz,numeric,text,text,text,text,bigint,text,text[])
  to authenticated;

-- Teacher's published-work history includes the group name and selected member names.
create or replace function public.classify_teacher_assignment_modes()
returns jsonb
language plpgsql stable security definer set search_path = '' as $function$
declare
  v_teacher_id text;
  v_school_id text;
begin
  select teacher.id, teacher.school_id into v_teacher_id, v_school_id
  from public.pengguna as teacher
  where teacher.auth_uid = (select auth.uid())::text
    and lower(teacher.role) in ('teacher', 'guru') and teacher.status = 'active'
  order by teacher.id limit 1;
  if v_teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', assignment.id,
      'workMode', assignment.work_mode,
      'groupName', (select min(gm.group_name) from public.classify_assignment_group_members as gm
        where gm.school_id = assignment.school_id and gm.assignment_id = assignment.id),
      'groupMembers', coalesce((select jsonb_agg(student.nama order by student.nama)
        from public.classify_assignment_group_members as gm
        join public.pengguna as student on student.school_id = gm.school_id and student.id = gm.student_id
        where gm.school_id = assignment.school_id and gm.assignment_id = assignment.id), '[]'::jsonb)
    ) order by assignment.created_at desc)
    from public.tugas as assignment
    join public.kelas as class on class.school_id = assignment.school_id and class.id = assignment.kelas_id
    where assignment.school_id = v_school_id and assignment.status = 'active'
      and (assignment.guru_id = v_teacher_id or class.wali_kelas_id = v_teacher_id)
  ), '[]'::jsonb);
end;
$function$;
revoke all privileges on function public.classify_teacher_assignment_modes() from public, anon, authenticated;
grant execute on function public.classify_teacher_assignment_modes() to authenticated;

-- Targeted assignments appear in the existing mobile feed only for assigned members.
create or replace function public.classify_mobile_student_assignments()
returns jsonb
language plpgsql stable security definer set search_path = '' as $function$
declare
  v_student_id text;
  v_school_id text;
  v_student_user_id uuid := (select auth.uid());
  v_class_id text;
  v_school_year text;
begin
  if v_student_user_id is null then raise exception 'Sign in is required.' using errcode = '42501'; end if;
  select student.id, student.school_id into v_student_id, v_school_id
  from public.pengguna as student
  where student.auth_uid = v_student_user_id::text
    and lower(student.role) in ('siswa', 'student') and student.status = 'active'
  order by student.school_id, student.id limit 1;
  if v_student_id is null then raise exception 'No active student profile is linked to this sign-in.' using errcode = '42501'; end if;

  select class.id, membership.tahun_ajaran into v_class_id, v_school_year
  from public.pengguna_kelas as membership
  join public.kelas as class on class.school_id = membership.school_id and class.id = membership.kelas_id and class.status = 'active'
  where membership.school_id = v_school_id and membership.pengguna_id = v_student_id
    and membership.peran = 'siswa' and membership.is_primary
  order by membership.tahun_ajaran desc, class.nama_kelas limit 1;

  return jsonb_build_object('assignments', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', assignment.id,
      'title', assignment.judul_tugas,
      'description', coalesce(assignment.deskripsi, ''),
      'kind', assignment.jenis,
      'workMode', assignment.work_mode,
      'subject', subject.nama_mapel,
      'teacher', coalesce(teacher.nama, ''),
      'maxScore', assignment.nilai_maksimal,
      'dueAt', assignment.tanggal_deadline,
      'submissionStatus', coalesce(submission.status, ''),
      'answer', coalesce(submission.answer_text, ''),
      'groupName', coalesce(group_info.group_name, submission.group_name, ''),
      'groupMembers', coalesce(group_info.group_members, submission.group_members, ''),
      'score', submission.score,
      'feedback', coalesce(submission.feedback, ''),
      'submittedAt', submission.submitted_at,
      'gradedAt', submission.graded_at
    ) order by assignment.tanggal_deadline nulls last, assignment.created_at desc)
    from public.tugas as assignment
    join public.mata_pelajaran as subject on subject.school_id = assignment.school_id
      and subject.id = assignment.mapel_id and subject.status = 'active'
    left join public.pengguna as teacher on teacher.school_id = assignment.school_id and teacher.id = assignment.guru_id
    left join public.classify_assignment_submissions as submission on submission.school_id = assignment.school_id
      and submission.assignment_id = assignment.id and submission.student_id = v_student_id
      and submission.student_user_id = v_student_user_id
    left join lateral (
      select min(group_member.group_name) as group_name,
        string_agg(group_student.nama, ', ' order by group_student.nama) as group_members
      from public.classify_assignment_group_members as group_member
      join public.pengguna as group_student on group_student.school_id = group_member.school_id
        and group_student.id = group_member.student_id
      where group_member.school_id = assignment.school_id and group_member.assignment_id = assignment.id
    ) as group_info on true
    where assignment.school_id = v_school_id and assignment.kelas_id = v_class_id
      and assignment.status = 'active'
      and (nullif(v_school_year, '') is null or nullif(assignment.tahun_ajaran, '') is null
        or assignment.tahun_ajaran = v_school_year)
      and (assignment.work_mode <> 'group'
        or not exists (select 1 from public.classify_assignment_group_members as any_group_member
          where any_group_member.school_id = assignment.school_id and any_group_member.assignment_id = assignment.id)
        or exists (select 1 from public.classify_assignment_group_members as group_member
          where group_member.school_id = assignment.school_id
            and group_member.assignment_id = assignment.id and group_member.student_id = v_student_id))
  ), '[]'::jsonb));
end;
$function$;
revoke all privileges on function public.classify_mobile_student_assignments() from public, anon, authenticated;
grant execute on function public.classify_mobile_student_assignments() to authenticated;

-- Guard submissions on the server: group membership is set by the teacher, not edited by students.
create or replace function public.classify_enforce_teacher_assigned_group()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare
  v_work_mode text;
  v_group_name text;
  v_group_members text;
begin
  select assignment.work_mode into v_work_mode
  from public.tugas as assignment
  where assignment.school_id = new.school_id and assignment.id = new.assignment_id;
  if v_work_mode = 'group' then
    select min(group_member.group_name), string_agg(student.nama, ', ' order by student.nama)
    into v_group_name, v_group_members
    from public.classify_assignment_group_members as group_member
    join public.pengguna as student on student.school_id = group_member.school_id and student.id = group_member.student_id
    where group_member.school_id = new.school_id and group_member.assignment_id = new.assignment_id;
    -- Preserve group submissions created before this migration; new assignments always have recipients.
    if v_group_name is null then return new; end if;
    if not exists (
      select 1 from public.classify_assignment_group_members as group_member
      where group_member.school_id = new.school_id and group_member.assignment_id = new.assignment_id
        and group_member.student_id = new.student_id
    ) then
      raise exception 'This group assignment was not assigned to your account.' using errcode = '42501';
    end if;
    new.group_name := v_group_name;
    new.group_members := v_group_members;
  else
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

-- Group attachments are readable only by their assigned student recipients.
create or replace function private.classify_can_read_assignment_attachment(p_storage_path text)
returns boolean language sql stable security definer set search_path = '' as $function$
  select exists (
    select 1
    from public.classify_assignment_attachments as attachment
    join public.tugas as assignment on assignment.school_id = attachment.school_id and assignment.id = attachment.assignment_id
    join public.kelas as class on class.school_id = assignment.school_id and class.id = assignment.kelas_id
    join public.mata_pelajaran as subject on subject.school_id = assignment.school_id and subject.id = assignment.mapel_id
    join public.pengguna as member on member.school_id = attachment.school_id
      and member.auth_uid = (select auth.uid())::text and member.status = 'active'
    where attachment.storage_path = p_storage_path and assignment.status = 'active'
      and (
        lower(member.role) in ('admin', 'school_admin')
        or (lower(member.role) in ('teacher', 'guru') and (
          assignment.guru_id = member.id or class.wali_kelas_id = member.id or subject.guru_id = member.id
        ))
        or (lower(member.role) in ('siswa', 'student') and exists (
          select 1 from public.pengguna_kelas as membership
          where membership.school_id = assignment.school_id and membership.pengguna_id = member.id
            and membership.kelas_id = assignment.kelas_id and membership.peran = 'siswa' and membership.is_primary
            and (nullif(membership.tahun_ajaran, '') is null or nullif(assignment.tahun_ajaran, '') is null
              or membership.tahun_ajaran = assignment.tahun_ajaran)
            and (assignment.work_mode <> 'group'
              or not exists (select 1 from public.classify_assignment_group_members as any_group_member
                where any_group_member.school_id = assignment.school_id and any_group_member.assignment_id = assignment.id)
              or exists (select 1 from public.classify_assignment_group_members as group_member
                where group_member.school_id = assignment.school_id and group_member.assignment_id = assignment.id
                  and group_member.student_id = member.id))
        ))
      )
  );
$function$;
revoke all privileges on function private.classify_can_read_assignment_attachment(text) from public, anon, authenticated, service_role;
grant execute on function private.classify_can_read_assignment_attachment(text) to authenticated;
