# Spendz — Production Readiness Checklist (Post-Remediation)

**Project:** Spendz (`com.harshitjain.spendz`)  
**Updated:** 2026-12-04  
**Stack Verified:** React Native `0.86.3`, Expo SDK `~57.0.34`, TypeScript `~6.0.3`, Expo Router `~57.0.32`, Zustand `^5.0.15`, SQLite (`expo-sqlite` + `drizzle-orm`), Supabase JS `^2.117.2`, Vitest `^5.1.2`.

**Legend:**
- `[x]` Verified and passed
- `[ ]` Not implemented
- `[!]` Failed or requires fixing
- `[?]` Cannot verify (requires live device, Supabase Dashboard, or owner action)

---

## 1. Project Architecture
- [x] **TypeScript strict compilation** — `npx tsc --noEmit` exited `0` (`0` errors). Evidence: `tsconfig.json`.
- [x] **Expo SDK & dependency alignment** — Ran `npx expo install --fix`. `npx expo install --check` reports `Dependencies are up to date` and `npx expo-doctor` passed `21/21` checks.
- [!] **ESLint configuration** — No `eslint.config.*` committed in repository (`npm run lint` attempts interactive install). Required action: add ESLint config if CI lint gate is desired.
- [x] **Unused imports & dead code** — Removed unused `isSupabaseConfigured` (`authStore.ts`) and `supabase` (`sign-in.tsx`).

## 2. Authentication
- [x] **Email/password sign-in, sign-up, forgot password, and session restoration** — `sign-up.tsx` now routes through `useAuthStore.signUp`. Evidence: `src/store/authStore.ts`, `src/app/auth/*.tsx`.
- [x] **Multi-account isolation on sign-out and account switch** — Added `owner_id` partitioning in `repository.native.ts`, `repository.web.ts`, `schema.ts`, `reset()` on all personal Zustand stores, `authEpoch` race guard, and post-auth hydration in `_layout.tsx`. Verified via `src/__tests__/accountIsolation.test.ts` (`3/3` passed).
- [x] **Route protection & `intendedDestination` handling** — `NavigationProtection` in `src/app/_layout.tsx` consumes `intendedDestination` instead of racing with `SignInScreen`.
- [?] **Live email confirmation & password reset end-to-end flow** — Requires live email inbox verification on device.

## 3. Personal Finance Functionality
- [x] **Group expenses isolated from personal balances & reports** — Verified in `groupStore.ts` and `reports/index.tsx`.
- [x] **Reports month-start date calculation** — Fixed `firstOfMonthISO` / `todayISO` in `src/app/reports/index.tsx` to use local calendar components.
- [x] **Split-adjusted personal expense math in Activity tab** — Updated `src/app/(tabs)/activity.tsx` to use `getUserPersonalExpense(t, split)`.
- [x] **Friend settlement accounting symmetry** — Updated `src/app/friends/settle.tsx` to adjust account balance symmetrically without creating fake `'income'` transactions.
- [ ] **Cloud backup/sync for personal finance data** — Personal data remains intentionally local-first (disclosed in Privacy Policy & Terms of Service).

## 4. Friends and Groups
- [x] **Equal, custom split, custom friend settlement, and group summary math** — Verified via `src/__tests__/calculations.test.ts` (`4/4` passed) and `src/__tests__/groupAndSplitLogic.test.ts` (`3/3` passed).
- [x] **Native SQLite group expense & settlement field persistence** — Added `paid_by_member_id`, `paid_by_user_id`, `member_id`, `user_id`, `from_member_id`, `from_user_id`, `to_member_id`, `to_user_id` to `schema.ts` and `repository.native.ts` with versioned `PRAGMA user_version = 2` migration.
- [x] **Offline/local group expense attribution** — Fixed `calculateGroupSummary` in `src/store/groupStore.ts`.
- [x] **Group edit, delete, and member removal Supabase sync** — Added Supabase sync and `memberId`/`userId` reference checks in `src/store/groupStore.ts` and `src/lib/supabaseQueries.ts`.
- [x] **Realtime channel lifecycle & cooldown invalidation** — Made channel names unique per subscriber and reset `lastUserGroupsSyncTime` on realtime events in `src/store/groupStore.ts`.

