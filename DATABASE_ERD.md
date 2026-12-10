# Classify Supabase database ERD

This ERD covers the 22 application tables visible in the live public Data API schema on 2026-12-09, plus the Supabase Auth identity table referenced by user-owned data. The retired school_records table is excluded.

classify_user_data was not present in the live API schema during inspection. If another app expects it, verify that it was created in this same project and exposed through the Data API.

## Core academics

~~~mermaid
erDiagram
    schools ||--o{ pengguna : contains
    schools ||--o{ kelas : contains
    schools ||--o{ mata_pelajaran : contains
    schools ||--o{ pengguna_kelas : contains
    schools ||--o{ kelas_mata_pelajaran : contains
    schools ||--o{ jadwal : contains
    schools ||--o{ tugas : contains
    schools ||--o{ nilai : contains

    pengguna ||--o{ pengguna_kelas : membership
    kelas ||--o{ pengguna_kelas : has_members
    kelas ||--o{ kelas_mata_pelajaran : offers
    mata_pelajaran ||--o{ kelas_mata_pelajaran : assigned_to
    pengguna o|--o{ kelas : homeroom_teacher
    pengguna o|--o{ mata_pelajaran : subject_teacher
    kelas ||--o{ jadwal : schedules
    mata_pelajaran ||--o{ jadwal : scheduled_subject
    pengguna ||--o{ jadwal : teaches
    kelas ||--o{ tugas : assigns
    mata_pelajaran ||--o{ tugas : for_subject
    pengguna ||--o{ tugas : created_by
    pengguna ||--o{ nilai : receives
    kelas o|--o{ nilai : class_context
    mata_pelajaran ||--o{ nilai : subject_context
    tugas o|--o{ nilai : graded_task

    schools {
        text id PK
        jsonb data
        timestamptz updated_at
    }
    pengguna {
        text school_id PK, FK
        text id PK
        text auth_uid UK
        text nama
        text email
        text role
    }
    kelas {
        text school_id PK, FK
        text id PK
        text nama_kelas
        text wali_kelas_id FK
        text tahun_ajaran
    }
    mata_pelajaran {
        text school_id PK, FK
        text id PK
        text nama_mapel
        text guru_id FK
        text semester
    }
    pengguna_kelas {
        text school_id PK, FK
        text pengguna_id PK, FK
        text kelas_id PK, FK
        text tahun_ajaran PK
        boolean is_primary
    }
    kelas_mata_pelajaran {
        text school_id PK, FK
        text kelas_id PK, FK
        text mapel_id PK, FK
        text tahun_ajaran PK
    }
    jadwal {
        text school_id PK, FK
        text id PK
        text kelas_id FK
        text mapel_id FK
        text guru_id FK
        text hari
        time waktu_mulai
        time waktu_selesai
    }
    tugas {
        text school_id PK, FK
        text id PK
        text kelas_id FK
        text mapel_id FK
        text guru_id FK
        text judul_tugas
        timestamptz tanggal_deadline
    }
    nilai {
        text school_id PK, FK
        text id PK
        text siswa_id FK
        text tugas_id FK
        text kelas_id FK
        text mapel_id FK
        numeric skor
    }
~~~

## Attendance and billing

~~~mermaid
erDiagram
    schools ||--o{ kehadiran : contains
    schools ||--o{ pembayaran : contains
    schools ||--o{ classify_teacher_attendance : contains
    schools ||--o{ classify_uniform_notes : contains
    pengguna o|--o{ kehadiran : student_or_teacher
    kelas o|--o{ kehadiran : class_context
    jadwal o|--o{ kehadiran : schedule_context
    pengguna ||--o{ pembayaran : pays
    kelas o|--o{ pembayaran : class_context

    schools {
        text id PK
    }
    pengguna {
        text school_id PK, FK
        text id PK
    }
    kelas {
        text school_id PK, FK
        text id PK
    }
    jadwal {
        text school_id PK, FK
        text id PK
    }
    kehadiran {
        text school_id PK, FK
        text id PK
        text siswa_id FK "nullable"
        text guru_id FK "nullable"
        text kelas_id FK "nullable"
        text jadwal_id FK "nullable"
        date tanggal
    }
    pembayaran {
        text school_id PK, FK
        text id PK
        text siswa_id FK
        text kelas_id FK "nullable"
        numeric jumlah
        text status
    }
    classify_teacher_attendance {
        text school_id PK, FK
        text id PK
        text teacher_id
        date attendance_date
        text status
    }
    classify_uniform_notes {
        text school_id PK, FK
        text id PK
        text student_id
        text class_id
        text teacher_id
        text category
    }
~~~

## School operations

~~~mermaid
erDiagram
    schools ||--o{ agenda : contains
    schools ||--o{ seragam : contains
    schools ||--o{ jadwal_piket : contains
    schools ||--o{ audit_logs : contains
    schools ||--o{ school_seed_state : contains
    kelas o|--o{ agenda : event_for
    kelas o|--o{ jadwal_piket : duty_roster

    schools {
        text id PK
    }
    kelas {
        text school_id PK, FK
        text id PK
    }
    agenda {
        text school_id PK, FK
        text id PK
        text class_id FK "nullable"
        text title
        timestamptz starts_at
    }
    seragam {
        text school_id PK, FK
        text id PK
        text name
        text day
    }
    jadwal_piket {
        text school_id PK, FK
        text id PK
        text class_id FK "nullable"
        text day_of_week
    }
    audit_logs {
        text school_id PK, FK
        text id PK
        text actor_uid
        text action
        jsonb detail
    }
    school_seed_state {
        text school_id PK, FK
        text id PK
        integer version
        jsonb record_counts
    }
~~~

## Auth and teacher app tables

~~~mermaid
erDiagram
    auth_users ||--o| classify_workspaces : owns
    auth_users ||--o{ classify_user_presence : has_sessions

    auth_users {
        uuid id PK
    }
    classify_workspaces {
        uuid user_id PK, FK
        jsonb state
        timestamptz updated_at
    }
    classify_user_presence {
        uuid user_id PK, FK
        uuid session_id PK
        timestamptz last_seen_at
    }
    classify_teacher_profiles {
        uuid user_id PK
        text display_name
        text avatar_url
        text subjects "PostgreSQL text[]"
        text homeroom_class
        timestamptz updated_at
    }
    classify_notifications {
        uuid id PK
        text school_id
        uuid recipient_user_id
        text assignment_id
        text title
        timestamptz created_at
        timestamptz read_at
    }
~~~

## Field reference

The diagrams show the primary fields and keys. Remaining columns are listed here so the ERD stays readable.

- pengguna: no_telepon text; nis text; bidang text; status text; tanggal_daftar timestamptz; data_tambahan jsonb.
- kelas: tingkat text; status text; created_at and updated_at timestamptz; data_tambahan jsonb.
- mata_pelajaran: kode, deskripsi, tingkat, tahun_ajaran, status text; created_at and updated_at timestamptz; data_tambahan jsonb.
- pengguna_kelas: peran text; created_at timestamptz.
- kelas_mata_pelajaran: no additional columns.
- jadwal: lokasi, semester, tahun_ajaran, status text; created_at and updated_at timestamptz; data_tambahan jsonb.
- tugas: deskripsi, jenis, semester, tahun_ajaran, status text; tanggal_mulai, created_at and updated_at timestamptz; nilai_maksimal numeric; data_tambahan jsonb.
- nilai: nama_penilaian, catatan, semester, tahun_ajaran, status text; skor_maksimal numeric; tanggal_nilai, created_at and updated_at timestamptz; data_tambahan jsonb.
- kehadiran: status_kehadiran, keterangan, updated_by text; updated_at timestamptz; data_tambahan jsonb.
- pembayaran: jenis_pembayaran, bukti_bayar, status, recorded_by, catatan text; tanggal_bayar, created_at and updated_at timestamptz; data_tambahan jsonb.
- agenda: event_type, location, description, status text; ends_at, created_at and updated_at timestamptz; data_tambahan jsonb.
- seragam: description, notes, status text; created_at and updated_at timestamptz; data_tambahan jsonb.
- jadwal_piket: student_names, notes, status text; created_at and updated_at timestamptz; data_tambahan jsonb.
- audit_logs: actor_email, entity, entity_id text; created_at timestamptz; data_tambahan jsonb.
- school_seed_state: seeded_at timestamptz; data_tambahan jsonb.
- classify_user_presence: last_seen_at timestamptz, defaults to clock_timestamp(); composite primary key (user_id, session_id).
- classify_workspaces: updated_at timestamptz, defaults to now(); user_id references auth.users.id.
- classify_teacher_profiles: avatar_url and homeroom_class text are nullable.
- classify_teacher_attendance: subject, session, notes, updated_by text; updated_by nullable; updated_at timestamptz. school_id references schools.id; teacher_id has no FK surfaced in the live API schema.
- classify_notifications: message text; created_at timestamptz, defaults to now(); read_at timestamptz is nullable. No FK relationships were surfaced in the live API schema.
- classify_uniform_notes: note text is nullable; recorded_on date and created_at timestamptz. school_id references schools.id; student_id, class_id, and teacher_id have no FK surfaced in the live API schema.

## Relationship notes

- School-owned records are scoped by school_id. Composite foreign keys keep defined links within the same school.
- pengguna_kelas and kelas_mata_pelajaran are many-to-many join tables.
- kehadiran must reference exactly one of a student or teacher; the check constraint prevents both being null or both being set.
- classify_workspaces stores one JSON workspace per Supabase Auth user. classify_user_presence stores session presence per Auth user.
- classify_teacher_profiles, classify_teacher_attendance, classify_notifications, and classify_uniform_notes are present in the live API schema but have no creation migrations in this repository. Fields that resemble IDs without FK markers are not represented as relationships.
- auth_users represents only auth.users.id. Supabase-managed authentication columns are outside this application ERD.
- The live API schema exposed 22 application tables; classify_user_data was absent at inspection time.
