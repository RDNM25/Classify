grant usage on schema private to authenticated;

create or replace function private.classify_teacher_can_upload_learning_material(
  p_class_id text,
  p_subject_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.pengguna as teacher
    join public.kelas_mata_pelajaran as class_subject
      on class_subject.school_id = teacher.school_id
     and class_subject.kelas_id = p_class_id
     and class_subject.mapel_id = p_subject_id
    join public.kelas as class
      on class.school_id = class_subject.school_id
     and class.id = class_subject.kelas_id
     and class.status = 'active'
    join public.mata_pelajaran as subject
      on subject.school_id = class_subject.school_id
     and subject.id = class_subject.mapel_id
     and subject.status = 'active'
     and subject.guru_id = teacher.id
    where teacher.auth_uid = (select auth.uid())::text
      and teacher.status = 'active'
      and lower(teacher.role) in ('teacher', 'guru')
  );
$function$;

create or replace function private.classify_teacher_can_manage_subject_storage(
  p_class_id text,
  p_subject_id text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.pengguna as teacher
    join public.kelas_mata_pelajaran as class_subject
      on class_subject.school_id = teacher.school_id
     and class_subject.kelas_id = p_class_id
     and class_subject.mapel_id = p_subject_id
    join public.mata_pelajaran as subject
      on subject.school_id = class_subject.school_id
     and subject.id = class_subject.mapel_id
     and subject.guru_id = teacher.id
    where teacher.auth_uid = (select auth.uid())::text
      and teacher.status = 'active'
      and lower(teacher.role) in ('teacher', 'guru')
  );
$function$;

create or replace function private.classify_can_read_learning_material(
  p_storage_path text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.classify_learning_materials as material
    join public.pengguna as member
      on member.school_id = material.school_id
     and member.auth_uid = (select auth.uid())::text
     and member.status = 'active'
    where material.storage_path = p_storage_path
      and (
        lower(member.role) in ('admin', 'school_admin')
        or (
          lower(member.role) in ('teacher', 'guru')
          and (
            material.teacher_id = member.id
            or exists (
              select 1
              from public.kelas as class
              where class.school_id = material.school_id
                and class.id = material.class_id
                and class.wali_kelas_id = member.id
            )
            or exists (
              select 1
              from public.kelas_mata_pelajaran as class_subject
              where class_subject.school_id = material.school_id
                and class_subject.kelas_id = material.class_id
                and class_subject.mapel_id = material.subject_id
                and exists (
                  select 1
                  from public.mata_pelajaran as subject
                  where subject.school_id = class_subject.school_id
                    and subject.id = class_subject.mapel_id
                    and subject.guru_id = member.id
                )
            )
          )
        )
        or (
          material.published
          and lower(member.role) in ('siswa', 'student')
          and exists (
            select 1
            from public.pengguna_kelas as membership
            join public.kelas as member_class
              on member_class.school_id = membership.school_id
             and member_class.id = membership.kelas_id
             and member_class.status = 'active'
            where membership.school_id = material.school_id
              and membership.pengguna_id = member.id
              and membership.kelas_id = material.class_id
              and membership.peran = 'siswa'
              and membership.is_primary
              and (
                nullif(membership.tahun_ajaran, '') is null
                or nullif(member_class.tahun_ajaran, '') is null
                or membership.tahun_ajaran = member_class.tahun_ajaran
              )
          )
        )
      )
  );
$function$;

