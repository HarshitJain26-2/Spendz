# Spendz — Production Remediation Log

**Release Candidate Date:** 2026-12-04  
**Baseline Audit:** `docs/PRODUCTION_AUDIT_REPORT.md`  
**Post-Remediation Status:** **READY AFTER MANUAL ACTIONS**

---

## Summary of Issue Counts (Before vs. After)

| Severity | Before Audit | Resolved in Code / Repo | Remaining (Manual / Accepted) |
| :--- | :---: | :---: | :---: |
| **P0** | 4 | 4 | 0 (Migration `09` pending manual Supabase SQL apply) |
| **P1** | 10 | 8 | 2 (Personal cloud sync optional/local-first; Owner Play Store URLs/Data Safety + EAS AAB build) |
| **P2** | 10 | 7 | 3 (2 transitive npm advisories requiring breaking SDK upgrade; dynamic currency symbol; orphan delete guard) |
| **P3** | 4 | 4 | 0 |

---

## Detailed Remediation Record

### P0-1: Cross-Account Personal Data Leakage
- **Original finding ID:** `P0-1`
- **Root cause:** Personal SQLite tables (`accounts`, `categories`, `transactions`, `friends`, `split_expenses`, `split_participants`), Web `localStorage` keys, and `hasOnboarded` had no user ownership scoping, and `signOut` did not reset personal Zustand stores or isolate per-account data.
- **Files changed:** `src/database/types.ts`, `src/database/schema.ts`, `src/database/repository.native.ts`, `src/database/repository.web.ts`, `src/store/accountStore.ts`, `src/store/transactionStore.ts`, `src/store/categoryStore.ts`, `src/store/friendStore.ts`, `src/store/splitStore.ts`, `src/store/appStore.ts`, `src/store/authStore.ts`, `src/app/_layout.tsx`
- **Migration required:** SQLite v2 migration adding `owner_id TEXT NOT NULL DEFAULT 'local'` + indexes; `claimLegacyLocalDataForUser(userId)` migrates existing `'local'` data once to the first authenticated user.
- **Fix implemented:** Added `owner_id` partitioning on SQLite and Web `localStorage`, scoped settings (`owner:<id>:<key>`), `authEpoch` race-condition guard in `authStore`, and store resets on `signOut()` without deleting persisted Account A rows.
- **Test performed:** `src/__tests__/accountIsolation.test.ts` (`npm test`)
- **Actual test result:** Passed (`3/3` tests passed — Account A -> Sign Out -> Account B -> Sign In as Account A -> Delete Account B + legacy migration).
- **Remaining risk:** None for local isolation; personal data remains local-only until optional cloud sync is enabled.

### P0-2: Native SQLite Group Data Loss
- **Original finding ID:** `P0-2`
- **Root cause:** `group_expenses`, `group_expense_participants`, and `group_settlements` in SQLite lacked `paid_by_member_id`, `paid_by_user_id`, `member_id`, `user_id`, `from_member_id`, `from_user_id`, `to_member_id`, and `to_user_id` columns, and `repository.native.ts` dropped them on read/write.
- **Files changed:** `src/database/schema.ts`, `src/database/repository.native.ts`
- **Migration required:** Non-destructive SQLite v2 `ALTER TABLE` statements (`PRAGMA user_version = 2`).
- **Fix implemented:** Added all missing columns to `schema.ts` and `repository.native.ts`, enabled `PRAGMA foreign_keys = ON`, and mapped all fields in native CRUD/upsert methods.
- **Test performed:** `src/__tests__/groupAndSplitLogic.test.ts` (`npm test`) + `npx tsc --noEmit`
- **Actual test result:** Passed (`3/3` tests passed; `tsc` exited `0`).
- **Remaining risk:** Live Android SQLite upgrade from v0/v1 DB should be smoke-tested on a physical device build.

