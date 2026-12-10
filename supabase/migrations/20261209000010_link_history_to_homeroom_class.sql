insert into public.kelas_mata_pelajaran (
  school_id,
  kelas_id,
  mapel_id,
  tahun_ajaran
)
select
  class.school_id,
  class.id,
  subject.id,
  coalesce(class.tahun_ajaran, subject.tahun_ajaran, '')
from public.pengguna as teacher
join public.kelas as class
  on class.school_id = teacher.school_id
 and class.wali_kelas_id = teacher.id
 and class.status = 'active'
join public.mata_pelajaran as subject
  on subject.school_id = teacher.school_id
 and subject.guru_id = teacher.id
 and lower(subject.nama_mapel) = 'sejarah'
 and subject.status = 'active'
where lower(teacher.nama) = 'pak bima kurniawan'
  and lower(teacher.role) in ('teacher', 'guru')
  and teacher.status = 'active'
  and not exists (
    select 1
    from public.kelas_mata_pelajaran as existing
    where existing.school_id = class.school_id
      and existing.kelas_id = class.id
      and existing.mapel_id = subject.id
  )
on conflict do nothing;
