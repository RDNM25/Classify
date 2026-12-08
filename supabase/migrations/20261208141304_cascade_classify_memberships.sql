-- Membership rows are dependent links and should be removed with their parent.
alter table public.pengguna_kelas
  drop constraint pengguna_kelas_school_id_pengguna_id_fkey,
  add constraint pengguna_kelas_school_id_pengguna_id_fkey
    foreign key (school_id, pengguna_id)
    references public.pengguna(school_id, id) on delete cascade;

alter table public.pengguna_kelas
  drop constraint pengguna_kelas_school_id_kelas_id_fkey,
  add constraint pengguna_kelas_school_id_kelas_id_fkey
    foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete cascade;

alter table public.kelas_mata_pelajaran
  drop constraint kelas_mata_pelajaran_school_id_kelas_id_fkey,
  add constraint kelas_mata_pelajaran_school_id_kelas_id_fkey
    foreign key (school_id, kelas_id)
    references public.kelas(school_id, id) on delete cascade;

alter table public.kelas_mata_pelajaran
  drop constraint kelas_mata_pelajaran_school_id_mapel_id_fkey,
  add constraint kelas_mata_pelajaran_school_id_mapel_id_fkey
    foreign key (school_id, mapel_id)
    references public.mata_pelajaran(school_id, id) on delete cascade;
