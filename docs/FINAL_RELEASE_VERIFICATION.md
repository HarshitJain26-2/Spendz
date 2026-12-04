# Spendz — Final Release Candidate Verification Report

**Project:** Spendz (`com.harshitjain.spendz`)  
**Verification Date:** 2026-12-04  
**Final Release Decision:** **READY AFTER MANUAL ACTIONS**

---

## 1. EAS Android Preview Build Status

- **Build ID:** `21e56a88-b480-421f-8c99-e91424ba865a`
- **Inspected Command:** `npx eas-cli build:view 21e56a88-b480-421f-8c99-e91424ba865a --json`
- **Exact Status:** **`IN_PROGRESS`** (uploaded `5.9 MB`, fingerprint `3aa5645b389f19c24f64e40873bf1aa4e08673d8` computed, build running on Expo servers; `artifacts: {}` at inspection time)
- **Profile / Target:** `preview` (`INTERNAL` APK), `com.harshitjain.spendz`, Expo SDK `57.0.0`, `appVersion`: `1.0.0`, `appBuildVersion`: `1`
- **Build URL:** `https://expo.dev/accounts/harshitjain262/projects/Spendz/builds/21e56a88-b480-421f-8c99-e91424ba865a`
- **Action:** Monitor the build URL above until status reaches `FINISHED`, then download the APK artifact and execute `docs/ANDROID_PREVIEW_QA.md`.

---

## 2. Supabase Migration `09` Safety Review Findings

Reviewed `supabase/migrations/09_harden_invite_and_group_rls.sql` against `01`–`08`, `supabase/full_setup.sql`, and `supabase/verify_migration_09.sql`:

1. **RLS Enumeration Fixes (Verified Safe):**
   - Drops `"Anyone authenticated can view active invites"` on `group_invites` and active-invite preview `USING` clauses on `groups` and `group_members`.
   - Restricts `SELECT` strictly to `created_by = auth.uid()`, `is_group_member`, or `is_group_owner`.
   - `preview_group_invite(TEXT)` and `join_group_by_invite(TEXT, TEXT, TEXT)` use `SECURITY DEFINER SET search_path = public`, require `auth.uid() IS NOT NULL`, validate active/unexpired `invite_code`, and do not leak member lists prior to joining.
2. **Bugs Caught & Fixed During Review:**
   - **`delete_my_account()` Cascade Data Loss:** `07_group_collaboration_and_realtime.sql` defines `group_expenses.created_by`, `group_settlements.created_by`, and `group_expense_participants.user_id` with `ON DELETE CASCADE` on `auth.users(id)`. Fixed `delete_my_account()` to reassign `created_by` to the surviving group owner and null out `paid_by_user_id`/`from_user_id`/`to_user_id`/`user_id` before `DELETE FROM auth.users`.
   - **`update_group_expense_atomic` Type & Column Mismatch:** Fixed `p_date` from `TIMESTAMPTZ` to `TEXT` (matching `group_expenses.date TEXT NOT NULL` in migration `07`), removed non-existent `paid_by_friend_id` target column, included `group_id` (`v_group_id`) in `group_expense_participants` insert, and wired `SupabaseQueries.updateGroupExpenseInSupabase` to call the RPC.
3. **`full_setup.sql` Consistency:** Verified `supabase/full_setup.sql` matches migrations `01`–`09` with zero remaining active-invite `SELECT` policies.

### Owner Pre-Execution Checklist (Before Running Migration `09`)
- [ ] Confirm migrations `01`–`08` are already applied in the target Supabase project.
- [ ] Take a manual Supabase database snapshot/backup before applying SQL changes.
- [ ] Run `supabase/migrations/09_harden_invite_and_group_rls.sql` in Supabase Dashboard → **SQL Editor**.
- [ ] Run `supabase/verify_migration_09.sql` (read-only) and confirm:
  - No `"Anyone authenticated can view active invites"` policy remains.
  - All 7 functions (`is_group_member`, `is_group_admin`, `is_group_owner`, `preview_group_invite`, `join_group_by_invite`, `update_group_expense_atomic`, `delete_my_account`) are listed.
  - All 3 `CHECK` constraints exist.
  - All 6 group tables are present in `supabase_realtime`.

---

## 3. Automated & Build Verification Results

| Check | Command | Status | Actual Output |
| :--- | :--- | :---: | :--- |
| TypeScript Strict Check | `npx tsc --noEmit` | **PASSED** | Exited `0` (`0` errors) |
| Automated Test Suite | `npm test` (Vitest `5.1.2`) | **PASSED** | `5/5` files, `14/14` tests passed (`calculations`, `inviteCode`, `accountIsolation`, `sqliteMigration` via `node:sqlite`, `groupAndSplitLogic`) |
| Expo SDK 57 Compatibility | `npx expo install --check` & `npx expo-doctor` | **PASSED** | `Dependencies are up to date`; `21/21` checks passed |
| Web Production Export | `npx expo export --platform web --output-dir .tmp-web-export` | **PASSED** | `3464` modules bundled (`6714ms`), `5.5 MB` entry JS, `0` secret matches (`service_role` / `SUPABASE_SERVICE_ROLE`) |
| Dependency Security Audit | `npm audit --omit=dev` | **6 Advisories** | `0` critical, `3` high (`decode-uri-component`), `3` moderate (`minimatch`) — transitive via Expo SDK 57 (`expo-router` / `@expo/fingerprint`), deferred to avoid breaking SDK 57 |
| Android Preview Build | `npx eas-cli build:view 21e56a88-...` | **IN_PROGRESS** | Queued & building on EAS; no APK artifact generated yet |

---

## 4. Manual QA Status (`docs/ANDROID_PREVIEW_QA.md`)

| QA Suite | Status | Notes |
| :--- | :---: | :--- |
| Account Isolation (Android APK) | **NOT TESTED** | Awaiting finished APK from EAS build `21e56a88` |
| Group Collaboration & Personal Isolation (2 Accounts) | **NOT TESTED** | Requires Migration `09` applied on Supabase + APK |
| Settlements (Full & Custom + Restart) | **NOT TESTED** | Requires finished APK + Migration `09` |
| Account Deletion (2-Member Group) | **NOT TESTED** | Requires Migration `09` (`delete_my_account`) on staging Supabase |
| Offline & Restart Hydration | **NOT TESTED** | Requires finished APK on physical Android device |

---

## 5. Remaining Security & Release Blockers

1. **Migration `09` Not Yet Applied Live:** Must be executed in Supabase SQL Editor and verified with `supabase/verify_migration_09.sql`.
2. **Legal Placeholders:** `[OWNER ACTION REQUIRED]` placeholders remain in `src/app/settings/privacy-policy.tsx` and `src/app/settings/terms.tsx`.
3. **Android Device QA:** Must execute `docs/ANDROID_PREVIEW_QA.md` on the preview APK once EAS build `21e56a88` completes.
4. **Play Store Setup:** Hosted Privacy Policy URL and Google Play Data Safety declarations required prior to production AAB submission.
