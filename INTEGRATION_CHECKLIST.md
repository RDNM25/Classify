# Classify cross-app integration checklist

The attached teacher, student, and admin specifications define product requirements. The pasted integration brief defines how to execute the work; it does not replace those requirements.

`[x]` means the source implementation is complete. It does not confirm that the live Supabase project has the required migrations or that live behavior has been verified.

## Shared Supabase system

- [x] The web admin, desktop teacher app, and mobile student app resolve to the same Supabase project host: `dfgtgyzuxzbfctnuirnx.supabase.co`.
- [x] The two teacher schoolwide-posting migrations are identical across all 4 local project copies; both group-assignment migrations are present in all four with matching SQL content.
- [x] The push Edge Function source and Supabase README are identical in all three projects.
- [x] The push function deployment config is synchronized in all three projects. The function disables the platform JWT gate because its `withSupabase({ auth: "secret" })` wrapper validates the Supabase secret API key itself.
- [x] Supabase Auth identities are linked to school profiles, and the new teacher/student RPCs enforce role, school, class, and assignment checks.
- [x] Deployed and verified the feature migrations in the live Supabase project, including teacher school directory, assignments, announcements, shared learning materials, attachments, schoolwide teacher posting, and group assignments. The live migration ledger now has 48 entries, including the announcement notification ambiguity fix, both group-assignment migrations, and the student assignment RPC ambiguity fix.
- [x] Verified the new tables have row-level security enabled, both Storage buckets are private, and their teacher upload/delete plus authorized member-read policies use private-schema helpers. Authenticated users still cannot select `public.pengguna` directly.
- [x] Source: active teachers may publish assignments, exams, and announcements to any active class in their own school. Assignment subjects must be linked to the selected class; notifications still target active students in that class. The teacher directory returns all school subjects for posting without widening unrelated teacher views.
- [x] Applied and live-verified `20261211190000_teacher_schoolwide_posting.sql` and `20261211193000_fix_teacher_announcement_notification_variable.sql`. The supplied teacher account authenticated, loaded all 4 classes and 6 posting subjects, posted to XI-A as a non-homeroom teacher using a subject not assigned to them (3 notifications), and published an X-A announcement (3 notifications). Separately, X-A assignment and exam posts were published using a simulated request claim for another active non-homeroom teacher identity; the connected X-A student phone displayed the announcement, assignment, and exam after refresh.
- [x] Applied and live-verified `20261211000000_teacher_assigned_group_tasks.sql` and `20261211060000_classify_assignment_groups.sql`. The supplied teacher account published `LIVE CHECK — Managed Group Assignment — 2026-12-11` to X-A through `classify_publish_assignment_managed`; read-back confirmed 3 group members and 3 student notifications.
- [x] Fixed and live-verified student sign-in. Supabase Auth accepted the student, but `classify_mobile_student_assignments()` failed with PostgreSQL `42702` because its `student_user_id` variable collided with the submissions table column. Migration `20261211072034_fix_mobile_student_assignment_rpc_ambiguity.sql` renames the variable; the RPC now returns the student's assignments, and the same student reached the home screen on the connected phone.
- [ ] Reconcile the remaining migration history differences. The desktop, admin, mobile, and stale local migration directories contain 51, 53, 51, and 51 SQL files; the live migration ledger has 48 entries. Review extra and legacy migration effects before replaying anything.

## Admin website

- [x] Dashboard, school users and access, classes, academics, attendance, payments, school events, administration, reports/CSV exports, backup/restore, profile, and preferences use the authenticated admin API.
- [x] Source: admin backups include school-scoped Supabase assignments, submissions, announcements, feedback, notifications, teacher attendance/uniform notes, and private file metadata. Restore checks the source school and Supabase project; uploaded file binaries remain in Supabase Storage. Required feature migrations are now deployed; live backup/restore still needs an authorized admin account and representative data.
- [x] Admin API mutations validate inputs, scope school records to the authenticated school, and write audit records.
- [x] Source verification: account creation provisions a Supabase Auth user, links its `auth_uid` into `public.pengguna`, applies the teacher/student role and school metadata, and returns a password setup link. Logging in still requires the new user to set a password first.
- [x] Source: admin can review user feedback and move it through new, in-review, and resolved states.
- [x] Live authenticated admin UI session: dashboard loaded 18 users (12 students, 6 teachers), all 4 classes loaded, and all 6 active subject assignments showed their assigned teacher after the API enrichment fix. The production portal's user directory also loaded all 18 accounts with role/class/email, active state, and online status; teacher test accounts use more than one email domain.
- [ ] Verify creating/deactivating a new admin-managed account end-to-end. That requires an authenticated admin session and the new account holder to set a password from the generated setup link.

