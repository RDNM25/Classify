-- Rename the auth user variable so PL/pgSQL does not confuse it with the submission column.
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
  v_student_user_id uuid := (select auth.uid());
  student_class_id text;
  student_school_year text;
begin
  if v_student_user_id is null then
    raise exception 'Sign in is required.' using errcode = '42501';
  end if;

  select student.id, student.school_id
  into student_profile_id, student_school_id
  from public.pengguna as student
  where student.auth_uid = v_student_user_id::text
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
        'submittedByCurrentUser', coalesce(submission.student_user_id = v_student_user_id, false),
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
           and submission.student_user_id = v_student_user_id)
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
