-- Keep Classify-specific uniform incidents separate from the school's weekly uniform schedule.
create table if not exists public.classify_uniform_notes (
  school_id text not null,
  id text not null default ('uniform-note-' || gen_random_uuid()::text),
  student_id text not null,
  class_id text not null,
  teacher_id text not null,
  category text not null check (category in (
    'Missing Tie / Belt',
    'Incorrect Footwear',
    'Missing School Badge',
    'Untucked Shirt'
  )),
  note text,
  recorded_on date not null default current_date,
  created_at timestamptz not null default now(),
  primary key (school_id, id),
  foreign key (school_id) references public.schools(id) on delete cascade,
  foreign key (school_id, student_id) references public.pengguna(school_id, id) on delete restrict,
  foreign key (school_id, class_id) references public.kelas(school_id, id) on delete restrict,
  foreign key (school_id, teacher_id) references public.pengguna(school_id, id) on delete restrict,
  check (note is null or length(note) <= 1000)
);

create index if not exists classify_uniform_notes_class_date_idx
  on public.classify_uniform_notes (school_id, class_id, recorded_on desc, created_at desc);

alter table public.classify_uniform_notes enable row level security;
revoke all on table public.classify_uniform_notes from anon, authenticated;

create or replace function public.classify_save_uniform_note(
  p_student_id text,
  p_category text,
  p_note text,
  p_recorded_on date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  teacher_id text;
  school text;
  target_class_id text;
  note_id text;
  clean_note text;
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

  if p_category not in ('Missing Tie / Belt', 'Incorrect Footwear', 'Missing School Badge', 'Untucked Shirt') then
    raise exception 'Uniform note category is not supported.';
  end if;

  if p_recorded_on is null then
    raise exception 'Uniform note date is required.';
  end if;

  clean_note := nullif(btrim(coalesce(p_note, '')), '');
  if length(clean_note) > 1000 then
    raise exception 'Uniform note must be 1000 characters or fewer.';
  end if;

  select class.id
  into target_class_id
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
   and class.wali_kelas_id = teacher_id
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where student.school_id = school
    and student.id = p_student_id
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  limit 1;

  if target_class_id is null then
    raise exception 'Only the homeroom teacher can record a note for an active student in this class.';
  end if;

  note_id := 'uniform-note-' || gen_random_uuid()::text;
  insert into public.classify_uniform_notes (
    school_id, id, student_id, class_id, teacher_id, category, note, recorded_on
  ) values (
    school, note_id, p_student_id, target_class_id, teacher_id, p_category, clean_note, p_recorded_on
  );

  return jsonb_build_object('id', note_id, 'recordedOn', p_recorded_on);
end;
$function$;

revoke all on function public.classify_save_uniform_note(text, text, text, date) from public, anon;
grant execute on function public.classify_save_uniform_note(text, text, text, date) to authenticated;

create or replace function public.classify_save_gradebook(
  p_student_id text,
  p_subject_id text,
  p_scores jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  teacher_id text;
  school text;
  target_class_id text;
  item record;
  component text;
  record_id text;
  score_value numeric;
  records_saved integer := 0;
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

  if p_scores is null or jsonb_typeof(p_scores) <> 'object' or p_scores = '{}'::jsonb then
    raise exception 'At least one grade component is required.';
  end if;

  select class.id
  into target_class_id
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
  join public.kelas_mata_pelajaran as class_subject
    on class_subject.school_id = class.school_id
   and class_subject.kelas_id = class.id
   and class_subject.mapel_id = p_subject_id
  join public.mata_pelajaran as subject
    on subject.school_id = class_subject.school_id
   and subject.id = class_subject.mapel_id
   and subject.guru_id = teacher_id
   and subject.status = 'active'
  join auth.users as app_user
    on app_user.id::text = student.auth_uid
  where student.school_id = school
    and student.id = p_student_id
    and lower(student.role) in ('siswa', 'student')
    and student.status = 'active'
  limit 1;

  if target_class_id is null then
    raise exception 'This student and subject are not assigned to your account.';
  end if;

  for item in select entry.key, entry.value from jsonb_each(p_scores) as entry
  loop
    component := item.key;
    if component not in ('quiz', 'assignment', 'midterm') then
      raise exception 'Unsupported grade component: %', component;
    end if;

    record_id := 'classify-grade-' || md5(school || '|' || p_student_id || '|' || p_subject_id || '|' || component);

    if jsonb_typeof(item.value) = 'null' then
      delete from public.nilai
      where school_id = school and id = record_id;
      get diagnostics records_saved = row_count;
      continue;
    end if;

    if jsonb_typeof(item.value) <> 'number' then
      raise exception 'Each grade must be a number or null.';
    end if;

    score_value := (item.value #>> '{}')::numeric;
    if score_value < 0 or score_value > 100 then
      raise exception 'Grade must be between 0 and 100.';
    end if;

    insert into public.nilai (
      school_id, id, tugas_id, siswa_id, kelas_id, mapel_id, nama_penilaian,
      skor, skor_maksimal, tanggal_nilai, semester, tahun_ajaran, status, data_tambahan
    )
    select
      school,
      record_id,
      null,
      p_student_id,
      class.id,
      subject.id,
      case component
        when 'quiz' then 'Classify Desktop Quiz'
        when 'assignment' then 'Classify Desktop Assignment'
        when 'midterm' then 'Classify Desktop Midterm'
      end,
      score_value,
      100,
      now(),
      coalesce(subject.semester, ''),
      coalesce(subject.tahun_ajaran, class.tahun_ajaran, ''),
      'active',
      jsonb_build_object('source', 'classify_desktop', 'classify_component', component)
    from public.kelas as class
    join public.mata_pelajaran as subject
      on subject.school_id = class.school_id
     and subject.id = p_subject_id
    where class.school_id = school and class.id = target_class_id
    on conflict (school_id, id) do update
      set skor = excluded.skor,
          skor_maksimal = excluded.skor_maksimal,
          tanggal_nilai = now(),
          status = 'active',
          data_tambahan = excluded.data_tambahan,
          updated_at = now();

    records_saved := records_saved + 1;
  end loop;

  return jsonb_build_object('recordsSaved', records_saved);
end;
$function$;

revoke all on function public.classify_save_gradebook(text, text, jsonb) from public, anon;
grant execute on function public.classify_save_gradebook(text, text, jsonb) to authenticated;

-- Enrich the existing teacher endpoint from canonical school data without changing its public RPC name.
alter function public.classify_teacher_workspace() rename to classify_teacher_workspace_core;
revoke all on function public.classify_teacher_workspace_core() from public, anon, authenticated;

create or replace function public.classify_teacher_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  teacher_id text;
  school text;
  payload jsonb;
  enriched_students jsonb;
  schedule_data jsonb;
  attendance_data jsonb;
  grade_data jsonb;
  agenda_data jsonb;
  uniform_data jsonb;
  duty_data jsonb;
begin
  payload := public.classify_teacher_workspace_core();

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

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', schedule.id,
    'subject', case lower(subject.nama_mapel)
      when 'bahasa inggris' then 'English'
      when 'seni budaya' then 'Art'
      when 'pjok' then 'Physical Education'
      when 'matematika' then 'Mathematics'
      when 'ekonomi' then 'Economics'
      when 'bahasa indonesia' then 'Indonesian'
      when 'fisika' then 'Physics'
      else subject.nama_mapel
    end,
    'className', class.nama_kelas,
    'room', coalesce(schedule.lokasi, ''),
    'day', schedule.hari,
    'timeRange', to_char(schedule.waktu_mulai, 'HH24:MI') || ' - ' || to_char(schedule.waktu_selesai, 'HH24:MI'),
    'topic', case lower(subject.nama_mapel)
      when 'bahasa inggris' then 'English'
      when 'seni budaya' then 'Art'
      when 'pjok' then 'Physical Education'
      when 'matematika' then 'Mathematics'
      when 'ekonomi' then 'Economics'
      when 'bahasa indonesia' then 'Indonesian'
      when 'fisika' then 'Physics'
      else subject.nama_mapel
    end,
    'topicId', subject.nama_mapel,
    'studentCount', (
      select count(distinct student.id)::integer
      from public.pengguna_kelas as membership
      join public.pengguna as student
        on student.school_id = membership.school_id
       and student.id = membership.pengguna_id
      join auth.users as app_user on app_user.id::text = student.auth_uid
      where membership.school_id = school
        and membership.kelas_id = class.id
        and membership.peran = 'siswa'
        and membership.is_primary
        and lower(student.role) in ('siswa', 'student')
        and student.status = 'active'
    ),
    'status', 'upcoming'
  ) order by schedule.hari, schedule.waktu_mulai), '[]'::jsonb)
  into schedule_data
  from public.jadwal as schedule
  join public.kelas as class
    on class.school_id = schedule.school_id
   and class.id = schedule.kelas_id
   and class.status = 'active'
  join public.mata_pelajaran as subject
    on subject.school_id = schedule.school_id
   and subject.id = schedule.mapel_id
   and subject.guru_id = teacher_id
   and subject.status = 'active'
  where schedule.school_id = school
    and schedule.guru_id = teacher_id
    and schedule.status = 'active'
    and exists (
      select 1 from public.kelas_mata_pelajaran as class_subject
      where class_subject.school_id = schedule.school_id
        and class_subject.kelas_id = schedule.kelas_id
        and class_subject.mapel_id = schedule.mapel_id
    );

  with attendance_source as (
    select
      attendance.siswa_id as student_id,
      attendance.kelas_id as class_id,
      class.nama_kelas as class_name,
      attendance.tanggal as attendance_date,
      coalesce(attendance.data_tambahan->>'subject_id', schedule.mapel_id) as subject_id,
      case lower(coalesce(attendance.data_tambahan->>'app_status', attendance.status_kehadiran))
        when 'hadir' then 'present'
        when 'present' then 'present'
        when 'izin' then 'permission'
        when 'permission' then 'permission'
        when 'sakit' then 'sick'
        when 'sick' then 'sick'
        when 'alpa' then 'absent'
        when 'absent' then 'absent'
        when 'dispensasi' then 'dispensation'
        when 'dispensation' then 'dispensation'
        when 'excused' then 'excused'
        else null
      end as app_status,
      coalesce(attendance.updated_at, now()) as updated_at,
      case lower(subject.nama_mapel)
        when 'bahasa inggris' then 'English'
        when 'seni budaya' then 'Art'
        when 'pjok' then 'Physical Education'
        when 'matematika' then 'Mathematics'
        when 'ekonomi' then 'Economics'
        when 'bahasa indonesia' then 'Indonesian'
        when 'fisika' then 'Physics'
        else subject.nama_mapel
      end as subject_name
    from public.kehadiran as attendance
    join public.pengguna as student
      on student.school_id = attendance.school_id
     and student.id = attendance.siswa_id
    join public.pengguna_kelas as membership
      on membership.school_id = student.school_id
     and membership.pengguna_id = student.id
     and membership.kelas_id = attendance.kelas_id
     and membership.peran = 'siswa'
     and membership.is_primary
    join auth.users as app_user on app_user.id::text = student.auth_uid
    join public.kelas as class
      on class.school_id = attendance.school_id
     and class.id = attendance.kelas_id
     and class.status = 'active'
    left join public.jadwal as schedule
      on schedule.school_id = attendance.school_id
     and schedule.id = attendance.jadwal_id
    left join public.mata_pelajaran as subject
      on subject.school_id = attendance.school_id
     and subject.id = coalesce(attendance.data_tambahan->>'subject_id', schedule.mapel_id)
     and subject.status = 'active'
    where attendance.school_id = school
      and student.status = 'active'
      and lower(student.role) in ('siswa', 'student')
      and (
        (subject.id is not null and subject.guru_id = teacher_id and exists (
          select 1 from public.kelas_mata_pelajaran as class_subject
          where class_subject.school_id = class.school_id
            and class_subject.kelas_id = class.id
            and class_subject.mapel_id = subject.id
        ))
        or (subject.id is null and class.wali_kelas_id = teacher_id)
      )
  ), attendance_valid as (
    select * from attendance_source where app_status is not null
  ), attendance_latest as (
    select distinct on (attendance_date, class_id, subject_id, student_id) *
    from attendance_valid
    order by attendance_date desc, class_id, subject_id, student_id, updated_at desc
  ), attendance_grouped as (
    select
      attendance_date,
      class_id,
      class_name,
      subject_id,
      subject_name,
      max(updated_at) as submitted_at,
      jsonb_object_agg(student_id, app_status) as statuses
    from attendance_latest
    group by attendance_date, class_id, class_name, subject_id, subject_name
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', attendance_date,
    'teacherId', auth.uid()::text,
    'subject', subject_name,
    'className', class_name,
    'submittedAt', submitted_at,
    'statuses', statuses
  ) order by attendance_date desc, class_name, subject_name), '[]'::jsonb)
  into attendance_data
  from attendance_grouped;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', grade.id,
    'studentId', student.id,
    'studentName', student.nama,
    'classId', class.id,
    'className', class.nama_kelas,
    'subjectId', subject.id,
    'subject', case lower(subject.nama_mapel)
      when 'bahasa inggris' then 'English'
      when 'seni budaya' then 'Art'
      when 'pjok' then 'Physical Education'
      when 'matematika' then 'Mathematics'
      when 'ekonomi' then 'Economics'
      when 'bahasa indonesia' then 'Indonesian'
      when 'fisika' then 'Physics'
      else subject.nama_mapel
    end,
    'assessmentName', grade.nama_penilaian,
    'score', grade.skor,
    'maxScore', grade.skor_maksimal,
    'recordedAt', grade.tanggal_nilai,
    'note', coalesce(grade.catatan, '')
  ) order by grade.tanggal_nilai desc nulls last, grade.created_at desc), '[]'::jsonb)
  into grade_data
  from public.nilai as grade
  join public.pengguna as student
    on student.school_id = grade.school_id
   and student.id = grade.siswa_id
   and student.status = 'active'
   and lower(student.role) in ('siswa', 'student')
  join auth.users as app_user on app_user.id::text = student.auth_uid
  join public.kelas as class
    on class.school_id = grade.school_id
   and class.id = grade.kelas_id
   and class.status = 'active'
  join public.mata_pelajaran as subject
    on subject.school_id = grade.school_id
   and subject.id = grade.mapel_id
   and subject.guru_id = teacher_id
   and subject.status = 'active'
  where grade.school_id = school
    and grade.status = 'active'
    and exists (
      select 1 from public.kelas_mata_pelajaran as class_subject
      where class_subject.school_id = grade.school_id
        and class_subject.kelas_id = grade.kelas_id
        and class_subject.mapel_id = grade.mapel_id
    );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', event.id,
    'title', event.title,
    'eventType', coalesce(event.event_type, ''),
    'location', coalesce(event.location, ''),
    'description', coalesce(event.description, ''),
    'classId', event.class_id,
    'className', coalesce(class.nama_kelas, ''),
    'startsAt', event.starts_at,
    'endsAt', event.ends_at,
    'status', event.status
  ) order by event.starts_at), '[]'::jsonb)
  into agenda_data
  from public.agenda as event
  left join public.kelas as class
    on class.school_id = event.school_id
   and class.id = event.class_id
  where event.school_id = school
    and event.status = 'active'
    and (event.class_id is null or (
      class.status = 'active'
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
    ));

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', uniform.id,
    'name', uniform.name,
    'day', uniform.day,
    'description', coalesce(uniform.description, ''),
    'notes', coalesce(uniform.notes, '')
  ) order by uniform.day, uniform.name), '[]'::jsonb)
  into uniform_data
  from public.seragam as uniform
  where uniform.school_id = school and uniform.status = 'active';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', duty.id,
    'classId', duty.class_id,
    'day', duty.day_of_week,
    'studentNames', duty.student_names,
    'notes', coalesce(duty.notes, '')
  ) order by duty.day_of_week, duty.id), '[]'::jsonb)
  into duty_data
  from public.jadwal_piket as duty
  where duty.school_id = school
    and duty.status = 'active'
    and (duty.class_id is null or exists (
      select 1
      from public.kelas as class
      where class.school_id = duty.school_id
        and class.id = duty.class_id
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
    ));

  select coalesce(jsonb_agg(
    student_data.value || jsonb_build_object(
      'scoresBySubject', coalesce((
        select jsonb_object_agg(component_data.subject_name, component_data.scores)
        from (
          with grade_source as (
            select
              case lower(subject.nama_mapel)
                when 'bahasa inggris' then 'English'
                when 'seni budaya' then 'Art'
                when 'pjok' then 'Physical Education'
                when 'matematika' then 'Mathematics'
                when 'ekonomi' then 'Economics'
                when 'bahasa indonesia' then 'Indonesian'
                when 'fisika' then 'Physics'
                else subject.nama_mapel
              end as subject_name,
              grade.data_tambahan->>'classify_component' as saved_component,
              case
                when grade.data_tambahan->>'classify_component' in ('quiz', 'assignment', 'midterm')
                  then grade.data_tambahan->>'classify_component'
                when lower(grade.nama_penilaian) ~ '(kuis|quiz)' then 'quiz'
                when lower(grade.nama_penilaian) ~ '(tugas|assignment)' then 'assignment'
                when lower(grade.nama_penilaian) ~ '(uts|midterm|ujian tengah)' then 'midterm'
                else null
              end as component,
              grade.skor * 100 / nullif(grade.skor_maksimal, 0) as score_percent
            from public.nilai as grade
            join public.mata_pelajaran as subject
              on subject.school_id = grade.school_id
             and subject.id = grade.mapel_id
             and subject.guru_id = teacher_id
             and subject.status = 'active'
            where grade.school_id = school
              and grade.siswa_id = student_data.value->>'id'
              and grade.status = 'active'
          )
          select subject_name, jsonb_strip_nulls(jsonb_build_object(
            'quiz', round(coalesce(
              max(score_percent) filter (where component = 'quiz' and saved_component = 'quiz'),
              avg(score_percent) filter (where component = 'quiz' and saved_component is null)
            ), 1),
            'assignment', round(coalesce(
              max(score_percent) filter (where component = 'assignment' and saved_component = 'assignment'),
              avg(score_percent) filter (where component = 'assignment' and saved_component is null)
            ), 1),
            'midterm', round(coalesce(
              max(score_percent) filter (where component = 'midterm' and saved_component = 'midterm'),
              avg(score_percent) filter (where component = 'midterm' and saved_component is null)
            ), 1)
          )) as scores
          from grade_source
          group by subject_name
        ) as component_data
        where component_data.scores <> '{}'::jsonb
      ), '{}'::jsonb),
      'attendanceBySubject', coalesce((
        select jsonb_object_agg(latest.subject_name, latest.app_status)
        from (
          select distinct on (subject_name)
            case lower(subject.nama_mapel)
              when 'bahasa inggris' then 'English'
              when 'seni budaya' then 'Art'
              when 'pjok' then 'Physical Education'
              when 'matematika' then 'Mathematics'
              when 'ekonomi' then 'Economics'
              when 'bahasa indonesia' then 'Indonesian'
              when 'fisika' then 'Physics'
              else subject.nama_mapel
            end as subject_name,
            case lower(coalesce(attendance.data_tambahan->>'app_status', attendance.status_kehadiran))
              when 'hadir' then 'present'
              when 'present' then 'present'
              when 'izin' then 'permission'
              when 'permission' then 'permission'
              when 'sakit' then 'sick'
              when 'sick' then 'sick'
              when 'alpa' then 'absent'
              when 'absent' then 'absent'
              when 'dispensasi' then 'dispensation'
              when 'dispensation' then 'dispensation'
              when 'excused' then 'excused'
              else null
            end as app_status,
            attendance.tanggal,
            attendance.updated_at
          from public.kehadiran as attendance
          left join public.jadwal as schedule
            on schedule.school_id = attendance.school_id
           and schedule.id = attendance.jadwal_id
          join public.mata_pelajaran as subject
            on subject.school_id = attendance.school_id
           and subject.id = coalesce(attendance.data_tambahan->>'subject_id', schedule.mapel_id)
           and subject.guru_id = teacher_id
           and subject.status = 'active'
          where attendance.school_id = school
            and attendance.siswa_id = student_data.value->>'id'
            and attendance.kelas_id = (select membership.kelas_id
              from public.pengguna_kelas as membership
              where membership.school_id = school
                and membership.pengguna_id = attendance.siswa_id
                and membership.peran = 'siswa'
                and membership.is_primary
              limit 1)
            and exists (
              select 1 from public.kelas_mata_pelajaran as class_subject
              where class_subject.school_id = attendance.school_id
                and class_subject.kelas_id = attendance.kelas_id
                and class_subject.mapel_id = subject.id
            )
          order by subject_name, attendance.tanggal desc, attendance.updated_at desc
        ) as latest
        where latest.app_status is not null
      ), '{}'::jsonb),
      'uniformNotes', case when class.wali_kelas_id = teacher_id then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', note.id,
          'studentId', note.student_id,
          'category', note.category,
          'note', coalesce(note.note, ''),
          'recordedOn', note.recorded_on,
          'teacherName', note_teacher.nama
        ) order by note.recorded_on desc, note.created_at desc)
        from public.classify_uniform_notes as note
        join public.pengguna as note_teacher
          on note_teacher.school_id = note.school_id
         and note_teacher.id = note.teacher_id
        where note.school_id = school
          and note.student_id = student.id
          and note.class_id = class.id
      ), '[]'::jsonb) else '[]'::jsonb end
    ) order by class.nama_kelas, student.nis, student.nama), '[]'::jsonb)
  into enriched_students
  from jsonb_array_elements(coalesce(payload->'students', '[]'::jsonb)) as student_data(value)
  join public.pengguna as student
    on student.school_id = school
   and student.id = student_data.value->>'id'
  join public.pengguna_kelas as membership
    on membership.school_id = student.school_id
   and membership.pengguna_id = student.id
   and membership.peran = 'siswa'
   and membership.is_primary
  join public.kelas as class
    on class.school_id = membership.school_id
   and class.id = membership.kelas_id
   and class.status = 'active';

  payload := jsonb_set(payload, '{students}', coalesce(enriched_students, '[]'::jsonb), true);
  return payload || jsonb_build_object(
    'schedules', coalesce(schedule_data, '[]'::jsonb),
    'dailyAttendance', coalesce(attendance_data, '[]'::jsonb),
    'grades', coalesce(grade_data, '[]'::jsonb),
    'agenda', coalesce(agenda_data, '[]'::jsonb),
    'uniformSchedule', coalesce(uniform_data, '[]'::jsonb),
    'dutySchedules', coalesce(duty_data, '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.classify_teacher_workspace() from public, anon;
grant execute on function public.classify_teacher_workspace() to authenticated;
