# SAMS Supabase Backend (Development)

- **Project name:** `skeelers-sams-dev`
- **Project ref:** `dqrdrpibwghatgxpawmc`
- **Region:** `ap-south-1` (Mumbai)
- **API URL:** `https://dqrdrpibwghatgxpawmc.supabase.co`
- **Publishable key (client-safe):** `sb_publishable_kGnWfwMIsV0Svl8Ck9Kb7Q_Z5Lf0r5w`

> Never commit or ship the Supabase `service_role` or `sb_secret_...` key in git, browser JS, or the Android APK.

## Directory Structure

- `migrations/20261216000001_sams_core_schema.sql` — Tables (`staff_profiles`, `admin_users`, `coaches`, `devices`, `locations`, `classes`, `class_slots`, `students`, `class_students`, `attendance_sessions`, `attendance_records`, `processed_operations`, `audit_logs`, `sync_events`), indexes, sequences (`SKL-0001`, `CCH-001`, `ADM-001`), and `students_with_age` view.
- `migrations/20261216000002_sams_rls_and_rpcs.sql` — Least-privilege grants, RLS policies, public student portal RPCs (`register_student`, `student_portal_lookup`), and authenticated staff/offline-sync RPCs (`register_device`, `upsert_class_student`, `sync_attendance_batch`, `admin_correct_attendance`).
- `migrations/20261216000003_phone_normalization_fix.sql` — `private.normalize_phone_key` helper so `+91` / `0` prefixes normalize identically during sibling-safe deduplication and lookup.
- `seed.sql` — Seeds `Decathlon Thellakom` (`DEC-THL`) and `St John's Auditorium, Thiruvanchoor` (`STJ-THV`).
- `tests/verify_sams_schema.sql` — End-to-end rolled-back verification of anon restrictions, sibling registration, duplicate blocking, `Name + DOB` lookup, coach permissions, idempotent offline sync, version conflict detection, same-day enforcement, admin correction audit trail, and device revocation.

## Bootstrapping the First Admin Account

1. In the Supabase Dashboard under **Authentication → Users**, create the first administrator email/password user and copy their User `id` (UUID).
2. Run this in the SQL Editor (replacing the UUID, full name, and email):

```sql
with new_profile as (
  insert into public.staff_profiles (auth_user_id, role, full_name, email)
  values ('<AUTH_USER_UUID>', 'admin', 'Admin Name', 'admin@skeelers.in')
  returning id
)
insert into public.admin_users (profile_id)
select id from new_profile;
```
