import { describe, it, expect, vi } from 'vitest';

declare const require: any;
declare const __dirname: string;
const fs = require('fs');
const path = require('path');

// Mock React Native & Expo native modules for Node test environment
vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { extra: {} } },
}));
vi.mock('@/database', () => ({
  repository: {
    getGroups: () => [],
    getGroupExpenses: () => [],
    getGroupSettlements: () => [],
  },
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null } }) },
    channel: () => ({ on: () => ({}), subscribe: () => {} }),
    removeChannel: () => {},
  },
  isSupabaseConfigured: () => false,
  clearPersistedAuthStorage: async () => {},
}));

import { calculateGroupSummary, calculateGroupMemberBalances } from '@/store/groupStore';
import type { Group, GroupExpense, GroupSettlement } from '@/types';

describe('Group Balance Calculations & Schema/RLS Integrity (P0-2, P0-3)', () => {
  it('calculates group summary and member balances accurately including offline expenses and settlements', () => {
    const group: Group = {
      id: 'g1',
      name: 'Trip',
      icon: '🏖',
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
      members: [
        { id: 'm1', groupId: 'g1', friendId: null, userId: 'u1', name: 'Alice', role: 'owner', createdAt: '2026-12-01' },
        { id: 'm2', groupId: 'g1', friendId: null, userId: 'u2', name: 'Bob', role: 'member', createdAt: '2026-12-01' },
      ],
    };

    const expenses: GroupExpense[] = [
      {
        id: 'e1',
        groupId: 'g1',
        description: 'Hotel',
        amount: 1000,
        paidByFriendId: null,
        paidByMemberId: 'm1',
        paidByUserId: 'u1',
        date: '2026-12-01',
        splitMethod: 'equal',
        createdAt: '2026-12-01',
        updatedAt: '2026-12-01',
        participants: [
          { id: 'p1', groupExpenseId: 'e1', friendId: null, memberId: 'm1', userId: 'u1', shareAmount: 500 },
          { id: 'p2', groupExpenseId: 'e1', friendId: null, memberId: 'm2', userId: 'u2', shareAmount: 500 },
        ],
      },
      // Offline expense created locally with null paidByUserId/paidByMemberId
      {
        id: 'e2',
        groupId: 'g1',
        description: 'Cab',
        amount: 200,
        paidByFriendId: null,
        paidByMemberId: null,
        paidByUserId: null,
        date: '2026-12-01',
        splitMethod: 'equal',
        createdAt: '2026-12-01',
        updatedAt: '2026-12-01',
        participants: [
          { id: 'p3', groupExpenseId: 'e2', friendId: null, memberId: null, userId: null, shareAmount: 100 },
          { id: 'p4', groupExpenseId: 'e2', friendId: null, memberId: 'm2', userId: 'u2', shareAmount: 100 },
        ],
      },
    ];

    const settlements: GroupSettlement[] = [
      {
        id: 's1',
        groupId: 'g1',
        fromFriendId: null,
        fromMemberId: 'm2',
        fromUserId: 'u2',
        toFriendId: null,
        toMemberId: 'm1',
        toUserId: 'u1',
        amount: 250,
        date: '2026-12-02',
        createdAt: '2026-12-02',
      },
    ];

    const summary = calculateGroupSummary(expenses, settlements, 'u1');
    expect(summary.totalExpenseAmount).toBe(1200);
    expect(summary.totalYouPaid).toBe(1200);
    expect(summary.yourShare).toBe(600);
    // Owed 600 initially - 250 settled = +350 net
    expect(summary.netBalance).toBe(350);

    const balances = calculateGroupMemberBalances(group, expenses, settlements, [], 'u1');
    const alice = balances.find((b) => b.memberId === 'm1');
    const bob = balances.find((b) => b.memberId === 'm2');
    expect(alice?.balance).toBe(350);
    expect(bob?.balance).toBe(-350);
  });

  it('includes all required user/member columns and versioned migrations in SQLite schema and native repository', () => {
    const schemaSrc = fs.readFileSync(path.resolve(__dirname, '../database/schema.ts'), 'utf8');
    const nativeSrc = fs.readFileSync(path.resolve(__dirname, '../database/repository.native.ts'), 'utf8');

    for (const col of [
      'owner_id',
      'paid_by_member_id',
      'paid_by_user_id',
      'member_id',
      'user_id',
      'from_member_id',
      'from_user_id',
      'to_member_id',
      'to_user_id',
    ]) {
      expect(schemaSrc).toContain(col);
      expect(nativeSrc).toContain(col);
    }

    expect(nativeSrc).toContain('PRAGMA foreign_keys = ON');
    expect(nativeSrc).toContain('PRAGMA user_version');
  });

  it('enforces strict RLS without active-invite enumeration in migration 09 and full_setup.sql', () => {
    const mig09 = fs.readFileSync(
      path.resolve(__dirname, '../../supabase/migrations/09_harden_invite_and_group_rls.sql'),
      'utf8'
    );
    const fullSetup = fs.readFileSync(
      path.resolve(__dirname, '../../supabase/full_setup.sql'),
      'utf8'
    );

    expect(mig09).toContain('DROP POLICY IF EXISTS "Anyone authenticated can view active invites"');
    expect(mig09).toContain('CREATE OR REPLACE FUNCTION public.preview_group_invite');
    expect(mig09).toContain('CREATE OR REPLACE FUNCTION public.join_group_by_invite');
    expect(mig09).toContain('CREATE OR REPLACE FUNCTION public.delete_my_account');
    expect(mig09).not.toContain('USING (true)');

    expect(fullSetup).not.toContain('CREATE POLICY "Anyone authenticated can view active invites"');
    expect(fullSetup).not.toContain('WITH CHECK (created_by = auth.uid());');
    expect(fullSetup).toContain('CREATE OR REPLACE FUNCTION public.preview_group_invite');
    expect(fullSetup).toContain('CREATE OR REPLACE FUNCTION public.delete_my_account');
  });
});
