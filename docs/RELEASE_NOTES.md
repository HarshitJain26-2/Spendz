# Spendz — Release Notes (v1.0.0 Release Candidate)

## Highlights
- **Account-Scoped Local Storage:** Personal accounts, transactions, categories, friends, and 1-on-1 splits are now strictly isolated per authenticated user ID on both Android (SQLite) and Web (`localStorage`), with safe one-time migration of legacy local data.
- **Custom & Partial Friend Settlements:** Added two-option **Settle Up** flow (**Settle** full balance or **Custom Settle** for partial amounts) with automatic split balancing.
- **Native Group Sync & Offline Accuracy:** Fixed native SQLite group expense/settlement schemas (`paid_by_user_id`, `paid_by_member_id`, `member_id`, `user_id`, `from_user_id`, `to_user_id`) so offline and restarted balances remain accurate.
- **Hardened Group Invites & RLS:** Secured `groups`, `group_members`, and `group_invites` against cross-user enumeration via `preview_group_invite` and `join_group_by_invite` Postgres RPCs.
- **Privacy, Legal & Account Deletion:** Added in-app Privacy Policy, Terms of Service, working Reset All Data, and Delete Account (preserving shared group balance integrity).
- **Stability & Math Fixes:** Fixed Rules-of-Hooks violations on edit/add-expense screens, UTC+ timezone month-start bug in Reports, split-adjusted expense totals in Activity, and aligned all Expo SDK 57 package versions.
