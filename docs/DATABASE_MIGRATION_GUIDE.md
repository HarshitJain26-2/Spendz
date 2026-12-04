# Spendz — Database Migration Guide

## 1. Local SQLite Migrations (Automatic, Non-Destructive)
Handled automatically in `src/database/repository.native.ts` via `PRAGMA user_version`:

- **Version 0 → Version 1:**
  - Adds `paid_by_type`, `paid_by_friend_id` to `split_expenses`.
  - Adds `user_id`, `name`, `avatar_url`, `role` to `group_members` and creates unique index `idx_group_members_group_user`.
- **Version 1 → Version 2:**
  - Enables `PRAGMA foreign_keys = ON`.
  - Adds `owner_id TEXT NOT NULL DEFAULT 'local'` + indexes to `accounts`, `categories`, `transactions`, `friends`, `split_expenses`, `split_participants`.
  - Adds `paid_by_member_id`, `paid_by_user_id` to `group_expenses`; `member_id`, `user_id` to `group_expense_participants`; `from_member_id`, `from_user_id`, `to_member_id`, `to_user_id` to `group_settlements`.
  - **Rollback / Safety:** Uses `ALTER TABLE ... ADD COLUMN` with non-destructive defaults (`'local'` / `NULL`). No tables are dropped or recreated, and existing records are preserved.

---

## 2. Supabase PostgreSQL Migrations
Located in `supabase/migrations/`:

1. `01_initial_schema.sql` — Core tables (`profiles`, `user_settings`, `accounts`, `categories`, `transactions`, `friends`, `split_expenses`, `split_participants`).
2. `02_row_level_security.sql` — RLS policies for personal tables.
3. `03_triggers_and_functions.sql` — Auth signup triggers and helper functions.
4. `04_seed_categories.sql` — Default category seeds.
5. `05_groups_and_invites.sql` — `groups`, `group_members`, `group_invites`.
6. `06_groups_rls_ownership_fix.sql` — Initial group ownership RLS fix.
7. `07_group_collaboration_and_realtime.sql` — `group_expenses`, `group_expense_participants`, `group_settlements`, and Realtime publication.
8. `08_groups_invite_rls_and_ownership.sql` — `is_group_owner` helper and group/invite policies.
9. `09_harden_invite_and_group_rls.sql` (**NEW — MUST APPLY BEFORE RELEASE**):
   - Removes active-invite enumeration policies on `groups`, `group_invites`, `group_members`.
   - Adds `preview_group_invite`, `join_group_by_invite`, `update_group_expense_atomic`, and `delete_my_account` RPCs.
   - Adds `CHECK (amount > 0)` / `CHECK (share_amount >= 0)` constraints on group tables.

### Rollback Plan for Migration `09`
If needed, you can drop the new functions (`DROP FUNCTION IF EXISTS public.preview_group_invite, public.join_group_by_invite, public.update_group_expense_atomic, public.delete_my_account;`) and re-run `08_groups_invite_rls_and_ownership.sql`, though doing so re-exposes invite enumeration and is not recommended for production.
