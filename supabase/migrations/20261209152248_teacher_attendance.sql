alter table public.kehadiran
  alter column siswa_id drop not null,
  add column guru_id text;

alter table public.kehadiran
  add constraint kehadiran_guru_id_fkey
    foreign key (school_id, guru_id)
    references public.pengguna(school_id, id)
    on delete restrict,
  add constraint kehadiran_satu_warga_sekolah_check
    check (
      (siswa_id is not null and guru_id is null)
      or (siswa_id is null and guru_id is not null)
    );

create index kehadiran_guru_tanggal_idx
  on public.kehadiran (school_id, guru_id, tanggal desc)
  where guru_id is not null;
