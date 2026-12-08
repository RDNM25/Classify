# Classify — Portal Admin Sekolah

Portal admin sekolah berbahasa Indonesia. Data sekolah dibaca dan ditulis melalui Express API ke Supabase Postgres. Firebase Authentication masih dipakai untuk login; browser tidak mengakses database secara langsung.

## Menjalankan secara lokal

Persyaratan: Node.js 22.12+ dan Java 21+ untuk Firebase Auth Emulator.

```powershell
npm install
npm run dev:local
```

Buka `http://127.0.0.1:5173`. Emulator UI tersedia di `http://127.0.0.1:4000`.

Pastikan `.env.local` berisi konfigurasi Firebase Auth Emulator serta:

```text
SUPABASE_URL=<URL proyek Supabase>
SUPABASE_SECRET_KEY=<secret key server Supabase>
```

Jangan beri prefix `VITE_` pada secret key. Key tersebut hanya digunakan oleh server API.

Seed awal membuat akun demo pada Firebase Auth Emulator dan menyimpan data demo sekali ke Supabase, di bawah `schools/demo-school`. Akun demo lokal:

- Email: `admin@tugasnih.local`
- Kata sandi: `TugasNih2026!`

Isi data bersifat sintetis untuk prototipe, bukan data sekolah nyata.

## Arsitektur data dan akses

Browser memakai Firebase Auth untuk login. API memverifikasi Firebase ID token dan custom claims `role=school-admin` serta `schoolId`, lalu menyimpan data melalui tabel khusus di Supabase. `public.schools` menyimpan identitas dan pengaturan tenant. Data operasional berada di `pengguna`, `kelas`, `mata_pelajaran`, `pengguna_kelas`, `kelas_mata_pelajaran`, `jadwal`, `tugas`, `nilai`, `kehadiran`, `pembayaran`, `agenda`, `seragam`, `jadwal_piket`, `audit_logs`, dan `school_seed_state`. Tidak ada lagi tabel dokumen generik `school_records`. Secret key Supabase tetap di server; API membatasi operasi ke `schoolId` milik admin.

Row Level Security aktif pada tabel Supabase. Akses aplikasi berjalan melalui API server, bukan dengan memberikan secret key kepada browser. Endpoint API berada di `/api`; `/api/health` memeriksa koneksi database tanpa login.

Diagram entitas dan relasi database tersedia di [DATABASE_ERD.md](DATABASE_ERD.md).

Data demo disimpan di tabel relasional khusus pada tenant `demo-school`, termasuk pengguna, kelas, mata pelajaran, jadwal, tugas, nilai, kehadiran, pembayaran, agenda, seragam, dan piket.

## Vercel

Tambahkan environment variables berikut pada environment Production dan Preview yang diperlukan:

```text
SUPABASE_URL=<URL proyek Supabase>
SUPABASE_SECRET_KEY=<secret key server Supabase; mark sensitive>
FIREBASE_PROJECT_ID=classify-63510
VITE_FIREBASE_API_KEY=<Firebase Web App apiKey>
VITE_FIREBASE_AUTH_DOMAIN=classify-63510.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=classify-63510
VITE_FIREBASE_APP_ID=<Firebase Web App appId>
VITE_USE_FIREBASE_EMULATORS=false
FIREBASE_SERVICE_ACCOUNT_JSON=<optional; needed for Firebase account-management actions>
```

The Supabase secret key must never use a `VITE_` name or be included in client bundles. The API verifies ordinary Firebase ID tokens using Firebase's public signing keys, so regular Supabase data reads and writes do not require a Firebase service-account key. Firebase Admin credentials are still needed for actions that create or update Firebase Auth accounts.

The Vercel project uses Vite for the static app and `api/*.js` functions to forward requests to Express. Functions run in Singapore (`sin1`). The production demo school is seeded into Supabase once from the API health route; its sample records use the `demo-school` tenant.

## Data migration status

The running API is connected to Supabase. The Supabase schema and demo records are separate from any historical records that may still be in Firebase Firestore. Those older records have not been exported into Supabase yet, so keep the Firebase project until a separate export/import is completed and verified. Firebase Authentication remains in use for existing logins.