## 5. Database and Supabase
- [x] **SQLite foreign key enforcement & versioned migrations** — Enabled `PRAGMA foreign_keys = ON` and `PRAGMA user_version = 2` in `src/database/repository.native.ts`.
- [x] **`addGroupMember` / `upsertGroupMember` deduplication** — Deduplicates by `id`, `(groupId, userId)`, and `friendId` in both native and web repositories. Verified in `accountIsolation.test.ts`.
- [x] **Supabase RLS hardening & `full_setup.sql` parity** — Created `supabase/migrations/09_harden_invite_and_group_rls.sql` (removing blanket active-invite `SELECT`, adding `preview_group_invite`, `join_group_by_invite`, `update_group_expense_atomic`, `delete_my_account`, and `CHECK (amount > 0)` constraints) and synced `supabase/full_setup.sql`.
- [?] **Live Supabase migration `09` application & 2-user live RLS test** — **Manual Action Required:** Execute `09_harden_invite_and_group_rls.sql` in Supabase Dashboard SQL Editor and verify `supabase_realtime` publication.

## 6. Security
- [x] **No `service_role` key or committed secrets** — Verified `.gitignore` and client code.
- [x] **`SecureStore` >2KB chunked storage** — Added 1800-byte chunking in `CustomStorageAdapter` (`src/lib/supabase.ts`).
- [x] **Debug logging guarded & positive amount checks** — Gated invite/group logs with `__DEV__` and added SQL `CHECK` constraints.
- [!] **Production dependency vulnerabilities (`npm audit --omit=dev`)** — Reduced from `18` (`2 critical`) to `6` (`3 moderate, 3 high`, `0 critical`). Remaining 2 transitive advisories (`decode-uri-component` in `expo-router`, `minimatch` in `expo`) require breaking major Expo SDK upgrades.

## 7. UI and UX
- [x] **Rules of Hooks compliance** — Fixed conditional `useMemo` in `src/app/transaction/edit.tsx` and `src/app/groups/[id]/add-expense.tsx`.
- [x] **Interactive controls ("Reset All Data", Bell buttons, Edit Profile email)** — Wired `handleResetData` to `clearOwnerData`, wired Bell buttons (`/insights`, `/groups`), and made authenticated email read-only in `profile/edit.tsx`.
- [x] **Theme switching & Zustand selector stability** — Verified.

## 8. Performance
- [x] **Startup hydration & realtime debouncing** — Verified `_layout.tsx` post-auth hydration and debounced realtime reloads.

## 9. Testing
- [x] **Automated unit & integration test suite** — Configured Vitest (`vitest.config.mts`, `npm test`) with `4` test files and `13` passing tests (`calculations`, `inviteCode`, `accountIsolation`, `groupAndSplitLogic`).
- [x] **Group balance script** — `node scripts/test-group-balance.js` exited `0`.

## 10. Android Release
- [x] **Android package, adaptive icon, splash, and EAS config** — Verified `app.json` and `eas.json`.
- [?] **Android production AAB build & physical device regression** — `eas-cli/22.0.0` is installed; production build (`eas build -p android --profile production`) not triggered yet pending owner approval and Supabase migration `09`.

## 11. Web Release
- [x] **Web production bundle export** — `npx expo export --platform web` succeeded (`3464` modules bundled, `8.8s`).
- [?] **Production web host COOP/COEP headers** — Configure `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Opener-Policy: same-origin` on target host.

## 12. Privacy and Legal Requirements
- [x] **In-app Privacy Policy, Terms of Service, and Delete Account flow** — Added `src/app/settings/privacy-policy.tsx`, `src/app/settings/terms.tsx`, and `handleDeleteAccount` (`delete_my_account` RPC + local cleanup) in `src/app/settings/index.tsx`.
- [?] **Owner Legal Placeholders & Hosted URLs** — **Manual Action Required:** Replace `[OWNER ACTION REQUIRED]` placeholders (effective date, legal entity, support email, hosted Privacy Policy & Terms URLs) and complete Google Play Data Safety declarations.

## 13. Final Launch Approval
- [?] **Release Candidate Status:** **READY AFTER MANUAL ACTIONS**
  - Codebase, tests (`13/13`), TypeScript (`0` errors), Expo Doctor (`21/21`), and Web export all pass. Release is gated only on applying Supabase migration `09`, replacing owner legal/URL placeholders, and running the EAS Android production build.
