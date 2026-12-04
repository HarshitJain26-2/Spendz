-- ==============================================================================
-- Spendz Migration 09: Harden Invite & Group RLS, Atomic RPCs, and Account Deletion
-- Fixes P0-3: Prevents authenticated users from enumerating all active invites,
-- unrelated groups, or unrelated group_members without knowing the invite code.
-- Also adds CHECK constraints on group amounts, atomic expense update RPC,
-- and safe user account deletion RPC.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Tighten SELECT Policies (Remove Active-Invite Enumeration Backdoors)
-- ------------------------------------------------------------------------------

-- 1a. public.groups: Only owner or verified members can SELECT
DROP POLICY IF EXISTS "Users can view groups they belong to, created, or preview via active invite" ON public.groups;
DROP POLICY IF EXISTS "Users can view groups they belong to or preview via active invite" ON public.groups;
DROP POLICY IF EXISTS "Users can view their own groups" ON public.groups;
CREATE POLICY "Users can view their own groups"
ON public.groups FOR SELECT
TO authenticated
USING (
    created_by = auth.uid()
    OR
    public.is_group_member(groups.id, auth.uid())
);

-- 1b. public.group_invites: Remove blanket active-invite SELECT; only group members/owners can SELECT
DROP POLICY IF EXISTS "Anyone authenticated can view active invites" ON public.group_invites;
DROP POLICY IF EXISTS "Group members can view all invites" ON public.group_invites;
CREATE POLICY "Group members can view all invites"
ON public.group_invites FOR SELECT
TO authenticated
USING (
    public.is_group_member(group_invites.group_id, auth.uid())
    OR
    public.is_group_owner(group_invites.group_id, auth.uid())
);

-- 1c. public.group_members: Only the member itself, fellow group members, or group owner can SELECT
DROP POLICY IF EXISTS "Users can view group members of their groups or active invite preview" ON public.group_members;
DROP POLICY IF EXISTS "Users can view group members of their groups" ON public.group_members;
CREATE POLICY "Users can view group members of their groups"
ON public.group_members FOR SELECT
TO authenticated
USING (
    user_id = auth.uid()
    OR
    public.is_group_member(group_id, auth.uid())
    OR
    public.is_group_owner(group_id, auth.uid())
);

