# Shared Classify Supabase schema

The web admin, teacher desktop, and student mobile apps use one Supabase project. The timestamped SQL files in this folder are synchronized copies of the complete migration history and must remain identical in all three application repositories.

Apply each migration once to the shared project in filename order with the project's configured migration tooling. Before releasing a client that calls a new RPC or reads a new column, apply the migration that defines it.

Recent cross-app migrations add:

- `20261210070000_classify_assignment_submissions.sql`: individual/group assignment modes, mobile answer submissions, teacher grading, and student feedback.
- `20261210073000_classify_teacher_announcements_profile_feedback.sql`: class announcements, teacher profile updates, user feedback, and notification rows.
- `20261210080000_classify_shared_learning_materials.sql`: private learning-material uploads with teacher/student access rules.
- `20261210081000_classify_assignment_attachments.sql`: private task attachments, role-scoped student/teacher access, and the teacher's submitted/not-submitted roster.
- `20261211090000_fix_cross_device_material_upload_mime.sql`: accepts mobile file providers that report a generic MIME type while enforcing the supported file extensions.

The timestamped SQL files are source history. They are not evidence that the live Supabase project has been migrated; verify the live RPCs and policies before release. The Classify production project currently has all five latest feature migrations deployed and recorded, and its PostgREST API exposes the resulting tables and columns. Its live migration ledger still has 13 source-version gaps from older, divergent history. Review those versions against the live schema before using a blanket migration push; the old chain includes legacy cleanup and data deletion operations.

The Android package `com.aistudio.taskflow.mrxqpw` is registered in Firebase project `classify-63510`, and its matching `app/google-services.json` is present in the mobile checkout. Remaining push setup: set the `FIREBASE_SERVICE_ACCOUNT_JSON` Edge Function secret, deploy `classify-push-notification`, then configure an INSERT database webhook on `public.classify_notifications` to call the function. The function uses `withSupabase({ auth: "secret" })`, so its webhook request must send the project's default Supabase secret API key in the `apikey` header; it does not read a separate `WEBHOOK_SECRET`. Keep the service-account JSON private. Push delivery has not been verified until the function, secret, webhook, and a signed-in device have been tested end to end.
