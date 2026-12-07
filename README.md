# TugasNih — Portal Admin Sekolah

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

Data demo tersedia di koleksi `members`, `classes`, `attendance`, `payments`, `events`, dan `auditLogs` di bawah dokumen sekolah. Endpoint API berada di `/api`; pemeriksaan kesehatan `/api/health` tidak membutuhkan login.

## Menghubungkan Firebase live

Belum ada project Firebase yang dipilih atau konfigurasi kredensial yang diberikan, jadi prototype ini belum terhubung ke database live. Untuk koneksi live, pilih project dan region Firestore terlebih dahulu, daftarkan aplikasi web Firebase, lalu siapkan Authentication dan Firestore. Isi nilai konfigurasi Firebase Web App di `.env.local`, ubah `VITE_USE_FIREBASE_EMULATORS=false`, dan siapkan Application Default Credentials untuk proses server. Jangan commit file service account atau `.env.local`.

Sebelum menonaktifkan emulator, tambahkan akun admin nyata dengan claims `role` dan `schoolId`, tinjau dan deploy Firestore Rules, lalu tempatkan API Express di lingkungan server tepercaya. Firebase Admin SDK melewati Firestore Security Rules, sehingga kontrol akses API server tetap wajib. Lihat dokumentasi resmi [Firebase Web setup](https://firebase.google.com/docs/web/setup), [Firestore Emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore), dan [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/rules-conditions).
