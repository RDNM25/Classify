-- Ensure every active teacher has their admin-assigned subject and class links.
with teacher_assignments as (
  select
    teacher.school_id,
    teacher.id as teacher_id,
    btrim(teacher.bidang) as subject_name,
    max(nullif(btrim(class.tahun_ajaran), '')) as active_school_year
  from public.pengguna as teacher
  left join public.kelas as class
    on class.school_id = teacher.school_id
   and class.status = 'active'
  where lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
    and nullif(btrim(teacher.bidang), '') is not null
  group by teacher.school_id, teacher.id, btrim(teacher.bidang)
)
update public.mata_pelajaran as subject
set status = 'active',
    tahun_ajaran = coalesce(teacher_assignments.active_school_year, subject.tahun_ajaran),
    updated_at = now()
from teacher_assignments
where subject.school_id = teacher_assignments.school_id
  and subject.guru_id = teacher_assignments.teacher_id
  and lower(btrim(subject.nama_mapel)) = lower(teacher_assignments.subject_name)
  and (
    subject.status is distinct from 'active'
    or subject.tahun_ajaran is distinct from teacher_assignments.active_school_year
  );

with teacher_assignments as (
  select
    teacher.school_id,
    teacher.id as teacher_id,
    btrim(teacher.bidang) as subject_name,
    max(nullif(btrim(class.tahun_ajaran), '')) as active_school_year
  from public.pengguna as teacher
  left join public.kelas as class
    on class.school_id = teacher.school_id
   and class.status = 'active'
  where lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
    and nullif(btrim(teacher.bidang), '') is not null
  group by teacher.school_id, teacher.id, btrim(teacher.bidang)
), school_semesters as (
  select school_id, max(semester) as semester
  from public.mata_pelajaran
  where status = 'active'
    and nullif(btrim(semester), '') is not null
  group by school_id
)
insert into public.mata_pelajaran (
  school_id, id, nama_mapel, guru_id, semester, tahun_ajaran, status, created_at, updated_at
)
select
  teacher_assignments.school_id,
  'admin-assigned-subject-' || md5(
    teacher_assignments.school_id || ':' || teacher_assignments.teacher_id || ':' || lower(teacher_assignments.subject_name)
  ),
  teacher_assignments.subject_name,
  teacher_assignments.teacher_id,
  coalesce(
    (
      select existing.semester
      from public.mata_pelajaran as existing
      where existing.school_id = teacher_assignments.school_id
        and lower(btrim(existing.nama_mapel)) = lower(teacher_assignments.subject_name)
        and nullif(btrim(existing.semester), '') is not null
      order by (existing.status = 'active') desc, existing.tahun_ajaran desc nulls last, existing.id
      limit 1
    ),
    school_semesters.semester
  ),
  teacher_assignments.active_school_year,
  'active',
  now(),
  now()
from teacher_assignments
left join school_semesters on school_semesters.school_id = teacher_assignments.school_id
where not exists (
  select 1
  from public.mata_pelajaran as existing
  where existing.school_id = teacher_assignments.school_id
    and existing.guru_id = teacher_assignments.teacher_id
    and lower(btrim(existing.nama_mapel)) = lower(teacher_assignments.subject_name)
)
on conflict (school_id, id) do nothing;

with teacher_assignments as (
  select
    teacher.school_id,
    teacher.id as teacher_id,
    btrim(teacher.bidang) as subject_name
  from public.pengguna as teacher
  where lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
    and nullif(btrim(teacher.bidang), '') is not null
), teacher_subjects as (
  select teacher_assignments.school_id, teacher_assignments.teacher_id, subject.id as subject_id
  from teacher_assignments
  join public.mata_pelajaran as subject
    on subject.school_id = teacher_assignments.school_id
   and subject.guru_id = teacher_assignments.teacher_id
   and lower(btrim(subject.nama_mapel)) = lower(teacher_assignments.subject_name)
   and subject.status = 'active'
)
insert into public.kelas_mata_pelajaran (school_id, kelas_id, mapel_id, tahun_ajaran)
select
  teacher_subjects.school_id,
  class.id,
  teacher_subjects.subject_id,
  coalesce(nullif(btrim(class.tahun_ajaran), ''), '')
from teacher_subjects
join public.kelas as class
  on class.school_id = teacher_subjects.school_id
 and class.status = 'active'
on conflict do nothing;

do $$
declare
  unlinked_teacher_classes integer;
begin
  select count(*)::integer
  into unlinked_teacher_classes
  from public.pengguna as teacher
  join public.kelas as class
    on class.school_id = teacher.school_id
   and class.status = 'active'
  where lower(teacher.role) in ('teacher', 'guru')
    and teacher.status = 'active'
    and nullif(btrim(teacher.bidang), '') is not null
    and not exists (
      select 1
      from public.mata_pelajaran as subject
      join public.kelas_mata_pelajaran as class_subject
        on class_subject.school_id = subject.school_id
       and class_subject.mapel_id = subject.id
       and class_subject.kelas_id = class.id
       and class_subject.tahun_ajaran = coalesce(nullif(btrim(class.tahun_ajaran), ''), '')
      where subject.school_id = teacher.school_id
        and subject.guru_id = teacher.id
        and lower(btrim(subject.nama_mapel)) = lower(btrim(teacher.bidang))
        and subject.status = 'active'
    );

  if unlinked_teacher_classes > 0 then
    raise exception 'Failed to link % active teacher/class pairs to the admin-assigned subject.', unlinked_teacher_classes;
  end if;
end;
$$;
