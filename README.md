# Classify — Portal Admin Sekolah

Prototype web berbahasa Indonesia untuk admin sekolah. Data demonstrasi tersimpan di Firestore Emulator dan perubahan dilakukan melalui Express API dengan Firebase Authentication Emulator.

## Menjalankan secara lokal

Persyaratan: Node.js 22.12+ dan Java 21+ (Firebase Emulator Suite).

```powershell
npm install
npm run dev:local
```

Buka `http://127.0.0.1:5173`. Emulator UI tersedia di `http://127.0.0.1:4000`.

Seed awal dibuat otomatis saat emulator siap. Akun demo:

- Email: `admin@tugasnih.local`
- Kata sandi: `TugasNih2026!`

Data disimpan di `schools/demo-school`. Isi bersifat sintetis untuk prototipe, bukan data sekolah nyata. Emulator menggunakan project ID `demo-tugasnih-admin` agar operasi lokal tidak menyentuh project Firebase live.

## Arsitektur data dan akses

Browser masuk melalui Firebase Auth. API memverifikasi ID token dan custom claims `role=school-admin` serta `schoolId`, kemudian menggunakan Firebase Admin SDK untuk membaca atau menulis Firestore. UI tidak menulis langsung ke Firestore; `firestore.rules` menolak akses langsung dari klien. Mutasi data melalui API menambahkan catatan ke `schools/{schoolId}/auditLogs`.

Data demo tersedia di koleksi `members`, `classes`, `attendance`, `payments`, `events`, `subjects`, `schedules`, `assignments`, `grades`, `uniforms`, `duties`, dan `auditLogs` di bawah dokumen sekolah. Endpoint API berada di `/api`; pemeriksaan kesehatan `/api/health` tidak membutuhkan login.

Portal admin mencakup profil siswa dan guru, akun masuk Firebase, roster kelas, jadwal dan nilai, kalender, kehadiran, pembayaran, administrasi sekolah, laporan, backup/pemulihan, serta riwayat audit. Perubahan yang dibuat platform lain di sekolah yang sama dimuat ulang di portal paling lama sekitar 30 detik saat halaman aktif.

## Firebase production dan Vercel

Project Firebase live: `classify-63510`. Database Cloud Firestore default memakai Standard edition di Jakarta (`asia-southeast2`) dan dimulai dengan rules production yang menolak akses langsung dari browser. Email/password Authentication aktif. Data aplikasi hanya bisa dibaca melalui API setelah token memiliki custom claims `role=school-admin` dan `schoolId`.

Vercel memakai Vite untuk halaman statis dan function entry point di `api/*.js` untuk meneruskan endpoint ke Express API. Function berjalan di region Singapore (`sin1`), dekat dengan database Jakarta. Tambahkan environment variables di project Vercel:

```text
VITE_FIREBASE_API_KEY=<Firebase Web App apiKey>
VITE_FIREBASE_AUTH_DOMAIN=classify-63510.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=classify-63510
VITE_FIREBASE_APP_ID=<Firebase Web App appId>
VITE_USE_FIREBASE_EMULATORS=false
FIREBASE_PROJECT_ID=classify-63510
FIREBASE_SERVICE_ACCOUNT_JSON=<restricted service-account JSON; mark sensitive>
ADMIN_SCHOOL_ID=classify-school
```

`FIREBASE_SERVICE_ACCOUNT_JSON` must belong to a dedicated service account with the Firestore read/write permissions and Firebase Authentication user-management/custom-claim permissions required by this API. Keep it in Vercel's encrypted environment settings, never under a `VITE_` name, `.env.local`, or source control. The Firebase Web App API key is public client configuration; it is not an Admin credential.

After Vercel creates the deployment domain, add that exact hostname to Firebase Authentication > Settings > Authorized domains. Create the first user in Firebase Authentication > Users with an email and password chosen by the administrator, then assign its school claim and create the school record from a trusted machine:

```powershell
$env:FIREBASE_TARGET = 'production'
$env:FIREBASE_PROJECT_ID = 'classify-63510'
$env:ADMIN_EMAIL = 'admin@example.com'
$env:ADMIN_SCHOOL_ID = 'classify-school'
$env:SCHOOL_NAME = 'Nama Sekolah'
$env:FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON = Get-Content -Raw 'C:\secure\firebase-admin.json'
npm run provision:admin
```

The provisioning credential needs Firebase Authentication Admin and Firestore write access. Store it outside the repository and remove the environment variable after provisioning. The administrator must sign out and back in to refresh the custom claim. When an admin creates a student or teacher, Classify also creates their Firebase Auth account and shows a password setup link to share with them.

The production demo uses a separate Firestore tenant, `schools/demo-school`. Its synthetic sample records are initialized once from the Vercel API health route and only fill missing fixed demo IDs; they never write to `classify-school` and never create student/teacher Auth accounts. The Firebase Emulator remains the isolated local development database.

Local development remains isolated on `demo-tugasnih-admin`; `npm run dev:local` continues to seed only the Firebase emulators.
