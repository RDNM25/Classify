-- Keep teacher profiles in sync with the existing school tables.
create or replace function public.sync_classify_teacher_profiles_from_school()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.classify_teacher_profiles as profile
  set
    display_name = teacher.nama,
    subjects = coalesce((
      select array_agg(subject_name order by subject_name)
      from (
        select distinct case lower(btrim(subject.nama_mapel))
          when 'matematika' then 'Mathematics'
          when 'bahasa indonesia' then 'Indonesian'
          when 'bahasa inggris' then 'English'
          when 'fisika' then 'Physics'
          when 'ekonomi' then 'Economics'
          when 'seni budaya' then 'Art'
          when 'pjok' then 'Physical Education'
          when 'pendidikan jasmani, olahraga, dan kesehatan' then 'Physical Education'
          else null
        end as subject_name
        from public.mata_pelajaran as subject
        where subject.school_id = teacher.school_id
          and subject.guru_id = teacher.id
          and subject.status = 'active'
      ) as mapped_subjects
      where subject_name is not null
    ), '{}'::text[]),
    homeroom_class = (
      select class.nama_kelas
      from public.kelas as class
      where class.school_id = teacher.school_id
        and class.wali_kelas_id = teacher.id
        and class.status = 'active'
      order by class.nama_kelas
      limit 1
    ),
    updated_at = now()
  from public.pengguna as teacher
  where teacher.auth_uid = profile.user_id::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active';
end;
$$;

revoke all on function public.sync_classify_teacher_profiles_from_school() from public, anon, authenticated;
select public.sync_classify_teacher_profiles_from_school();

create or replace function public.refresh_classify_teacher_profiles_from_school()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.sync_classify_teacher_profiles_from_school();
  return null;
end;
$$;

revoke all on function public.refresh_classify_teacher_profiles_from_school() from public, anon, authenticated;

drop trigger if exists classify_teacher_profiles_sync_pengguna on public.pengguna;
create trigger classify_teacher_profiles_sync_pengguna
  after insert or update or delete on public.pengguna
  for each statement execute function public.refresh_classify_teacher_profiles_from_school();

drop trigger if exists classify_teacher_profiles_sync_kelas on public.kelas;
create trigger classify_teacher_profiles_sync_kelas
  after insert or update or delete on public.kelas
  for each statement execute function public.refresh_classify_teacher_profiles_from_school();

drop trigger if exists classify_teacher_profiles_sync_mata_pelajaran on public.mata_pelajaran;
create trigger classify_teacher_profiles_sync_mata_pelajaran
  after insert or update or delete on public.mata_pelajaran
  for each statement execute function public.refresh_classify_teacher_profiles_from_school();

create or replace function public.classify_teacher_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_id text;
  school text;
