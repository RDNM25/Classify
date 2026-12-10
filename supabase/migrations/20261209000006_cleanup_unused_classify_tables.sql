-- Remove obsolete mirrors after all active apps switched to the school tables.
-- Keep the teacher profile, teacher workspace, and notifications tables.

drop trigger if exists zz_auth_user_assign_classify_sarah_homeroom on auth.users;
drop function if exists public.assign_classify_sarah_homeroom();

drop table if exists public.classify_students;
drop table if exists public.classify_classes;
drop table if exists public.classify_user_data;