## Teacher desktop app

- [x] Teacher sign-in and shared class, roster, schedule, attendance, assignment, and grade data use Supabase.
- [x] Source: attendance, gradebook updates, homeroom/uniform notes, teaching notes, teacher profile changes, announcements, and user feedback have server-side operations.
- [x] Source: teachers can publish individual/group assignments and exams; students are notified through the shared notification records.
- [x] Source: teachers can upload private assignment attachments and class learning materials. Students receive authorized, expiring file links.
- [x] Source: teacher review lists submitted, graded, and not-submitted students; grades and feedback return to student records. Responses can be exported as CSV.
- [x] Live backend check: representative linked wali and non-wali teacher identities can read all 4 classes and 12 students, publish to every class, and review student submissions through the authenticated RPCs. The checks used simulated JWT claims for linked account UIDs and rolled back all test data.
- [x] Live backend grading check: one wali and one non-wali teacher each graded a student submission; score and feedback appeared in both teacher and student RPC results and a gradebook row was created. Both temporary workflows were rolled back with no test rows left behind.
- [x] Native Electron desktop window now launches after restoring its declared local Electron runtime; the teacher sign-in screen renders.
- [x] Verified live D: teacher sessions for one wali-class teacher (X-A) and one non-wali teacher. Both authenticated against live Supabase. Each workspace showed 4 classes and 12 scoped students; the assignment class selector exposed all 4 classes. They published assignments to XI-A and XII-A, and the UI confirmed 3 and 4 student notifications. Both test assignments remain live with no student submissions, so the client-side submit and grade round trip remains pending.
- [x] Live material publishing: an X-A teacher uploaded a test PDF from the authenticated teacher UI; the UI confirmed success, a published material row and its private Storage object were present in Supabase, and the authenticated student learning-material RPC returned it for an X-A student.

## Student mobile app

- [x] Source: student sign-in and shared school data load from Supabase: schedules, exams/assignments, grades, attendance, events, extracurriculars, and class payments.
- [x] Source: students submit individual/group assignment answers to Supabase and see returned grades and teacher feedback.
- [x] Source: students can open authorized assignment attachments and teacher learning materials through short-lived Storage links.
- [x] Source: teacher materials refresh automatically when the student opens the Study area or resumes the app, and once per minute while Study remains foregrounded. The refresh uses the existing student materials RPC and avoids reloading the full workspace.
- [x] Source: class announcements appear in the student calendar. Device-local study notes, e-books, flashcards, reminders, and preferences remain locally persisted as designed.
- [x] Android debug APK build and unit tests pass. `assembleDebug` succeeds and both unit tests pass with the cached Temurin 25 JDK and a temporary no-space Maven repository path; `gradlew.bat` is absent, so tests ran through the Gradle wrapper JAR. The workaround is needed for Robolectric's Windows path handling and did not change app code.
- [x] Register Android package `com.aistudio.taskflow.mrxqpw` in Firebase project `classify-63510` and add the matching `app/google-services.json` client config to the mobile app.
- [ ] Verify push delivery. The `classify-push-notification` Edge Function is active at version 2 with `verify_jwt = false`, and the live database has an enabled `pg_net` trigger named `classify-push-notification` on `classify_notifications`. The Firebase secret's presence cannot be inspected through the available tools, and delivery still needs a live student device/token.
- [x] Verify live student app posting. The connected V2419 phone is signed into an X-A student account. After refresh, Tugas showed the new assignment, Akademik > Ujian showed the live exam, and Info showed the new teacher announcement. The phone received the X-A postings; submission and grading remain unverified.

## Verification and remaining work