begin
  select teacher.id, teacher.school_id
  into teacher_id, school
  from public.pengguna as teacher
  where teacher.auth_uid = auth.uid()::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.';
  end if;

  return jsonb_build_object(
    'classes', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', class.id,
          'className', class.nama_kelas,
          'gradeLevel', class.tingkat,
          'schoolYear', class.tahun_ajaran,
          'isHomeroom', class.wali_kelas_id = teacher_id,
          'subjectIds', coalesce((
            select jsonb_agg(distinct class_subject.mapel_id order by class_subject.mapel_id)
            from public.kelas_mata_pelajaran as class_subject
            where class_subject.school_id = class.school_id
              and class_subject.kelas_id = class.id
              and exists (
                select 1
                from public.mata_pelajaran as subject
                where subject.school_id = class_subject.school_id
                  and subject.id = class_subject.mapel_id
                  and subject.guru_id = teacher_id
                  and subject.status = 'active'
              )
          ), '[]'::jsonb)
        ) order by class.nama_kelas
      )
      from public.kelas as class
      where class.school_id = school
        and class.status = 'active'
        and (
          class.wali_kelas_id = teacher_id
          or exists (
            select 1
            from public.kelas_mata_pelajaran as class_subject
            join public.mata_pelajaran as subject
              on subject.school_id = class_subject.school_id
             and subject.id = class_subject.mapel_id
            where class_subject.school_id = class.school_id
              and class_subject.kelas_id = class.id
              and subject.guru_id = teacher_id
              and subject.status = 'active'
          )
        )
    ), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', subject.id,
          'name', subject.nama_mapel,
          'classIds', coalesce((
            select jsonb_agg(distinct class_subject.kelas_id order by class_subject.kelas_id)
            from public.kelas_mata_pelajaran as class_subject
            join public.kelas as class
              on class.school_id = class_subject.school_id
             and class.id = class_subject.kelas_id
             and class.status = 'active'
            where class_subject.school_id = subject.school_id
              and class_subject.mapel_id = subject.id
          ), '[]'::jsonb)
        ) order by subject.nama_mapel
      )
      from public.mata_pelajaran as subject
      where subject.school_id = school
        and subject.guru_id = teacher_id
        and subject.status = 'active'
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', student.id,
          'nis', coalesce(student.nis, ''),
          'name', student.nama,
          'className', class.nama_kelas,
          'avatar', coalesce(student.data_tambahan->>'avatar_url', ''),
          'attendanceBySubject', '{}'::jsonb,
          'scoresBySubject', '{}'::jsonb,
          'homeroomNote', coalesce(student.data_tambahan->>'homeroomNote', ''),
          'homeroomAttendanceRate',
            case when attendance.total > 0
              then round(attendance.present::numeric * 100 / attendance.total)::integer
              else 0
            end,
          'parentContactStatus',
            case when student.data_tambahan->>'parentContactStatus' = 'verified'
              then 'verified' else 'pending' end
        ) order by class.nama_kelas, student.nis, student.nama
      )
      from public.pengguna as student
      join public.pengguna_kelas as membership
        on membership.school_id = student.school_id
       and membership.pengguna_id = student.id
       and membership.peran = 'siswa'
       and membership.is_primary
      join public.kelas as class
        on class.school_id = membership.school_id
       and class.id = membership.kelas_id
       and class.status = 'active'
      left join lateral (
        select
          count(*)::integer as total,
          count(*) filter (
            where lower(attendance.status_kehadiran) in ('hadir', 'present')
          )::integer as present
        from public.kehadiran as attendance
        where attendance.school_id = student.school_id
          and attendance.siswa_id = student.id
      ) as attendance on true
      where student.school_id = school
        and lower(student.role) in ('siswa', 'student')
        and student.status = 'active'
        and student.auth_uid is not null
        and exists (
          select 1 from auth.users as app_user
          where app_user.id::text = student.auth_uid
        )
        and (
          class.wali_kelas_id = teacher_id
          or exists (
            select 1
            from public.kelas_mata_pelajaran as class_subject
            join public.mata_pelajaran as subject
              on subject.school_id = class_subject.school_id
             and subject.id = class_subject.mapel_id
            where class_subject.school_id = class.school_id
              and class_subject.kelas_id = class.id
              and subject.guru_id = teacher_id
              and subject.status = 'active'
          )
        )
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', assignment.id,
          'title', assignment.judul_tugas,
          'description', coalesce(assignment.deskripsi, ''),
          'kind', assignment.jenis,
          'classId', class.id,
          'className', class.nama_kelas,
          'subjectId', subject.id,
          'subject', subject.nama_mapel,
          'teacherName', teacher.nama,
          'teacherId', teacher.auth_uid,
          'maxScore', assignment.nilai_maksimal,
          'dueAt', assignment.tanggal_deadline,
          'status', assignment.status,
          'semester', assignment.semester,
          'schoolYear', assignment.tahun_ajaran
        ) order by assignment.tanggal_deadline nulls last, assignment.created_at desc
      )
      from public.tugas as assignment
      join public.kelas as class
        on class.school_id = assignment.school_id
       and class.id = assignment.kelas_id
      join public.mata_pelajaran as subject
        on subject.school_id = assignment.school_id
       and subject.id = assignment.mapel_id
      join public.pengguna as teacher
        on teacher.school_id = assignment.school_id
       and teacher.id = assignment.guru_id
      where assignment.school_id = school
        and assignment.guru_id = teacher_id
        and subject.guru_id = teacher_id
        and assignment.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.classify_teacher_workspace() from public, anon;
grant execute on function public.classify_teacher_workspace() to authenticated;

create table if not exists public.classify_notifications (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  recipient_user_id uuid not null references auth.users (id) on delete cascade,
  assignment_id text not null,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint classify_notifications_assignment_fkey
    foreign key (school_id, assignment_id)
    references public.tugas (school_id, id) on delete cascade,
  constraint classify_notifications_assignment_recipient_key
    unique (school_id, assignment_id, recipient_user_id)
);

create index if not exists classify_notifications_recipient_created_idx
  on public.classify_notifications (recipient_user_id, created_at desc);

alter table public.classify_notifications enable row level security;
revoke all on table public.classify_notifications from anon, authenticated;
grant select on table public.classify_notifications to authenticated;

drop policy if exists "Students can read their own notifications" on public.classify_notifications;
create policy "Students can read their own notifications"
  on public.classify_notifications for select to authenticated
  using ((select auth.uid()) = recipient_user_id);