-- ------------------------------------------------------------------------------
-- 2. Secure Invite Preview & Join RPCs (Code-Validated, No Enumeration)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.preview_group_invite(invite_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_code TEXT := UPPER(TRIM(COALESCE(invite_code, '')));
    v_invite RECORD;
    v_group RECORD;
    v_member_count INTEGER := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF v_code = '' THEN
        RETURN NULL;
    END IF;

    SELECT id, group_id, code, created_by, created_at, expires_at, is_active
    INTO v_invite
    FROM public.group_invites
    WHERE code = v_code
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT id, name, icon, created_by, created_at, updated_at
    INTO v_group
    FROM public.groups
    WHERE id = v_invite.group_id
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COUNT(*) INTO v_member_count
    FROM public.group_members
    WHERE group_id = v_group.id;

    RETURN jsonb_build_object(
        'invite', jsonb_build_object(
            'id', v_invite.id,
            'group_id', v_invite.group_id,
            'code', v_invite.code,
            'created_by', v_invite.created_by,
            'created_at', v_invite.created_at,
            'expires_at', v_invite.expires_at,
            'is_active', v_invite.is_active
        ),
        'group', jsonb_build_object(
            'id', v_group.id,
            'name', v_group.name,
            'icon', v_group.icon,
            'created_by', v_group.created_by,
            'created_at', v_group.created_at,
            'updated_at', v_group.updated_at
        ),
        'member_count', v_member_count
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.preview_group_invite(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.join_group_by_invite(
    invite_code TEXT,
    member_name TEXT DEFAULT NULL,
    member_avatar TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_code TEXT := UPPER(TRIM(COALESCE(invite_code, '')));
    v_invite RECORD;
    v_existing RECORD;
    v_member_id TEXT;
    v_resolved_name TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    SELECT id, group_id
    INTO v_invite
    FROM public.group_invites
    WHERE code = v_code
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Invalid or expired invite code');
    END IF;

    SELECT id, group_id, user_id, name, avatar_url, role, created_at
    INTO v_existing
    FROM public.group_members
    WHERE group_id = v_invite.group_id
      AND user_id = v_uid
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_member', true,
            'group_id', v_invite.group_id,
            'member', jsonb_build_object(
                'id', v_existing.id,
                'group_id', v_existing.group_id,
                'user_id', v_existing.user_id,
                'name', v_existing.name,
                'avatar_url', v_existing.avatar_url,
                'role', v_existing.role,
                'created_at', v_existing.created_at
            )
        );
    END IF;

    v_member_id := 'gm_' || REPLACE(gen_random_uuid()::TEXT, '-', '');
    v_resolved_name := COALESCE(NULLIF(TRIM(member_name), ''), 'Member');

    INSERT INTO public.group_members (id, group_id, user_id, name, avatar_url, role, created_at)
    VALUES (v_member_id, v_invite.group_id, v_uid, v_resolved_name, member_avatar, 'member', now());

    RETURN jsonb_build_object(
        'success', true,
        'already_member', false,
        'group_id', v_invite.group_id,
        'member', jsonb_build_object(
            'id', v_member_id,
            'group_id', v_invite.group_id,
            'user_id', v_uid,
            'name', v_resolved_name,
            'avatar_url', member_avatar,
            'role', 'member',
            'created_at', now()
        )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_group_by_invite(TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. Positive Amount CHECK Constraints on Group Tables
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    ALTER TABLE public.group_expenses
        ADD CONSTRAINT chk_group_expenses_amount_positive CHECK (amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE public.group_expense_participants
        ADD CONSTRAINT chk_group_expense_participants_share_non_negative CHECK (share_amount >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    ALTER TABLE public.group_settlements
        ADD CONSTRAINT chk_group_settlements_amount_positive CHECK (amount > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ------------------------------------------------------------------------------
-- 4. Atomic Group Expense + Participants Update RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_group_expense_atomic(
    p_expense_id TEXT,
    p_description TEXT,
    p_amount NUMERIC,
    p_paid_by_friend_id TEXT,
    p_paid_by_member_id TEXT,
    p_paid_by_user_id UUID,
    p_date TEXT,
    p_split_method TEXT,
    p_participants JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_group_id TEXT;
BEGIN
    SELECT group_id INTO v_group_id
    FROM public.group_expenses
    WHERE id = p_expense_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Group expense not found';
    END IF;

    UPDATE public.group_expenses
    SET description = COALESCE(p_description, description),
        amount = COALESCE(p_amount, amount),
        paid_by_member_id = COALESCE(p_paid_by_member_id, p_paid_by_friend_id, paid_by_member_id),
        paid_by_user_id = p_paid_by_user_id,
        date = COALESCE(p_date, date),
        split_method = COALESCE(p_split_method, split_method),
        updated_at = now()
    WHERE id = p_expense_id;

    IF p_participants IS NOT NULL THEN
        DELETE FROM public.group_expense_participants
        WHERE group_expense_id = p_expense_id;

        INSERT INTO public.group_expense_participants (id, group_expense_id, group_id, member_id, user_id, share_amount)
        SELECT
            (elem->>'id')::TEXT,
            p_expense_id,
            v_group_id,
            NULLIF(elem->>'member_id', '')::TEXT,
            NULLIF(elem->>'user_id', '')::UUID,
            (elem->>'share_amount')::NUMERIC
        FROM jsonb_array_elements(p_participants) AS elem;
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_group_expense_atomic(TEXT, TEXT, NUMERIC, TEXT, TEXT, UUID, TEXT, TEXT, JSONB) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. Safe Account Deletion RPC (Preserves Other Members' Shared Group Records)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_group RECORD;
    v_successor_uid UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    -- 1. Reassign ownership of groups that have other active members so their data is preserved
    FOR v_group IN
        SELECT id FROM public.groups WHERE created_by = v_uid
    LOOP
        SELECT user_id INTO v_successor_uid
        FROM public.group_members
        WHERE group_id = v_group.id
          AND user_id IS NOT NULL
          AND user_id <> v_uid
        ORDER BY created_at ASC
        LIMIT 1;

        IF v_successor_uid IS NOT NULL THEN
            UPDATE public.groups
            SET created_by = v_successor_uid,
                updated_at = now()
            WHERE id = v_group.id;

            UPDATE public.group_members
            SET role = 'owner'
            WHERE group_id = v_group.id
              AND user_id = v_successor_uid;
        ELSE
            -- Solo group with no other registered members: safe to delete
            DELETE FROM public.groups WHERE id = v_group.id;
        END IF;
    END LOOP;

    -- 2. Preserve shared group history & reassign created_by to surviving group owner before auth.users delete
    UPDATE public.group_expenses ge
    SET created_by = g.created_by,
        paid_by_user_id = CASE WHEN ge.paid_by_user_id = v_uid THEN NULL ELSE ge.paid_by_user_id END
    FROM public.groups g
    WHERE ge.group_id = g.id
      AND (ge.created_by = v_uid OR ge.paid_by_user_id = v_uid)
      AND g.created_by <> v_uid;

    UPDATE public.group_settlements gs
    SET created_by = g.created_by,
        from_user_id = CASE WHEN gs.from_user_id = v_uid THEN NULL ELSE gs.from_user_id END,
        to_user_id = CASE WHEN gs.to_user_id = v_uid THEN NULL ELSE gs.to_user_id END
    FROM public.groups g
    WHERE gs.group_id = g.id
      AND (gs.created_by = v_uid OR gs.from_user_id = v_uid OR gs.to_user_id = v_uid)
      AND g.created_by <> v_uid;

    UPDATE public.group_invites gi
    SET created_by = g.created_by
    FROM public.groups g
    WHERE gi.group_id = g.id
      AND gi.created_by = v_uid
      AND g.created_by <> v_uid;

    UPDATE public.group_expense_participants
    SET user_id = NULL
    WHERE user_id = v_uid;

    -- Anonymize user's group membership display references without deleting group history
    UPDATE public.group_members
    SET user_id = NULL,
        name = 'Deleted User',
        avatar_url = NULL,
        role = 'member'
    WHERE user_id = v_uid;

    -- 3. Delete user's personal cloud records
    DELETE FROM public.split_participants WHERE user_id = v_uid;
    DELETE FROM public.split_expenses WHERE user_id = v_uid;
    DELETE FROM public.transactions WHERE user_id = v_uid;
    DELETE FROM public.friends WHERE user_id = v_uid;
    DELETE FROM public.categories WHERE user_id = v_uid;
    DELETE FROM public.accounts WHERE user_id = v_uid;
    DELETE FROM public.user_settings WHERE user_id = v_uid;
    DELETE FROM public.profiles WHERE id = v_uid;

    -- 4. Delete the Supabase Auth user record
    DELETE FROM auth.users WHERE id = v_uid;

    RETURN jsonb_build_object('success', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
