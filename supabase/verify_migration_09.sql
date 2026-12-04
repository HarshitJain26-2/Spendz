-- ==============================================================================
-- Spendz: Manual Verification Script for Migration 09
-- Run in Supabase Dashboard -> SQL Editor AFTER applying 09_harden_invite_and_group_rls.sql
-- Read-only checks; makes zero modifications to production data.
-- ==============================================================================

-- 1. Verify active-invite enumeration policy is GONE on group_invites
SELECT policyname, cmd, qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('groups', 'group_invites', 'group_members', 'group_expenses', 'group_expense_participants', 'group_settlements')
ORDER BY tablename, policyname;

-- 2. Verify required security-hardened RPC functions exist
SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'is_group_member',
    'is_group_admin',
    'is_group_owner',
    'preview_group_invite',
    'join_group_by_invite',
    'update_group_expense_atomic',
    'delete_my_account'
  )
ORDER BY routine_name;

-- 3. Verify positive amount CHECK constraints exist
SELECT conname, conrelid::regclass AS table_name, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conname IN (
  'chk_group_expenses_amount_positive',
  'chk_group_expense_participants_share_non_negative',
  'chk_group_settlements_amount_positive'
);

-- 4. Verify Realtime publication includes all group collaboration tables
SELECT schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND tablename IN (
    'groups',
    'group_members',
    'group_invites',
    'group_expenses',
    'group_expense_participants',
    'group_settlements'
  )
ORDER BY tablename;