### P0-3: Supabase RLS Invite & Member Enumeration
- **Original finding ID:** `P0-3`
- **Root cause:** Migration `08` and `full_setup.sql` allowed any authenticated user to `SELECT` active `group_invites`, preview those `groups`, and list `group_members` without knowing the invite code.
- **Files changed:** `supabase/migrations/09_harden_invite_and_group_rls.sql`, `supabase/full_setup.sql`, `src/lib/supabaseQueries.ts`, `src/store/groupStore.ts`
- **Migration required:** Apply `supabase/migrations/09_harden_invite_and_group_rls.sql` in Supabase SQL Editor.
- **Fix implemented:** Removed active-invite `SELECT` policies on `groups`, `group_invites`, and `group_members`; added `SECURITY DEFINER` RPCs `preview_group_invite(invite_code)` and `join_group_by_invite(...)`; updated `supabaseQueries.ts` and `groupStore.ts` to call these RPCs.
- **Test performed:** `src/__tests__/groupAndSplitLogic.test.ts` (`npm test`)
- **Actual test result:** Passed (verified migration `09` and `full_setup.sql` policy/RPC integrity).
- **Remaining risk:** Requires manual execution of migration `09` on the live Supabase database and two-user live RLS verification.

### P0-Risk-1: `expo-secure-store` 2048-Byte Session Payload Limit
- **Original finding ID:** `P0-Risk-1`
- **Root cause:** Single-key `SecureStore.setItemAsync` can fail on Android/iOS when session JSON exceeds ~2048 bytes.
- **Files changed:** `src/lib/supabase.ts`
- **Migration required:** None (backwards-compatible with unchunked keys).
- **Fix implemented:** Implemented transparent 1800-byte chunking (`__spendz_chunked__:<count>`) in `CustomStorageAdapter`.
- **Test performed:** `npx tsc --noEmit`
- **Actual test result:** Passed (`0` errors).
- **Remaining risk:** Requires physical Android device session restore verification.

### P1-1: Rules of Hooks Violations
- **Original finding ID:** `P1-1`
- **Root cause:** `useMemo` was called after early `if (!transaction) return` / `if (!group) return`.
- **Files changed:** `src/app/transaction/edit.tsx`, `src/app/groups/[id]/add-expense.tsx`
- **Migration required:** None.
- **Fix implemented:** Moved `filteredCategories`, `equalShares`, and `customSum` above early returns.
- **Test performed:** `npx tsc --noEmit`, `npx expo export --platform web`
- **Actual test result:** Passed.
- **Remaining risk:** None.

### P1-2: Legal Pages & In-App Account Deletion
- **Original finding ID:** `P1-2`
- **Root cause:** No Privacy Policy, Terms of Service, or Account Deletion flow existed.
- **Files changed:** `src/app/settings/privacy-policy.tsx`, `src/app/settings/terms.tsx`, `src/app/settings/_layout.tsx`, `src/app/settings/index.tsx`, `src/lib/supabaseQueries.ts`, `supabase/migrations/09_harden_invite_and_group_rls.sql`
- **Migration required:** Migration `09` (`delete_my_account()` RPC).
- **Fix implemented:** Added Privacy Policy & Terms screens (with `[OWNER ACTION REQUIRED]` placeholders), wired Delete Account in Settings to `delete_my_account()` RPC (preserving/anonymizing shared group history and transferring ownership) + `clearOwnerData()`.
- **Test performed:** `npx tsc --noEmit`, `npx expo export --platform web`, `npm test`
- **Actual test result:** Passed.
- **Remaining risk:** Owner must supply real hosted Privacy/Terms URLs and support email before Play Store submission.

### P1-3: Broken "Reset All Data" in Settings
- **Original finding ID:** `P1-3`
- **Root cause:** `handleResetData` only set `hasOnboarded = false` without clearing data.
- **Files changed:** `src/app/settings/index.tsx`
- **Migration required:** None.
- **Fix implemented:** Calls `repository.clearOwnerData(ownerId)`, re-seeds default categories, resets personal Zustand stores, sets `hasOnboarded(false)`, and navigates to `/onboarding/setup`.
- **Test performed:** `clearOwnerData` verified in `src/__tests__/accountIsolation.test.ts`; `npx tsc --noEmit`.
- **Actual test result:** Passed.
- **Remaining risk:** None.

