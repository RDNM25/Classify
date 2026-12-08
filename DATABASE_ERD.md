# Classify database ERD

This diagram reflects the live `public` schema in the Classify Supabase project. School-owned tables are tenant-scoped by `school_id`; `school_records` is no longer part of the schema.

```mermaid
erDiagram
    schools ||--o{ pengguna : contains
    schools ||--o{ kelas : contains
    schools ||--o{ mata_pelajaran : contains
    schools ||--o{ pengguna_kelas : contains
    schools ||--o{ kelas_mata_pelajaran : contains
    schools ||--o{ jadwal : contains
    schools ||--o{ tugas : contains
    schools ||--o{ nilai : contains
    schools ||--o{ kehadiran : contains
    schools ||--o{ pembayaran : contains
    schools ||--o{ agenda : contains
    schools ||--o{ seragam : contains
    schools ||--o{ jadwal_piket : contains
    schools ||--o{ audit_logs : contains
    schools ||--o{ school_seed_state : contains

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

    pengguna ||--o{ kehadiran : attendance_for
    kelas o|--o{ kehadiran : class_context
    jadwal o|--o{ kehadiran : schedule_context
    pengguna ||--o{ pembayaran : pays
    kelas o|--o{ pembayaran : class_context

    kelas o|--o{ agenda : event_for
    kelas o|--o{ jadwal_piket : duty_roster

    schools {
        text id PK
        jsonb data
        timestamptz updated_at
    }

    pengguna {
        text school_id PK "FK schools.id"
        text id PK
        text auth_uid UK
        text nama
        text email
        text no_telepon
        text nis
        text bidang
        text role
        text status
        timestamptz tanggal_daftar
        jsonb data_tambahan
    }

    kelas {
        text school_id PK "FK schools.id"
        text id PK
        text nama_kelas
        text tingkat
        text tahun_ajaran
        text wali_kelas_id FK "nullable; FK pengguna.id in same school"
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    mata_pelajaran {
        text school_id PK "FK schools.id"
        text id PK
        text nama_mapel
        text kode
        text deskripsi
        text tingkat
        text guru_id FK "nullable; FK pengguna.id in same school"
        text semester
        text tahun_ajaran
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    pengguna_kelas {
        text school_id PK "FK schools.id"
        text pengguna_id PK, FK
        text kelas_id PK, FK
        text tahun_ajaran PK
        text peran
        boolean is_primary
        timestamptz created_at
    }

    kelas_mata_pelajaran {
        text school_id PK "FK schools.id"
        text kelas_id PK, FK
        text mapel_id PK, FK
        text tahun_ajaran PK
    }

    jadwal {
        text school_id PK "FK schools.id"
        text id PK
        text kelas_id FK
        text mapel_id FK
        text guru_id FK
        text hari
        time waktu_mulai
        time waktu_selesai
        text lokasi
        text semester
        text tahun_ajaran
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    tugas {
        text school_id PK "FK schools.id"
        text id PK "also part of unique FK target"
        text judul_tugas
        text deskripsi
        text jenis
        timestamptz tanggal_mulai
        timestamptz tanggal_deadline
        text kelas_id FK
        text mapel_id FK
        text guru_id FK
        numeric nilai_maksimal
        text semester
        text tahun_ajaran
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    nilai {
        text school_id PK "FK schools.id"
        text id PK
        text tugas_id FK "nullable; composite FK with school_id and mapel_id"
        text siswa_id FK
        text kelas_id FK "nullable"
        text mapel_id FK
        text nama_penilaian
        numeric skor
        numeric skor_maksimal
        timestamptz tanggal_nilai
        text catatan
        text semester
        text tahun_ajaran
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    kehadiran {
        text school_id PK "FK schools.id"
        text id PK
        text siswa_id FK
        text kelas_id FK "nullable"
        text jadwal_id FK "nullable"
        date tanggal
        text status_kehadiran
        text keterangan
        timestamptz updated_at
        text updated_by
        jsonb data_tambahan
    }

    pembayaran {
        text school_id PK "FK schools.id"
        text id PK
        text siswa_id FK
        text kelas_id FK "nullable"
        text jenis_pembayaran
        numeric jumlah
        timestamptz tanggal_bayar
        text bukti_bayar
        text status
        text recorded_by
        text catatan
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    agenda {
        text school_id PK "FK schools.id"
        text id PK
        text title
        text event_type
        text location
        text description
        text class_id FK "nullable"
        timestamptz starts_at
        timestamptz ends_at
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    seragam {
        text school_id PK "FK schools.id"
        text id PK
        text name
        text day
        text description
        text notes
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    jadwal_piket {
        text school_id PK "FK schools.id"
        text id PK
        text class_id FK "nullable"
        text day_of_week
        text student_names
        text notes
        text status
        timestamptz created_at
        timestamptz updated_at
        jsonb data_tambahan
    }

    audit_logs {
        text school_id PK "FK schools.id"
        text id PK
        text actor_uid
        text actor_email
        text action
        text entity
        text entity_id
        jsonb detail
        timestamptz created_at
        jsonb data_tambahan
    }

    school_seed_state {
        text school_id PK "FK schools.id"
        text id PK
        integer version
        timestamptz seeded_at
        jsonb record_counts
        jsonb data_tambahan
    }
```

## Relationship notes

- `pengguna_kelas` resolves the many-to-many relationship between users and classes and stores the school year, membership role, and primary-class flag.
- `kelas_mata_pelajaran` resolves the many-to-many relationship between classes and subjects.
- `nilai.tugas_id` is optional. When present, its foreign key also checks that the grade and task use the same subject.
- All school-owned relationships include `school_id`, so a record can only reference another record in the same school.
- `schools.data` stores school-level metadata. Passwords remain with Firebase Authentication; `pengguna.auth_uid` links a database user to that identity.
- `data_tambahan` keeps supplemental application fields that do not have dedicated columns.