- [x] Web production build passes. The current build reports a 826 kB JavaScript chunk warning.
- [x] Admin server files pass `node --check`.
- [x] Local admin API health check reaches the live project and returns `ok: true`, `mode: supabase`.
- [x] Live project and Supabase Auth checks: project status is healthy, Auth health returns HTTP 200, and all 3 platform builds point at the same project host. Active-teacher identity check: 6 active, 6 linked, 6 profile/Auth email matches. Two actual desktop teacher logins succeeded after fixing the teacher materials and attachments RPC variable ambiguity errors.
- [x] Desktop TypeScript check and production build pass from the moved D: copy after the integration changes. The current build reports a 790 kB JavaScript chunk warning and a future Vite config-loader warning for `__dirname`.
- [x] Live Supabase deployment check: 48 migration ledger entries, including the schoolwide teacher posting, announcement ambiguity fix, both group-assignment migrations, and the student assignment RPC fix; managed group-publish RPC and `tugas.work_mode` are present; RLS, table policies, private buckets, and Storage policies verified.
- [x] Static source scan found no `TODO`/`FIXME` integration stubs or empty click handlers in the app feature surfaces.
- [x] The local Firebase service-account JSON is ignored by Git and absent from tracked files/history; no key rotation is indicated by this checkout's Git records.
- [x] Live backend role/workflow check: authenticated teacher RPCs published assignments for all classes for one wali and one non-wali identity; linked students read and submitted each assignment; both teachers read the submissions. Eight temporary assignment workflows were rolled back with no remaining assignment, submission, notification, or audit rows.
- [ ] Verify admin provisioning/deactivation, student submission and teacher grading/feedback across clients, attached-file access, backup/restore, and push delivery. The real teacher account authenticated and published through the same posting RPCs used by the teacher client; the desktop teacher form itself was not clicked in this check. The connected student app confirmed the X-A announcement, assignment, and exam. Submission and grading round trips remain unverified.
- [x] Live material access boundary check: an authenticated X-A student can read the published material through the database authorization helper; an active student in another class is denied. This used simulated JWT claims and did not expose profile-table reads.
- [ ] Verify study materials refresh and opening the uploaded PDF on the updated mobile APK. The connected V2419 phone has a live X-A student session and confirmed assignment, exam, and announcement delivery; automatic material refresh, PDF opening, and push delivery remain unverified. Push delivery still requires the Firebase secret and a database webhook.
- [ ] Verify duplicate submissions and network recovery against the deployed project.
- [ ] Verify that the expanded backup/restore flow can export and restore records against the deployed Supabase project, including its size limits and private Storage references. This requires an authorized admin test account and representative live data.

The live schema and required migrations are verified; prior web and desktop builds, desktop TypeScript check, Android debug build, and Android unit/Robolectric tests pass. Live teacher posting and the connected student phone confirm assignment, exam, and announcement delivery; the managed group assignment was published by the real teacher account and read back with 3 recipients. The student Auth login succeeded, the assignment RPC was fixed, and the same student reached the home screen on the connected phone. The desktop teacher form click path remains unverified. Live new-account provisioning, submissions through both clients, backup/restore, and push delivery remain open. Migration file counts are 51, 53, 51, and 51 across the desktop, admin, mobile, and stale local copies; the live ledger has 48 entries, so legacy migration history still needs reconciliation.

## Recovery note

An earlier C: disk-full event left the mobile push function and desktop `src/types/classify.ts` empty. Both files were restored, the disk now has space, and desktop type-check/build pass. The shared push function now matches in all three projects. The two live UI verification assignments are named `Codex Live Teacher Flow 2026-12-10` (XI-A; 3 notifications) and `Codex Non-Wali Teacher Flow 2026-12-10` (XII-A; 4 notifications); both currently have no student submissions. `LIVE CHECK — Assignment` and `LIVE CHECK — Exam` were posted to X-A; a real teacher-account assignment was posted to XI-A, and a teacher-account announcement was posted to X-A. `LIVE CHECK — Managed Group Assignment — 2026-12-11` was published to X-A through the managed RPC and verified with 3 recipients; it has no submissions. These clearly labeled verification records remain live.
