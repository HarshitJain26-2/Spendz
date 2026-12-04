import type { DatabaseRepository } from './types';
import type {
  Account,
  Category,
  Transaction,
  Friend,
  SplitExpense,
  SplitParticipant,
  SplitStatus,
  Group,
  GroupMember,
  GroupInvite,
  GroupExpense,
  GroupExpenseParticipant,
  GroupSettlement,
} from '@/types';
import { ALL_DEFAULT_CATEGORIES } from '@/constants/categories';
import { generateId, getTodayISO } from '@/utils/date';

const STORAGE_KEYS = {
  ACCOUNTS: 'spendz_web_accounts',
  CATEGORIES: 'spendz_web_categories',
  TRANSACTIONS: 'spendz_web_transactions',
  FRIENDS: 'spendz_web_friends',
  SPLITS: 'spendz_web_splits',
  PARTICIPANTS: 'spendz_web_split_participants',
  SETTINGS: 'spendz_web_settings',
  GROUPS: 'spendz_web_groups',
  GROUP_MEMBERS: 'spendz_web_group_members',
  GROUP_INVITES: 'spendz_web_group_invites',
  GROUP_EXPENSES: 'spendz_web_group_expenses',
  GROUP_PARTICIPANTS: 'spendz_web_group_expense_participants',
  GROUP_SETTLEMENTS: 'spendz_web_group_settlements',
};

let activeOwnerId = 'local';

const ownerStorageKey = (baseKey: string, ownerId = activeOwnerId): string => {
  if (ownerId === 'local') return baseKey;
  return `${baseKey}_${ownerId}`;
};

const scopedSettingKey = (key: string, ownerId = activeOwnerId): string => {
  if (key === 'themeMode' || key === 'legacy_owner_claimed') {
    return key;
  }
  return `owner:${ownerId}:${key}`;
};

function getOwnerStorage<T>(baseKey: string, fallback: T): T {
  if (activeOwnerId === '__signed_out__') return fallback;
  return getStorage<T>(ownerStorageKey(baseKey), fallback);
}

function setOwnerStorage<T>(baseKey: string, value: T): void {
  if (activeOwnerId === '__signed_out__') return;
  setStorage<T>(ownerStorageKey(baseKey), value);
}


function getStorage<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    const val = window.localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch (e) {
    console.warn(`[Spendz Web Storage] Error reading ${key}:`, e);
    return fallback;
  }
}

function setStorage<T>(key: string, value: T): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (e) {
    console.warn(`[Spendz Web Storage] Error writing ${key}:`, e);
  }
}

