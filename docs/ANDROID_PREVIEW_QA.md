# Spendz — Android Preview Manual QA Checklist

**Target Build:** EAS `preview` APK (`com.harshitjain.spendz`, SDK `57.0.0`, v`1.0.0`)  
**Prerequisite:** Apply `supabase/migrations/09_harden_invite_and_group_rls.sql` in Supabase SQL Editor before running Group Collaboration, Settlements, and Account Deletion tests.

---

## 1. Account Isolation

| Step | Action | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| 1.1 | Install preview APK and sign in as **Account A** | Lands on Onboarding Setup (if new) or Home; no data from other accounts appears | `[ ]` |
| 1.2 | Create a personal account (`Bank A`, ₹10,000) and record an expense (`₹500`) and income (`₹2,000`) | Personal balance shows `₹11,500`; Activity & Insights reflect ₹500 expense and ₹2,000 income | `[ ]` |
| 1.3 | Open Profile/Settings and tap **Log Out** | Redirects to `/auth/sign-in`; in-memory stores cleared | `[ ]` |
| 1.4 | Sign in as **Account B** on the same device | Account B sees **zero** of Account A's accounts, transactions, friends, splits, or categories; Onboarding Setup appears if Account B is new | `[ ]` |
| 1.5 | Force-close and reopen the app while signed in as Account B | Session restores as Account B; Account A's data remains completely invisible | `[ ]` |
| 1.6 | Log out of Account B and sign back in as **Account A** | Account A's `Bank A` (`₹11,500`), ₹500 expense, and ₹2,000 income are all intact | `[ ]` |

---

## 2. Group Collaboration & Personal Isolation

| Step | Action | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| 2.1 | **Account A** creates a group (`Trip QA`) and opens Invite / QR | Invite code (e.g. `TQ-XXXXXX`) is generated and synced to Supabase without RLS or `23505` errors | `[ ]` |
| 2.2 | **Account B** (on a second device/session) enters the invite code or scans the QR code | Preview shows group name & member count (`preview_group_invite` RPC); Account B cannot list unrelated groups | `[ ]` |
| 2.3 | **Account B** taps **Join Group** | `join_group_by_invite` succeeds; both Account A and Account B see the same group and both members | `[ ]` |
| 2.4 | **Account A** adds a group expense (`Hotel`, `₹1,000`, equal split) | Account A sees ₹500 owed to them; **Account B** receives realtime update showing `-₹500` | `[ ]` |
| 2.5 | **Account B** edits the expense to `₹1,200` | `update_group_expense_atomic` succeeds; both Account A and Account B see updated `₹1,200` (`±₹600`) | `[ ]` |
| 2.6 | Check Home, Activity, Reports, and Personal Accounts on both devices | Personal account balances, personal transactions, Activity totals, and Insights are **completely unaffected** by the group expense | `[ ]` |

---

## 3. Group & Friend Settlements

| Step | Action | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| 3.1 | In `Trip QA`, record a settlement (`Account B` pays `Account A` `₹600`) | Group net balance becomes `₹0` (All Settled) on both Account A and Account B via realtime | `[ ]` |
| 3.2 | Force-close and reopen the app on both devices | Group balances remain `₹0`; **no duplicate settlement** appears after restart | `[ ]` |
| 3.3 | On Friends tab, tap **Settle Up** on a friend balance → test **Settle** and **Custom Settle** | **Settle** settles full balance; **Custom Settle** settles partial amount and updates remaining balance accurately | `[ ]` |

---

## 4. Account Deletion (Staging / Test Accounts Only)

> **WARNING:** Do **not** run this test on production user accounts. Use disposable test accounts only.

| Step | Action | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| 4.1 | Ensure **Test Account B** is a member (or owner) of a shared group with **Test Account A** that has recorded expenses | Shared group has expenses from both users | `[ ]` |
| 4.2 | On **Test Account B**, go to `Settings → Delete Account` and confirm | `delete_my_account()` succeeds; Account B is signed out and redirected to `/auth/sign-in` | `[ ]` |
| 4.3 | Sign in as **Test Account A** and open the shared group | Shared group, all group expenses, and settlements **survive**; Account B appears as `"Deleted User"`; if Account B was owner, ownership transferred to Account A | `[ ]` |
| 4.4 | Verify Account A's personal accounts, transactions, and friends | Unrelated Account A personal data is completely untouched | `[ ]` |

---

## 5. Offline & Restart Behavior

| Step | Action | Expected Result | Status |
| :--- | :--- | :--- | :---: |
| 5.1 | Turn on Airplane Mode (network disabled) on Account A | App launches cleanly from persisted session; personal accounts/transactions and cached group expenses/settlements render with correct payer/participant balances | `[ ]` |
| 5.2 | Force-close and reopen app while offline | Balances remain identical (no missing `paidByUserId`/`fromUserId`/`toUserId` fields) | `[ ]` |
| 5.3 | Restore network connectivity and open the group | Group syncs cleanly from Supabase with no duplicate records or stale summaries | `[ ]` |