### P1-4 & P1-5: Group Sync, Member Deduplication & Reference Checks
- **Original finding ID:** `P1-4`, `P1-5`
- **Root cause:** `updateGroup`/`deleteGroup`/`removeGroupMember` lacked Supabase sync; `removeGroupMember` missed `memberId`/`userId` checks; native `addGroupMember`/`upsertGroupMember` didn't deduplicate by `(group_id, user_id)`.
- **Files changed:** `src/store/groupStore.ts`, `src/lib/supabaseQueries.ts`, `src/database/repository.native.ts`, `src/database/repository.web.ts`
- **Migration required:** None.
- **Fix implemented:** Added `updateGroupInSupabase`, `deleteGroupInSupabase`, `removeGroupMemberFromSupabase`, full ID checks in `removeGroupMember`, and `(groupId, userId)` deduplication in both repositories.
- **Test performed:** `accountIsolation.test.ts` (upsert deduplication), `npx tsc --noEmit`.
- **Actual test result:** Passed.
- **Remaining risk:** None.

### P1-6 & P1-4 (Security): Expo SDK 57 Alignment & Dependency Vulnerabilities
- **Original finding ID:** `P1-6`, `P1-4 (audit)`
- **Root cause:** 9 SDK 57 packages had patch mismatches; 18 npm audit vulnerabilities existed.
- **Files changed:** `package.json`, `package-lock.json`
- **Migration required:** None.
- **Fix implemented:** Ran `npx expo install --fix` and `npm audit fix` (without `--force`).
- **Test performed:** `npx expo install --check`, `npx expo-doctor`, `npm audit --omit=dev`
- **Actual test result:** `expo install --check`: Dependencies up to date; `expo-doctor`: `21/21` checks passed; `npm audit --omit=dev`: reduced from 18 (2 critical) to 6 (0 critical: 3 moderate, 3 high in `decode-uri-component`/`minimatch` via Expo SDK 57).
- **Remaining risk:** Remaining 6 transitive advisories require Expo SDK 58+ upgrade (`--force`), intentionally deferred to preserve SDK 57 stability.

### P1-8: Automated Test Suite
- **Original finding ID:** `P1-8`
- **Root cause:** No test runner or automated tests existed.
- **Files changed:** `package.json`, `vitest.config.mts`, `src/__tests__/*.test.ts`
- **Migration required:** None.
- **Fix implemented:** Installed `vitest`, configured `npm test`, added 4 test suites (13 tests).
- **Test performed:** `npm test`
- **Actual test result:** `4/4` test files passed (`13/13` tests passed).
- **Remaining risk:** ESLint config file not yet committed (`expo lint` interactive setup).

### P2 & P3 Fixes Applied
- **`P2-1` (`src/app/reports/index.tsx`):** Fixed `todayISO` and `firstOfMonthISO` to use local calendar components instead of `.toISOString()`.
- **`P2-2` (`src/app/(tabs)/activity.tsx`):** Switched `totalExpense` and `dayExpense` to `getUserPersonalExpense(t, split)`.
- **`P2-3` (`src/app/friends/settle.tsx`):** Made receiving a friend settlement update `updateBalance` symmetrically without inflating earned monthly income.
- **`P2-4` (`src/store/groupStore.ts`):** Used unique channel IDs (`group-live-${groupId}-${generateId()}`) and invalidated `lastUserGroupsSyncTime` on realtime events.
- **`P2-5` (`src/store/groupStore.ts`):** Fixed offline group expense attribution when `paidByUserId`/`paidByMemberId`/`paidByFriendId` are null.
- **`P2-6` (`src/lib/supabaseQueries.ts`, `09_harden_invite_and_group_rls.sql`):** Added `23505` invite collision retry, `update_group_expense_atomic` RPC, and removed sticky table-unavailable lockouts.
- **`P2-7` (`src/app/_layout.tsx`, `src/app/auth/sign-up.tsx`, `src/store/authStore.ts`):** Fixed `NavigationProtection` vs `intendedDestination` race and routed `sign-up.tsx` through `useAuthStore.signUp`.
- **`P2-8` (`src/store/groupStore.ts`, `src/lib/supabaseQueries.ts`, `09_harden_invite_and_group_rls.sql`):** Guarded debug logs with `__DEV__` and added SQL `CHECK (amount > 0)`.
- **`P3-1` (`src/app/(tabs)/activity.tsx`, `src/app/(tabs)/friends.tsx`):** Wired Bell buttons to `/insights` and `/groups`.
- **`P3-2` (`src/app/profile/edit.tsx`):** Made Email read-only when authenticated.
- **`P3-4` (`src/app/auth/sign-in.tsx`, `src/store/authStore.ts`):** Removed unused imports.