-- Notify enrolled app users about the assignments already in the school table.
insert into public.classify_notifications (
  school_id, recipient_user_id, assignment_id, title, message
)
select distinct
  assignment.school_id,
  app_user.id,
  assignment.id,
  assignment.judul_tugas,
  format('New %s for %s: %s', subject.nama_mapel, class.nama_kelas, assignment.judul_tugas)
from public.tugas as assignment
join public.kelas as class
  on class.school_id = assignment.school_id
 and class.id = assignment.kelas_id
join public.mata_pelajaran as subject
  on subject.school_id = assignment.school_id
 and subject.id = assignment.mapel_id
join public.pengguna_kelas as membership
  on membership.school_id = assignment.school_id
 and membership.kelas_id = assignment.kelas_id
 and membership.peran = 'siswa'
join public.pengguna as student
  on student.school_id = membership.school_id
 and student.id = membership.pengguna_id
join auth.users as app_user
  on app_user.id::text = student.auth_uid
where assignment.status = 'active'
  and class.status = 'active'
  and subject.status = 'active'
  and assignment.guru_id = subject.guru_id
  and exists (
    select 1
    from public.kelas_mata_pelajaran as class_subject
    where class_subject.school_id = assignment.school_id
      and class_subject.kelas_id = assignment.kelas_id
      and class_subject.mapel_id = assignment.mapel_id
  )
  and student.status = 'active'
  and lower(student.role) in ('siswa', 'student')
on conflict (school_id, assignment_id, recipient_user_id) do nothing;

create or replace function public.classify_publish_assignment(
  p_class_id text,
  p_subject_id text,
  p_title text,
  p_description text,
  p_kind text,
  p_due_at timestamptz,
  p_max_score numeric default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_id text;
  school text;
  class_name text;
  subject_name text;
  assignment_id text;
  notification_count integer;
begin
  select teacher.id, teacher.school_id
  into teacher_id, school
  from public.pengguna as teacher
  where teacher.auth_uid = auth.uid()::text
    and lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
  order by teacher.id
  limit 1;

  if teacher_id is null then
    raise exception 'No active teacher account is linked to this sign-in.';
  end if;

  if nullif(btrim(p_title), '') is null then
    raise exception 'Assignment title is required.';
  end if;

  if p_kind not in ('tugas', 'ujian') then
    raise exception 'Assignment type is not supported.';
  end if;

  if p_max_score is null or p_max_score <= 0 then
    raise exception 'Maximum score must be greater than zero.';
  end if;

  select class.nama_kelas, subject.nama_mapel
  into class_name, subject_name
  from public.kelas as class
  join public.kelas_mata_pelajaran as class_subject
    on class_subject.school_id = class.school_id
   and class_subject.kelas_id = class.id
   and class_subject.mapel_id = p_subject_id
  join public.mata_pelajaran as subject
    on subject.school_id = class_subject.school_id
   and subject.id = class_subject.mapel_id
  where class.school_id = school
    and class.id = p_class_id
    and class.status = 'active'
    and subject.guru_id = teacher_id
    and subject.status = 'active'
  limit 1;

  if class_name is null then
    raise exception 'This subject is not assigned to the selected class.';
  end if;

  assignment_id := 'assignment-' || gen_random_uuid()::text;

  insert into public.tugas (
    school_id, id, judul_tugas, deskripsi, jenis, tanggal_mulai, tanggal_deadline,
    kelas_id, mapel_id, guru_id, nilai_maksimal, semester, tahun_ajaran, status
  )
  select
    school, assignment_id, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
    p_kind, now(), p_due_at, class.id, subject.id, teacher_id, p_max_score,
    coalesce(subject.semester, ''), coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''), 'active'
  from public.kelas as class
  join public.mata_pelajaran as subject
    on subject.school_id = class.school_id
   and subject.id = p_subject_id
  where class.school_id = school and class.id = p_class_id;

  insert into public.classify_notifications (
    school_id, recipient_user_id, assignment_id, title, message
  )
  select distinct
    school,
    app_user.id,
    assignment_id,
    btrim(p_title),
    format('New %s for %s: %s', subject_name, class_name, btrim(p_title))
  from public.pengguna_kelas as membership
  join public.pengguna as student
    on student.school_id = membership.school_id
   and student.id = membership.pengguna_id
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where membership.school_id = school
    and membership.kelas_id = p_class_id
    and membership.peran = 'siswa'
    and student.status = 'active'
    and lower(student.role) in ('siswa', 'student')
  on conflict (school_id, assignment_id, recipient_user_id) do nothing;

  get diagnostics notification_count = row_count;

  return jsonb_build_object(
    'assignmentId', assignment_id,
    'notificationsSent', notification_count
  );
end;
$$;

revoke all on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric)
  from public, anon;
grant execute on function public.classify_publish_assignment(text, text, text, text, text, timestamptz, numeric)
  to authenticated;