create or replace function private.classify_can_read_assignment_attachment(
  p_storage_path text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.classify_assignment_attachments as attachment
    join public.tugas as assignment
      on assignment.school_id = attachment.school_id
     and assignment.id = attachment.assignment_id
    join public.kelas as class
      on class.school_id = assignment.school_id
     and class.id = assignment.kelas_id
    join public.mata_pelajaran as subject
      on subject.school_id = assignment.school_id
     and subject.id = assignment.mapel_id
    join public.pengguna as member
      on member.school_id = attachment.school_id
     and member.auth_uid = (select auth.uid())::text
     and member.status = 'active'
    where attachment.storage_path = p_storage_path
      and assignment.status = 'active'
      and (
        lower(member.role) in ('admin', 'school_admin')
        or (
          lower(member.role) in ('teacher', 'guru')
          and (
            assignment.guru_id = member.id
            or class.wali_kelas_id = member.id
            or subject.guru_id = member.id
          )
        )
        or (
          lower(member.role) in ('siswa', 'student')
          and exists (
            select 1
            from public.pengguna_kelas as membership
            where membership.school_id = assignment.school_id
              and membership.pengguna_id = member.id
              and membership.kelas_id = assignment.kelas_id
              and membership.peran = 'siswa'
              and membership.is_primary
              and (
                nullif(membership.tahun_ajaran, '') is null
                or nullif(assignment.tahun_ajaran, '') is null
                or membership.tahun_ajaran = assignment.tahun_ajaran
              )
          )
        )
      )
  );
$function$;

revoke all on function private.classify_teacher_can_upload_learning_material(text, text)
  from public, anon, authenticated, service_role;
revoke all on function private.classify_teacher_can_manage_subject_storage(text, text)
  from public, anon, authenticated, service_role;
revoke all on function private.classify_can_read_learning_material(text)
  from public, anon, authenticated, service_role;
revoke all on function private.classify_can_read_assignment_attachment(text)
  from public, anon, authenticated, service_role;

grant execute on function private.classify_teacher_can_upload_learning_material(text, text)
  to authenticated;
grant execute on function private.classify_teacher_can_manage_subject_storage(text, text)
  to authenticated;
grant execute on function private.classify_can_read_learning_material(text)
  to authenticated;
grant execute on function private.classify_can_read_assignment_attachment(text)
  to authenticated;

drop policy if exists "Classify members can read accessible learning materials"
  on public.classify_learning_materials;
create policy "Classify members can read accessible learning materials"
  on public.classify_learning_materials
  for select to authenticated
  using ((select private.classify_can_read_learning_material(storage_path)));

drop policy if exists "Classify members can read authorized assignment attachments"
  on public.classify_assignment_attachments;
create policy "Classify members can read authorized assignment attachments"
  on public.classify_assignment_attachments
  for select to authenticated
  using ((select private.classify_can_read_assignment_attachment(storage_path)));

drop policy if exists "Assigned teachers upload Classify learning materials"
  on storage.objects;
create policy "Assigned teachers upload Classify learning materials"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'classify-learning-materials'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and private.classify_teacher_can_upload_learning_material(
      (storage.foldername(name))[1],
      (storage.foldername(name))[2]
    )
  );

drop policy if exists "Classify members read accessible learning material files"
  on storage.objects;
create policy "Classify members read accessible learning material files"
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'classify-learning-materials'
    and private.classify_can_read_learning_material(name)
  );

drop policy if exists "Assigned teachers delete their Classify material uploads"
  on storage.objects;
create policy "Assigned teachers delete their Classify material uploads"
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'classify-learning-materials'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and private.classify_teacher_can_manage_subject_storage(
      (storage.foldername(name))[1],
      (storage.foldername(name))[2]
    )
  );

drop policy if exists "Assigned teachers upload Classify assignment files"
  on storage.objects;
create policy "Assigned teachers upload Classify assignment files"
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'classify-assignment-attachments'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and private.classify_teacher_can_manage_subject_storage(
      (storage.foldername(name))[1],
      (storage.foldername(name))[2]
    )
  );

drop policy if exists "Classify members read authorized assignment files"
  on storage.objects;
create policy "Classify members read authorized assignment files"
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'classify-assignment-attachments'
    and private.classify_can_read_assignment_attachment(name)
  );

drop policy if exists "Assigned teachers delete their Classify assignment files"
  on storage.objects;
create policy "Assigned teachers delete their Classify assignment files"
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'classify-assignment-attachments'
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[3] = (select auth.uid())::text
    and private.classify_teacher_can_manage_subject_storage(
      (storage.foldername(name))[1],
      (storage.foldername(name))[2]
    )
  );