export const repository: DatabaseRepository = {
  setActiveOwnerId(ownerId: string | null) {
    activeOwnerId = ownerId && ownerId.trim() ? ownerId.trim() : '__signed_out__';
  },

  getActiveOwnerId(): string {
    return activeOwnerId;
  },

  claimLegacyLocalDataForUser(userId: string) {
    if (!userId || userId === 'local' || userId === '__signed_out__') return;
    if (this.getSetting('legacy_owner_claimed') === 'true') return;

    const existingForUser = getStorage<Account[]>(
      ownerStorageKey(STORAGE_KEYS.ACCOUNTS, userId),
      []
    );
    if (existingForUser.length === 0) {
      const personalKeys = [
        STORAGE_KEYS.ACCOUNTS,
        STORAGE_KEYS.CATEGORIES,
        STORAGE_KEYS.TRANSACTIONS,
        STORAGE_KEYS.FRIENDS,
        STORAGE_KEYS.SPLITS,
        STORAGE_KEYS.PARTICIPANTS,
      ];
      for (const baseKey of personalKeys) {
        const legacyData = getStorage<any[]>(baseKey, []);
        if (legacyData.length > 0) {
          setStorage(ownerStorageKey(baseKey, userId), legacyData);
          setStorage(baseKey, []);
        }
      }

      const settings = getStorage<Record<string, string>>(STORAGE_KEYS.SETTINGS, {});
      const legacyOnboarded =
        settings[scopedSettingKey('hasOnboarded', 'local')] ?? settings['hasOnboarded'];
      if (legacyOnboarded !== undefined && settings[scopedSettingKey('hasOnboarded', userId)] === undefined) {
        settings[scopedSettingKey('hasOnboarded', userId)] = legacyOnboarded;
      }
      const legacyCurrency =
        settings[scopedSettingKey('currency', 'local')] ?? settings['currency'];
      if (legacyCurrency !== undefined && settings[scopedSettingKey('currency', userId)] === undefined) {
        settings[scopedSettingKey('currency', userId)] = legacyCurrency;
      }
      setStorage(STORAGE_KEYS.SETTINGS, settings);
    }

    this.setSetting('legacy_owner_claimed', 'true');
  },

  clearOwnerData(ownerId: string) {
    if (!ownerId || ownerId === '__signed_out__') return;
    const personalKeys = [
      STORAGE_KEYS.ACCOUNTS,
      STORAGE_KEYS.CATEGORIES,
      STORAGE_KEYS.TRANSACTIONS,
      STORAGE_KEYS.FRIENDS,
      STORAGE_KEYS.SPLITS,
      STORAGE_KEYS.PARTICIPANTS,
    ];
    for (const baseKey of personalKeys) {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(ownerStorageKey(baseKey, ownerId));
      }
    }
    const settings = getStorage<Record<string, string>>(STORAGE_KEYS.SETTINGS, {});
    const ownerKeys = [
      'hasOnboarded',
      'userName',
      'profileEmail',
      'profilePhone',
      'profileAvatar',
      'profileId',
      'profileCreatedAt',
      'profileUpdatedAt',
      'currency',
    ];
    for (const k of ownerKeys) {
      delete settings[scopedSettingKey(k, ownerId)];
    }
    setStorage(STORAGE_KEYS.SETTINGS, settings);
  },

  async init() {
    // Check and seed default categories if needed
    this.seedDefaultCategories();

    // Safe cleanup of any orphaned split records whose transaction_id no longer exists
    const transactions = getOwnerStorage<Transaction[]>(STORAGE_KEYS.TRANSACTIONS, []);
    const validTxIds = new Set(transactions.map((t) => t.id));
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(STORAGE_KEYS.SPLITS, []);
    const validSplits = splits.filter((s) => validTxIds.has(s.transactionId));
    if (validSplits.length !== splits.length) {
      setOwnerStorage(STORAGE_KEYS.SPLITS, validSplits);
      const validSplitIds = new Set(validSplits.map((s) => s.id));
      const participants = getOwnerStorage<SplitParticipant[]>(STORAGE_KEYS.PARTICIPANTS, []);
      const validParticipants = participants.filter((p) => validSplitIds.has(p.splitExpenseId));
      setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, validParticipants);
    }
  },

  seedDefaultCategories() {
    if (activeOwnerId === '__signed_out__') return;
    const existing = getOwnerStorage<Category[]>(STORAGE_KEYS.CATEGORIES, []);
    const existingKeys = new Set(
      existing.map((c) => `${c.name.trim().toLowerCase()}_${c.type.toLowerCase()}`)
    );

    const now = getTodayISO();
    let updated = false;
    const result = [...existing];

    for (const cat of ALL_DEFAULT_CATEGORIES) {
      const key = `${cat.name.trim().toLowerCase()}_${cat.type.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        result.push({
          id: generateId(),
          name: cat.name,
          icon: cat.icon,
          color: cat.color,
          type: cat.type,
          isDefault: true,
          createdAt: now,
        });
        existingKeys.add(key);
        updated = true;
      }
    }

    if (updated || existing.length === 0) {
      setOwnerStorage(STORAGE_KEYS.CATEGORIES, result);
    }
  },

  // ─── Accounts ────────────────────────────────────────────────────────
  getAccounts(): Account[] {
    return getOwnerStorage<Account[]>(STORAGE_KEYS.ACCOUNTS, []);
  },

  addAccount(account: Account) {
    const accounts = getOwnerStorage<Account[]>(STORAGE_KEYS.ACCOUNTS, []);
    accounts.push(account);
    setOwnerStorage(STORAGE_KEYS.ACCOUNTS, accounts);
  },

  updateAccount(id: string, data: Partial<Account>) {
    const accounts = getOwnerStorage<Account[]>(STORAGE_KEYS.ACCOUNTS, []);
    const updated = accounts.map((a) => (a.id === id ? { ...a, ...data } : a));
    setOwnerStorage(STORAGE_KEYS.ACCOUNTS, updated);
  },

  deleteAccount(id: string) {
    const accounts = getOwnerStorage<Account[]>(STORAGE_KEYS.ACCOUNTS, []);
    const filtered = accounts.filter((a) => a.id !== id);
    setOwnerStorage(STORAGE_KEYS.ACCOUNTS, filtered);
  },

  // ─── Categories ──────────────────────────────────────────────────────
  getCategories(): Category[] {
    return getOwnerStorage<Category[]>(STORAGE_KEYS.CATEGORIES, []);
  },

  addCategory(category: Category) {
    const categories = getOwnerStorage<Category[]>(STORAGE_KEYS.CATEGORIES, []);
    categories.push(category);
    setOwnerStorage(STORAGE_KEYS.CATEGORIES, categories);
  },

  updateCategory(id: string, data: Partial<Category>) {
    const categories = getOwnerStorage<Category[]>(STORAGE_KEYS.CATEGORIES, []);
    const updated = categories.map((c) => (c.id === id ? { ...c, ...data } : c));
    setOwnerStorage(STORAGE_KEYS.CATEGORIES, updated);
  },

  deleteCategory(id: string) {
    const categories = getOwnerStorage<Category[]>(STORAGE_KEYS.CATEGORIES, []);
    const filtered = categories.filter((c) => c.id !== id);
    setOwnerStorage(STORAGE_KEYS.CATEGORIES, filtered);
  },

  // ─── Transactions ────────────────────────────────────────────────────
  getTransactions(): Transaction[] {
    const transactions = getOwnerStorage<Transaction[]>(
      STORAGE_KEYS.TRANSACTIONS,
      []
    );
    // Sort descending by date
    return transactions.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  },

  addTransaction(transaction: Transaction) {
    const transactions = getOwnerStorage<Transaction[]>(
      STORAGE_KEYS.TRANSACTIONS,
      []
    );
    transactions.unshift(transaction);
    setOwnerStorage(STORAGE_KEYS.TRANSACTIONS, transactions);
  },

  updateTransaction(id: string, data: Partial<Transaction>) {
    const transactions = getOwnerStorage<Transaction[]>(
      STORAGE_KEYS.TRANSACTIONS,
      []
    );
    const updated = transactions.map((t) =>
      t.id === id ? { ...t, ...data } : t
    );
    setOwnerStorage(STORAGE_KEYS.TRANSACTIONS, updated);
  },

  deleteTransaction(id: string) {
    // Cascade-delete linked split expenses & participants
    this.deleteSplitByTransactionId(id);
    const transactions = getOwnerStorage<Transaction[]>(
      STORAGE_KEYS.TRANSACTIONS,
      []
    );
    const filtered = transactions.filter((t) => t.id !== id);
    setOwnerStorage(STORAGE_KEYS.TRANSACTIONS, filtered);
  },

  // ─── Friends ─────────────────────────────────────────────────────────
  getFriends(): Friend[] {
    return getOwnerStorage<Friend[]>(STORAGE_KEYS.FRIENDS, []);
  },

  addFriend(friend: Friend) {
    const friends = getOwnerStorage<Friend[]>(STORAGE_KEYS.FRIENDS, []);
    friends.push(friend);
    setOwnerStorage(STORAGE_KEYS.FRIENDS, friends);
  },

  updateFriend(id: string, data: Partial<Friend>) {
    const friends = getOwnerStorage<Friend[]>(STORAGE_KEYS.FRIENDS, []);
    const updated = friends.map((f) => (f.id === id ? { ...f, ...data } : f));
    setOwnerStorage(STORAGE_KEYS.FRIENDS, updated);

    if (data.name) {
      const participants = getOwnerStorage<SplitParticipant[]>(
        STORAGE_KEYS.PARTICIPANTS,
        []
      );
      const updatedParticipants = participants.map((p) =>
        p.friendId === id ? { ...p, name: data.name! } : p
      );
      setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, updatedParticipants);
    }
  },

  deleteFriend(id: string) {
    const friends = getOwnerStorage<Friend[]>(STORAGE_KEYS.FRIENDS, []);
    const filtered = friends.filter((f) => f.id !== id);
    setOwnerStorage(STORAGE_KEYS.FRIENDS, filtered);
  },

  // ─── Split Expenses ──────────────────────────────────────────────────
  getSplitExpenses(): SplitExpense[] {
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    const participants = getOwnerStorage<SplitParticipant[]>(
      STORAGE_KEYS.PARTICIPANTS,
      []
    );

    return splits.map((s) => ({
      ...s,
      paidByType: s.paidByType || 'me',
      paidByFriendId: s.paidByFriendId || null,
      participants: participants.filter((p) => p.splitExpenseId === s.id),
    }));
  },

  addSplitExpense(
    split: Omit<SplitExpense, 'participants'>,
    participants: SplitParticipant[]
  ) {
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    splits.push(split);
    setOwnerStorage(STORAGE_KEYS.SPLITS, splits);

    const allParticipants = getOwnerStorage<SplitParticipant[]>(
      STORAGE_KEYS.PARTICIPANTS,
      []
    );
    allParticipants.push(...participants);
    setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, allParticipants);
  },

  updateSplitExpense(
    id: string,
    data: Partial<Omit<SplitExpense, 'participants'>>,
    participants?: SplitParticipant[]
  ) {
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    const updatedSplits = splits.map((s) =>
      s.id === id ? { ...s, ...data } : s
    );
    setOwnerStorage(STORAGE_KEYS.SPLITS, updatedSplits);

    if (participants) {
      const allParticipants = getOwnerStorage<SplitParticipant[]>(
        STORAGE_KEYS.PARTICIPANTS,
        []
      );
      const filtered = allParticipants.filter((p) => p.splitExpenseId !== id);
      filtered.push(...participants);
      setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, filtered);
    }
  },

  settleSplitParticipant(
    splitExpenseId: string,
    participantId: string,
    settledAt: string,
    newStatus: SplitStatus
  ) {
    // Update participant
    const participants = getOwnerStorage<SplitParticipant[]>(
      STORAGE_KEYS.PARTICIPANTS,
      []
    );
    const updatedParticipants = participants.map((p) =>
      p.id === participantId ? { ...p, isPaid: true, settledAt } : p
    );
    setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, updatedParticipants);

    // Update split status
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    const updatedSplits = splits.map((s) =>
      s.id === splitExpenseId ? { ...s, status: newStatus } : s
    );
    setOwnerStorage(STORAGE_KEYS.SPLITS, updatedSplits);
  },

  deleteSplitExpense(id: string) {
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    const filteredSplits = splits.filter((s) => s.id !== id);
    setOwnerStorage(STORAGE_KEYS.SPLITS, filteredSplits);

    const participants = getOwnerStorage<SplitParticipant[]>(
      STORAGE_KEYS.PARTICIPANTS,
      []
    );
    const filteredParticipants = participants.filter(
      (p) => p.splitExpenseId !== id
    );
    setOwnerStorage(STORAGE_KEYS.PARTICIPANTS, filteredParticipants);
  },

  deleteSplitByTransactionId(transactionId: string) {
    const splits = getOwnerStorage<Omit<SplitExpense, 'participants'>[]>(
      STORAGE_KEYS.SPLITS,
      []
    );
    const targetSplits = splits.filter((s) => s.transactionId === transactionId);
    for (const s of targetSplits) {
      this.deleteSplitExpense(s.id);
    }
  },

  // ─── Groups ──────────────────────────────────────────────────────────
  getGroups(): Group[] {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    const friends = this.getFriends();
    const friendMap = new Map(friends.map((f) => [f.id, f]));

    return groups.map((g) => {
      const activeInvite =
        invites.find(
          (i) => i.groupId === g.id && i.isActive && (!i.expiresAt || new Date(i.expiresAt).getTime() > Date.now())
        ) || null;

      return {
        ...g,
        activeInvite,
        members: members
          .filter((m) => m.groupId === g.id)
          .map((m) => ({
            ...m,
            friend: m.friendId ? friendMap.get(m.friendId) || null : null,
          })),
      };
    });
  },

  addGroup(group: Group, members: GroupMember[]) {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    groups.unshift(group);
    setStorage(STORAGE_KEYS.GROUPS, groups);

    const allMembers = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    allMembers.push(...members);
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, allMembers);
  },

  updateGroup(id: string, data: Partial<Group>) {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    const updated = groups.map((g) => (g.id === id ? { ...g, ...data } : g));
    setStorage(STORAGE_KEYS.GROUPS, updated);
  },

  deleteGroup(id: string) {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    setStorage(STORAGE_KEYS.GROUPS, groups.filter((g) => g.id !== id));

    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, members.filter((m) => m.groupId !== id));

    // Delete group invites
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    setStorage(STORAGE_KEYS.GROUP_INVITES, invites.filter((i) => i.groupId !== id));

    // Delete group expenses & participants
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(STORAGE_KEYS.GROUP_EXPENSES, []);
    const groupExpenseIds = new Set(expenses.filter((e) => e.groupId === id).map((e) => e.id));
    setStorage(STORAGE_KEYS.GROUP_EXPENSES, expenses.filter((e) => e.groupId !== id));

    const participants = getStorage<GroupExpenseParticipant[]>(STORAGE_KEYS.GROUP_PARTICIPANTS, []);
    setStorage(STORAGE_KEYS.GROUP_PARTICIPANTS, participants.filter((p) => !groupExpenseIds.has(p.groupExpenseId)));

    // Delete group settlements
    const settlements = getStorage<GroupSettlement[]>(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
    setStorage(STORAGE_KEYS.GROUP_SETTLEMENTS, settlements.filter((s) => s.groupId !== id));
  },

  addGroupMember(member: GroupMember) {
    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    // Prevent duplicate member in same group
    const exists = members.some(
      (m) =>
        m.groupId === member.groupId &&
        ((member.userId && m.userId === member.userId) ||
          (member.friendId && m.friendId === member.friendId) ||
          (member.name && m.name && m.name.toLowerCase() === member.name.toLowerCase()))
    );
    if (!exists) {
      members.push(member);
      setStorage(STORAGE_KEYS.GROUP_MEMBERS, members);
    }
  },

  removeGroupMember(groupId: string, friendId: string | null) {
    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    const filtered = members.filter((m) => !(m.groupId === groupId && m.friendId === friendId));
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, filtered);
  },

  getGroupMembers(groupId: string): GroupMember[] {
    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    const friends = this.getFriends();
    const friendMap = new Map(friends.map((f) => [f.id, f]));

    return members
      .filter((m) => m.groupId === groupId)
      .map((m) => ({
        ...m,
        friend: m.friendId ? friendMap.get(m.friendId) || null : null,
      }));
  },

  joinGroup(groupId: string, member: GroupMember, groupToInsert?: Group): { success: boolean; message?: string } {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    let grp = groups.find((g) => g.id === groupId);
    if (!grp) {
      if (groupToInsert) {
        groups.unshift(groupToInsert);
        setStorage(STORAGE_KEYS.GROUPS, groups);
        grp = groupToInsert;

        if (groupToInsert.members && groupToInsert.members.length > 0) {
          const allMembers = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
          for (const m of groupToInsert.members) {
            if (!allMembers.some((existing) => existing.id === m.id)) {
              allMembers.push(m);
            }
          }
          setStorage(STORAGE_KEYS.GROUP_MEMBERS, allMembers);
        }
      } else {
        return { success: false, message: 'This group is no longer available.' };
      }
    }

    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    const groupMembers = members.filter((m) => m.groupId === groupId);

    const isAlreadyMember = groupMembers.some(
      (m) =>
        Boolean(member.userId && m.userId && m.userId === member.userId) ||
        Boolean(member.id && m.id === member.id)
    );

    if (isAlreadyMember) {
      return { success: false, message: "You're already a member of this group." };
    }

    members.push(member);
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, members);

    const verified = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []).some(
      (m) => m.id === member.id
    );
    if (!verified) {
      return { success: false, message: 'Database failed to verify membership.' };
    }

    return { success: true };
  },

  // ─── Group Invites ─────────────────────────────────────────────────────
  upsertGroupInvite(invite: GroupInvite): GroupInvite {
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    const normalizedCode = invite.code.trim().toUpperCase();

    // 1. Check if an invite with this code already exists
    const existingIndexByCode = invites.findIndex(
      (i) => i.code.trim().toUpperCase() === normalizedCode
    );

    if (existingIndexByCode !== -1) {
      const existing = invites[existingIndexByCode];
      if (existing.groupId !== invite.groupId) {
        throw new Error(
          `[REPOSITORY] Invite code conflict: code "${normalizedCode}" is already associated with group "${existing.groupId}" (cannot reassign to group "${invite.groupId}")`
        );
      }

      // Same group: update or reuse that row rather than inserting a duplicate
      const updated = invites.map((i) => {
        if (i.id === existing.id) {
          return {
            ...existing,
            isActive: Boolean(invite.isActive),
            expiresAt: invite.expiresAt || null,
            createdBy: invite.createdBy || existing.createdBy,
          };
        }
        if (invite.isActive && i.groupId === invite.groupId) {
          return { ...i, isActive: false };
        }
        return i;
      });

      // Remove redundant duplicate if another row had id === invite.id
      const deduplicated = updated.filter(
        (i) => !(invite.id && i.id === invite.id && i.id !== existing.id)
      );

      setStorage(STORAGE_KEYS.GROUP_INVITES, deduplicated);
      return {
        ...existing,
        isActive: Boolean(invite.isActive),
        expiresAt: invite.expiresAt || null,
        createdBy: invite.createdBy || existing.createdBy,
      };
    }

    // 2. Check if an invite with this id already exists
    const existingIndexById = invites.findIndex((i) => i.id === invite.id);
    if (existingIndexById !== -1) {
      const existing = invites[existingIndexById];
      if (existing.groupId !== invite.groupId) {
        throw new Error(
          `[REPOSITORY] Invite id conflict: invite id "${invite.id}" belongs to group "${existing.groupId}" (cannot reassign to group "${invite.groupId}")`
        );
      }

      const updated = invites.map((i) => {
        if (i.id === invite.id) {
          return {
            ...existing,
            code: normalizedCode,
            isActive: Boolean(invite.isActive),
            expiresAt: invite.expiresAt || null,
            createdBy: invite.createdBy || existing.createdBy,
          };
        }
        if (invite.isActive && i.groupId === invite.groupId) {
          return { ...i, isActive: false };
        }
        return i;
      });

      setStorage(STORAGE_KEYS.GROUP_INVITES, updated);
      return {
        ...existing,
        code: normalizedCode,
        isActive: Boolean(invite.isActive),
        expiresAt: invite.expiresAt || null,
        createdBy: invite.createdBy || existing.createdBy,
      };
    }

    // 3. Brand new invite: deactivate existing for group if active, and insert
    let updated = invites;
    if (invite.isActive) {
      updated = updated.map((i) =>
        i.groupId === invite.groupId ? { ...i, isActive: false } : i
      );
    }
    const newInvite: GroupInvite = {
      ...invite,
      code: normalizedCode,
      isActive: Boolean(invite.isActive),
    };
    updated.unshift(newInvite);
    setStorage(STORAGE_KEYS.GROUP_INVITES, updated);
    return newInvite;
  },

  createGroupInvite(invite: GroupInvite): GroupInvite {
    return this.upsertGroupInvite(invite);
  },

  getInviteByCode(code: string): GroupInvite | null {
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    const upperCode = code.trim().toUpperCase();
    return invites.find((i) => i.code.trim().toUpperCase() === upperCode) || null;
  },

  getInvitesByGroupId(groupId: string): GroupInvite[] {
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    return invites.filter((i) => i.groupId === groupId);
  },

  getActiveInviteByGroupId(groupId: string): GroupInvite | null {
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    const activeRows = invites.filter((i) => {
      if (i.groupId !== groupId || !i.isActive) return false;
      if (i.expiresAt && new Date(i.expiresAt).getTime() < Date.now()) return false;
      return true;
    });

    if (activeRows.length === 0) return null;
    activeRows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return activeRows[0];
  },

  revokeGroupInvite(inviteId: string) {
    const invites = getStorage<GroupInvite[]>(STORAGE_KEYS.GROUP_INVITES, []);
    const updated = invites.map((i) =>
      i.id === inviteId ? { ...i, isActive: false } : i
    );
    setStorage(STORAGE_KEYS.GROUP_INVITES, updated);
  },

  // ─── Group Expenses ──────────────────────────────────────────────────
  getGroupExpenses(groupId?: string): GroupExpense[] {
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(
      STORAGE_KEYS.GROUP_EXPENSES,
      []
    );
    const participants = getStorage<GroupExpenseParticipant[]>(
      STORAGE_KEYS.GROUP_PARTICIPANTS,
      []
    );
    const friends = this.getFriends();
    const friendMap = new Map(friends.map((f) => [f.id, f]));

    const filteredExpenses = groupId
      ? expenses.filter((e) => e.groupId === groupId)
      : expenses;

    // Sort descending by date
    return filteredExpenses
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((e) => ({
        ...e,
        paidByFriend: e.paidByFriendId ? friendMap.get(e.paidByFriendId) || null : null,
        participants: participants
          .filter((p) => p.groupExpenseId === e.id)
          .map((p) => ({
            ...p,
            friend: p.friendId ? friendMap.get(p.friendId) || null : null,
          })),
      }));
  },

  addGroupExpense(
    expense: Omit<GroupExpense, 'participants'>,
    participants: GroupExpenseParticipant[]
  ) {
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(
      STORAGE_KEYS.GROUP_EXPENSES,
      []
    );
    expenses.unshift(expense);
    setStorage(STORAGE_KEYS.GROUP_EXPENSES, expenses);

    const allParticipants = getStorage<GroupExpenseParticipant[]>(
      STORAGE_KEYS.GROUP_PARTICIPANTS,
      []
    );
    allParticipants.push(...participants);
    setStorage(STORAGE_KEYS.GROUP_PARTICIPANTS, allParticipants);
  },

  updateGroupExpense(
    id: string,
    data: Partial<Omit<GroupExpense, 'participants'>>,
    participants?: GroupExpenseParticipant[]
  ) {
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(
      STORAGE_KEYS.GROUP_EXPENSES,
      []
    );
    const updatedExpenses = expenses.map((e) => (e.id === id ? { ...e, ...data } : e));
    setStorage(STORAGE_KEYS.GROUP_EXPENSES, updatedExpenses);

    if (participants) {
      const allParticipants = getStorage<GroupExpenseParticipant[]>(
        STORAGE_KEYS.GROUP_PARTICIPANTS,
        []
      );
      const filtered = allParticipants.filter((p) => p.groupExpenseId !== id);
      filtered.push(...participants);
      setStorage(STORAGE_KEYS.GROUP_PARTICIPANTS, filtered);
    }
  },

  deleteGroupExpense(id: string) {
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(
      STORAGE_KEYS.GROUP_EXPENSES,
      []
    );
    setStorage(STORAGE_KEYS.GROUP_EXPENSES, expenses.filter((e) => e.id !== id));

    const participants = getStorage<GroupExpenseParticipant[]>(
      STORAGE_KEYS.GROUP_PARTICIPANTS,
      []
    );
    setStorage(STORAGE_KEYS.GROUP_PARTICIPANTS, participants.filter((p) => p.groupExpenseId !== id));
  },

  // ─── Group Settlements ───────────────────────────────────────────────
  getGroupSettlements(groupId?: string): GroupSettlement[] {
    const settlements = getStorage<GroupSettlement[]>(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
    const friends = this.getFriends();
    const friendMap = new Map(friends.map((f) => [f.id, f]));

    const filtered = groupId
      ? settlements.filter((s) => s.groupId === groupId)
      : settlements;

    return filtered
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((s) => ({
        ...s,
        fromFriend: s.fromFriendId ? friendMap.get(s.fromFriendId) || null : null,
        toFriend: s.toFriendId ? friendMap.get(s.toFriendId) || null : null,
      }));
  },

  addGroupSettlement(settlement: GroupSettlement) {
    const settlements = getStorage<GroupSettlement[]>(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
    settlements.unshift(settlement);
    setStorage(STORAGE_KEYS.GROUP_SETTLEMENTS, settlements);
  },

  deleteGroupSettlement(id: string) {
    const settlements = getStorage<GroupSettlement[]>(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
    setStorage(STORAGE_KEYS.GROUP_SETTLEMENTS, settlements.filter((s) => s.id !== id));
  },

  upsertGroup(group: Group) {
    const groups = getStorage<Group[]>(STORAGE_KEYS.GROUPS, []);
    const index = groups.findIndex((g) => g.id === group.id);
    if (index >= 0) {
      groups[index] = { ...groups[index], ...group };
    } else {
      groups.push(group);
    }
    setStorage(STORAGE_KEYS.GROUPS, groups);
  },

  upsertGroupMember(member: GroupMember) {
    const members = getStorage<GroupMember[]>(STORAGE_KEYS.GROUP_MEMBERS, []);
    const index = members.findIndex(
      (m) =>
        m.id === member.id ||
        (member.userId && m.groupId === member.groupId && m.userId === member.userId)
    );
    if (index >= 0) {
      members[index] = { ...members[index], ...member };
    } else {
      members.push(member);
    }
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, members);
  },

  upsertGroupExpense(
    expense: Omit<GroupExpense, 'participants'>,
    participants: GroupExpenseParticipant[]
  ) {
    const expenses = getStorage<Omit<GroupExpense, 'participants'>[]>(
      STORAGE_KEYS.GROUP_EXPENSES,
      []
    );
    const existing = expenses.find((e) => e.id === expense.id);
    if (existing) {
      this.updateGroupExpense(expense.id, expense, participants);
    } else {
      this.addGroupExpense(expense, participants);
    }
  },

  upsertGroupSettlement(settlement: GroupSettlement) {
    const settlements = getStorage<GroupSettlement[]>(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
    const index = settlements.findIndex((s) => s.id === settlement.id);
    if (index >= 0) {
      settlements[index] = { ...settlements[index], ...settlement };
    } else {
      this.addGroupSettlement(settlement);
    }
  },


  // ─── Settings ────────────────────────────────────────────────────────
  getSetting(key: string): string | null {
    const settings = getStorage<Record<string, string>>(STORAGE_KEYS.SETTINGS, {});
    const resolvedKey = scopedSettingKey(key);
    return settings[resolvedKey] !== undefined ? settings[resolvedKey] : null;
  },

  setSetting(key: string, value: string): void {
    if (activeOwnerId === '__signed_out__' && key !== 'themeMode' && key !== 'legacy_owner_claimed') {
      return;
    }
    const settings = getStorage<Record<string, string>>(STORAGE_KEYS.SETTINGS, {});
    settings[scopedSettingKey(key)] = value;
    setStorage(STORAGE_KEYS.SETTINGS, settings);
  },

  getAppSettings() {
    const hasOnboardedStr = this.getSetting('hasOnboarded');
    const themeModeStr = this.getSetting('themeMode');
    const userNameStr = this.getSetting('userName');
    const currencyStr = this.getSetting('currency');
    const profileIdStr = this.getSetting('profileId');
    const profileEmailStr = this.getSetting('profileEmail');
    const profilePhoneStr = this.getSetting('profilePhone');
    const profileAvatarStr = this.getSetting('profileAvatar');
    const profileCreatedAtStr = this.getSetting('profileCreatedAt');
    const profileUpdatedAtStr = this.getSetting('profileUpdatedAt');

    const name = userNameStr || '';
    return {
      hasOnboarded: hasOnboardedStr === 'true',
      themeMode: (themeModeStr as any) || 'light',
      userProfile: {
        id: profileIdStr || 'user_spendz',
        name,
        fullName: name,
        email: profileEmailStr || '',
        phone: profilePhoneStr || '',
        avatarUri: profileAvatarStr || null,
        currency: currencyStr || '₹',
        createdAt: profileCreatedAtStr || '',
        updatedAt: profileUpdatedAtStr || '',
      },
    };
  },

  saveAppSettings(settings) {
    if (settings.hasOnboarded !== undefined) {
      this.setSetting('hasOnboarded', String(settings.hasOnboarded));
    }
    if (settings.themeMode !== undefined) {
      this.setSetting('themeMode', settings.themeMode);
    }
    if (settings.userProfile) {
      const p = settings.userProfile;
      const name = p.fullName !== undefined ? p.fullName : p.name;
      if (name !== undefined) {
        this.setSetting('userName', name);
      }
      if (p.email !== undefined) {
        this.setSetting('profileEmail', p.email);
      }
      if (p.phone !== undefined) {
        this.setSetting('profilePhone', p.phone);
      }
      if (p.avatarUri !== undefined) {
        this.setSetting('profileAvatar', p.avatarUri || '');
      }
      if (p.currency !== undefined) {
        this.setSetting('currency', p.currency);
      }
      if (p.id !== undefined) {
        this.setSetting('profileId', p.id);
      }
      if (p.createdAt !== undefined) {
        this.setSetting('profileCreatedAt', p.createdAt);
      }
      if (p.updatedAt !== undefined) {
        this.setSetting('profileUpdatedAt', p.updatedAt);
      }
    }
  },

  clearCachedGroupData() {
    setStorage(STORAGE_KEYS.GROUPS, []);
    setStorage(STORAGE_KEYS.GROUP_MEMBERS, []);
    setStorage(STORAGE_KEYS.GROUP_INVITES, []);
    setStorage(STORAGE_KEYS.GROUP_EXPENSES, []);
    setStorage(STORAGE_KEYS.GROUP_PARTICIPANTS, []);
    setStorage(STORAGE_KEYS.GROUP_SETTLEMENTS, []);
  },

  clearUserProfileSettings() {
    const settings = getStorage<Record<string, string>>(STORAGE_KEYS.SETTINGS, {});
    const keys = [
      'userName',
      'profileEmail',
      'profilePhone',
      'profileAvatar',
      'profileId',
      'profileCreatedAt',
      'profileUpdatedAt',
    ];
    for (const key of keys) {
      delete settings[scopedSettingKey(key)];
    }
    setStorage(STORAGE_KEYS.SETTINGS, settings);
  },
};

