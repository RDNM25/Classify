-- These relations are accessed only by the authenticated server using its
-- server-side Supabase key. Explicitly deny direct browser-role access.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'pengguna', 'kelas', 'mata_pelajaran', 'pengguna_kelas',
    'kelas_mata_pelajaran', 'jadwal', 'tugas', 'nilai', 'kehadiran', 'pembayaran'
  ] loop
    execute format(
      'create policy deny_client_access on public.%I for all to anon, authenticated using (false) with check (false)',
      table_name
    );
  end loop;
end $$;
