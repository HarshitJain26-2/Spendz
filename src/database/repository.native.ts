import * as SQLite from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { eq, desc, and } from 'drizzle-orm';
import * as schema from './schema';
import type { DatabaseRepository } from './types';
import type {
  Account,
  AccountType,
  Category,
  CategoryType,
  Transaction,
  TransactionType,
  Friend,
  SplitExpense,
  SplitParticipant,
  SplitMethod,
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

const DB_NAME = 'spendz.db';

let sqliteDb: SQLite.SQLiteDatabase | null = null;
let dbInstance: ReturnType<typeof drizzle> | null = null;
let activeOwnerId = 'local';

const scopedSettingKey = (key: string, ownerId = activeOwnerId): string => {
  // themeMode stays global to the device unless overridden; profile & onboarding are account-scoped
  if (key === 'themeMode' || key === 'legacy_owner_claimed') {
    return key;
  }
  return `owner:${ownerId}:${key}`;
};

const safeAddColumn = (db: SQLite.SQLiteDatabase, table: string, columnDef: string) => {
  try {
    db.execSync(`ALTER TABLE ${table} ADD COLUMN ${columnDef};`);
  } catch {
    // Column already exists
  }
};

const getDb = () => {
  if (!dbInstance) {
    sqliteDb = SQLite.openDatabaseSync(DB_NAME);
    sqliteDb.execSync('PRAGMA foreign_keys = ON;');
    dbInstance = drizzle(sqliteDb, { schema });
  }
  return dbInstance;
};

export const repository: DatabaseRepository = {
  setActiveOwnerId(ownerId: string | null) {
    activeOwnerId = ownerId && ownerId.trim() ? ownerId.trim() : '__signed_out__';
  },

  getActiveOwnerId(): string {
    return activeOwnerId;
  },

  claimLegacyLocalDataForUser(userId: string) {
    if (!userId || userId === 'local' || userId === '__signed_out__') return;
    const db = getDb();
    const claimed = this.getSetting('legacy_owner_claimed');
    if (claimed === 'true') return;

    const existingForUser = db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(eq(schema.accounts.ownerId, userId))
      .all();

    if (existingForUser.length === 0) {
      db.update(schema.accounts)
        .set({ ownerId: userId })
        .where(eq(schema.accounts.ownerId, 'local'))
        .run();
      db.update(schema.categories)
        .set({ ownerId: userId })
        .where(eq(schema.categories.ownerId, 'local'))
        .run();
      db.update(schema.transactions)
        .set({ ownerId: userId })
        .where(eq(schema.transactions.ownerId, 'local'))
        .run();
      db.update(schema.friends)
        .set({ ownerId: userId })
        .where(eq(schema.friends.ownerId, 'local'))
        .run();
      db.update(schema.splitExpenses)
        .set({ ownerId: userId })
        .where(eq(schema.splitExpenses.ownerId, 'local'))
        .run();
      db.update(schema.splitParticipants)
        .set({ ownerId: userId })
        .where(eq(schema.splitParticipants.ownerId, 'local'))
        .run();

      // Migrate legacy global or 'local'-scoped hasOnboarded & currency if present
      const localOnboardedKey = scopedSettingKey('hasOnboarded', 'local');
      const legacyOnboarded = db
        .select()
        .from(schema.appSettings)
        .where(eq(schema.appSettings.key, localOnboardedKey))
        .all();
      const globalOnboarded =
        legacyOnboarded.length > 0
          ? legacyOnboarded
          : db.select().from(schema.appSettings).where(eq(schema.appSettings.key, 'hasOnboarded')).all();
      if (globalOnboarded.length > 0) {
        const key = scopedSettingKey('hasOnboarded', userId);
        const existingScoped = db
          .select()
          .from(schema.appSettings)
          .where(eq(schema.appSettings.key, key))
          .all();
        if (existingScoped.length === 0) {
          db.insert(schema.appSettings)
            .values({ key, value: globalOnboarded[0].value })
            .run();
        }
      }
      const localCurrencyKey = scopedSettingKey('currency', 'local');
      const legacyCurrency = db
        .select()
        .from(schema.appSettings)
        .where(eq(schema.appSettings.key, localCurrencyKey))
        .all();
      const globalCurrency =
        legacyCurrency.length > 0
          ? legacyCurrency
          : db.select().from(schema.appSettings).where(eq(schema.appSettings.key, 'currency')).all();
      if (globalCurrency.length > 0) {
        const key = scopedSettingKey('currency', userId);
        const existingScoped = db
          .select()
          .from(schema.appSettings)
          .where(eq(schema.appSettings.key, key))
          .all();
        if (existingScoped.length === 0) {
          db.insert(schema.appSettings)
            .values({ key, value: globalCurrency[0].value })
            .run();
        }
      }
    }

    this.setSetting('legacy_owner_claimed', 'true');
  },

  clearOwnerData(ownerId: string) {
    if (!ownerId || ownerId === '__signed_out__') return;
    const db = getDb();
    db.delete(schema.splitParticipants)
      .where(eq(schema.splitParticipants.ownerId, ownerId))
      .run();
    db.delete(schema.splitExpenses)
      .where(eq(schema.splitExpenses.ownerId, ownerId))
      .run();
    db.delete(schema.transactions)
      .where(eq(schema.transactions.ownerId, ownerId))
      .run();
    db.delete(schema.accounts)
      .where(eq(schema.accounts.ownerId, ownerId))
      .run();
    db.delete(schema.friends)
      .where(eq(schema.friends.ownerId, ownerId))
      .run();
    db.delete(schema.categories)
      .where(eq(schema.categories.ownerId, ownerId))
      .run();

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
      db.delete(schema.appSettings)
        .where(eq(schema.appSettings.key, scopedSettingKey(k, ownerId)))
        .run();
    }
  },
  async init() {
    const db = getDb();
    if (sqliteDb) {
      sqliteDb.execSync(`
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          balance REAL NOT NULL DEFAULT 0,
          icon TEXT NOT NULL DEFAULT 'Wallet',
          color TEXT NOT NULL DEFAULT '#3B82F6',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          name TEXT NOT NULL,
          icon TEXT NOT NULL,
          color TEXT NOT NULL,
          type TEXT NOT NULL,
          is_default INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS transactions (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          type TEXT NOT NULL,
          amount REAL NOT NULL,
          category_id TEXT REFERENCES categories(id),
          account_id TEXT NOT NULL REFERENCES accounts(id),
          to_account_id TEXT REFERENCES accounts(id),
          note TEXT NOT NULL DEFAULT '',
          date TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS friends (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          name TEXT NOT NULL,
          phone TEXT,
          avatar_color TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS split_expenses (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          transaction_id TEXT NOT NULL REFERENCES transactions(id),
          total_amount REAL NOT NULL,
          split_method TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          paid_by_type TEXT NOT NULL DEFAULT 'me',
          paid_by_friend_id TEXT REFERENCES friends(id),
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS split_participants (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL DEFAULT 'local',
          split_expense_id TEXT NOT NULL REFERENCES split_expenses(id),
          friend_id TEXT REFERENCES friends(id),
          name TEXT NOT NULL,
          amount REAL NOT NULL,
          is_paid INTEGER NOT NULL DEFAULT 0,
          settled_at TEXT
        );

        CREATE TABLE IF NOT EXISTS groups (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '🏖',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_members (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id),
          friend_id TEXT REFERENCES friends(id),
          user_id TEXT,
          name TEXT,
          avatar_url TEXT,
          role TEXT DEFAULT 'member',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_invites (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id),
          code TEXT NOT NULL UNIQUE,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT,
          is_active INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS group_expenses (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id),
          description TEXT NOT NULL,
          amount REAL NOT NULL,
          paid_by_friend_id TEXT REFERENCES friends(id),
          paid_by_member_id TEXT,
          paid_by_user_id TEXT,
          date TEXT NOT NULL,
          split_method TEXT NOT NULL DEFAULT 'equal',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_expense_participants (
          id TEXT PRIMARY KEY,
          group_expense_id TEXT NOT NULL REFERENCES group_expenses(id),
          friend_id TEXT REFERENCES friends(id),
          member_id TEXT,
          user_id TEXT,
          share_amount REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS group_settlements (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id),
          from_friend_id TEXT REFERENCES friends(id),
          from_member_id TEXT,
          from_user_id TEXT,
          to_friend_id TEXT REFERENCES friends(id),
          to_member_id TEXT,
          to_user_id TEXT,
          amount REAL NOT NULL,
          date TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);

      // Versioned, non-destructive SQLite schema migrations
      const versionRow = sqliteDb.getFirstSync<{ user_version: number }>('PRAGMA user_version;');
      const currentVersion = versionRow?.user_version ?? 0;

      if (currentVersion < 1) {
        safeAddColumn(sqliteDb, 'split_expenses', "paid_by_type TEXT NOT NULL DEFAULT 'me'");
        safeAddColumn(sqliteDb, 'split_expenses', 'paid_by_friend_id TEXT');
        safeAddColumn(sqliteDb, 'group_members', 'user_id TEXT');
        safeAddColumn(sqliteDb, 'group_members', 'name TEXT');
        safeAddColumn(sqliteDb, 'group_members', 'avatar_url TEXT');
        safeAddColumn(sqliteDb, 'group_members', "role TEXT DEFAULT 'member'");
        sqliteDb.execSync(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_group_members_group_user
          ON group_members(group_id, user_id) WHERE user_id IS NOT NULL;
          PRAGMA user_version = 1;
        `);
      }

      if (currentVersion < 2) {
        // P0-1: Add account ownership to personal tables
        safeAddColumn(sqliteDb, 'accounts', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn(sqliteDb, 'categories', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn(sqliteDb, 'transactions', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn(sqliteDb, 'friends', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn(sqliteDb, 'split_expenses', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn(sqliteDb, 'split_participants', "owner_id TEXT NOT NULL DEFAULT 'local'");

        // P0-2: Add missing user/member identity columns to group expense & settlement tables
        safeAddColumn(sqliteDb, 'group_expenses', 'paid_by_member_id TEXT');
        safeAddColumn(sqliteDb, 'group_expenses', 'paid_by_user_id TEXT');
        safeAddColumn(sqliteDb, 'group_expense_participants', 'member_id TEXT');
        safeAddColumn(sqliteDb, 'group_expense_participants', 'user_id TEXT');
        safeAddColumn(sqliteDb, 'group_settlements', 'from_member_id TEXT');
        safeAddColumn(sqliteDb, 'group_settlements', 'from_user_id TEXT');
        safeAddColumn(sqliteDb, 'group_settlements', 'to_member_id TEXT');
        safeAddColumn(sqliteDb, 'group_settlements', 'to_user_id TEXT');

        sqliteDb.execSync(`
          CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner_id);
          CREATE INDEX IF NOT EXISTS idx_categories_owner ON categories(owner_id);
          CREATE INDEX IF NOT EXISTS idx_transactions_owner ON transactions(owner_id);
          CREATE INDEX IF NOT EXISTS idx_friends_owner ON friends(owner_id);
          CREATE INDEX IF NOT EXISTS idx_split_expenses_owner ON split_expenses(owner_id);
          CREATE INDEX IF NOT EXISTS idx_split_participants_owner ON split_participants(owner_id);
          PRAGMA user_version = 2;
        `);
      }

      // Safe cleanup of any orphaned split records whose transaction_id no longer exists
      try {
        sqliteDb.execSync(`
          DELETE FROM split_participants WHERE split_expense_id IN (
            SELECT se.id FROM split_expenses se LEFT JOIN transactions t ON se.transaction_id = t.id WHERE t.id IS NULL
          );
          DELETE FROM split_expenses WHERE transaction_id NOT IN (SELECT id FROM transactions);
        `);
      } catch (_) {}
    }
  },

  seedDefaultCategories() {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    const existing = db
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.ownerId, activeOwnerId))
      .all();
    const existingKeys = new Set(
      existing.map((c) => `${c.name.trim().toLowerCase()}_${c.type.toLowerCase()}`)
    );

    const now = getTodayISO();
    for (const cat of ALL_DEFAULT_CATEGORIES) {
      const key = `${cat.name.trim().toLowerCase()}_${cat.type.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        db.insert(schema.categories)
          .values({
            id: generateId(),
            ownerId: activeOwnerId,
            name: cat.name,
            icon: cat.icon,
            color: cat.color,
            type: cat.type,
            isDefault: true,
            createdAt: now,
          })
          .run();
        existingKeys.add(key);
      }
    }
  },

  // ─── Accounts ────────────────────────────────────────────────────────
  getAccounts(): Account[] {
    if (activeOwnerId === '__signed_out__') return [];
    const db = getDb();
    const results = db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.ownerId, activeOwnerId))
      .all();
    return results.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type as AccountType,
      balance: r.balance,
      icon: r.icon,
      color: r.color,
      isDefault: r.isDefault,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  },

  addAccount(account: Account) {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    db.insert(schema.accounts).values({ ...account, ownerId: activeOwnerId }).run();
  },

  updateAccount(id: string, data: Partial<Account>) {
    const db = getDb();
    db.update(schema.accounts)
      .set(data as any)
      .where(and(eq(schema.accounts.id, id), eq(schema.accounts.ownerId, activeOwnerId)))
      .run();
  },

  deleteAccount(id: string) {
    const db = getDb();
    db.delete(schema.accounts)
      .where(and(eq(schema.accounts.id, id), eq(schema.accounts.ownerId, activeOwnerId)))
      .run();
  },

  // ─── Categories ──────────────────────────────────────────────────────
  getCategories(): Category[] {
    if (activeOwnerId === '__signed_out__') return [];
    const db = getDb();
    const results = db
      .select()
      .from(schema.categories)
      .where(eq(schema.categories.ownerId, activeOwnerId))
      .all();
    return results.map((r) => ({
      id: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      type: r.type as CategoryType,
      isDefault: r.isDefault,
      createdAt: r.createdAt,
    }));
  },

  addCategory(category: Category) {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    db.insert(schema.categories).values({ ...category, ownerId: activeOwnerId }).run();
  },

  updateCategory(id: string, data: Partial<Category>) {
    const db = getDb();
    db.update(schema.categories)
      .set(data as any)
      .where(and(eq(schema.categories.id, id), eq(schema.categories.ownerId, activeOwnerId)))
      .run();
  },

  deleteCategory(id: string) {
    const db = getDb();
    db.delete(schema.categories)
      .where(and(eq(schema.categories.id, id), eq(schema.categories.ownerId, activeOwnerId)))
      .run();
  },

  // ─── Transactions ────────────────────────────────────────────────────
  getTransactions(): Transaction[] {
    if (activeOwnerId === '__signed_out__') return [];
    const db = getDb();
    const results = db
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.ownerId, activeOwnerId))
      .orderBy(desc(schema.transactions.date))
      .all();
    return results.map((r) => ({
      id: r.id,
      type: r.type as TransactionType,
      amount: r.amount,
      categoryId: r.categoryId,
      accountId: r.accountId,
      toAccountId: r.toAccountId,
      note: r.note,
      date: r.date,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  },

  addTransaction(transaction: Transaction) {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    db.insert(schema.transactions).values({ ...transaction, ownerId: activeOwnerId }).run();
  },

  updateTransaction(id: string, data: Partial<Transaction>) {
    const db = getDb();
    db.update(schema.transactions)
      .set(data as any)
      .where(and(eq(schema.transactions.id, id), eq(schema.transactions.ownerId, activeOwnerId)))
      .run();
  },

  deleteTransaction(id: string) {
    const db = getDb();
    // Cascade-delete linked split expenses & participants idempotently
    this.deleteSplitByTransactionId(id);
    db.delete(schema.transactions)
      .where(and(eq(schema.transactions.id, id), eq(schema.transactions.ownerId, activeOwnerId)))
      .run();
  },

  // ─── Friends ─────────────────────────────────────────────────────────
  getFriends(): Friend[] {
    if (activeOwnerId === '__signed_out__') return [];
    const db = getDb();
    const results = db
      .select()
      .from(schema.friends)
      .where(eq(schema.friends.ownerId, activeOwnerId))
      .all();
    return results.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      avatarColor: r.avatarColor,
      createdAt: r.createdAt,
    }));
  },

  addFriend(friend: Friend) {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    db.insert(schema.friends).values({ ...friend, ownerId: activeOwnerId }).run();
  },

  updateFriend(id: string, data: Partial<Friend>) {
    const db = getDb();
    db.update(schema.friends)
      .set(data as any)
      .where(and(eq(schema.friends.id, id), eq(schema.friends.ownerId, activeOwnerId)))
      .run();

    if (data.name) {
      db.update(schema.splitParticipants)
        .set({ name: data.name })
        .where(
          and(
            eq(schema.splitParticipants.friendId, id),
            eq(schema.splitParticipants.ownerId, activeOwnerId)
          )
        )
        .run();
    }
  },

  deleteFriend(id: string) {
    const db = getDb();
    db.delete(schema.friends)
      .where(and(eq(schema.friends.id, id), eq(schema.friends.ownerId, activeOwnerId)))
      .run();
  },

  // ─── Split Expenses ──────────────────────────────────────────────────
  getSplitExpenses(): SplitExpense[] {
    if (activeOwnerId === '__signed_out__') return [];
    const db = getDb();
    const splits = db
      .select()
      .from(schema.splitExpenses)
      .where(eq(schema.splitExpenses.ownerId, activeOwnerId))
      .all();
    const participants = db
      .select()
      .from(schema.splitParticipants)
      .where(eq(schema.splitParticipants.ownerId, activeOwnerId))
      .all();

    return splits.map((s) => ({
      id: s.id,
      transactionId: s.transactionId,
      totalAmount: s.totalAmount,
      splitMethod: s.splitMethod as SplitMethod,
      status: s.status as SplitStatus,
      paidByType: (s.paidByType || 'me') as any,
      paidByFriendId: s.paidByFriendId,
      createdAt: s.createdAt,
      participants: participants
        .filter((p) => p.splitExpenseId === s.id)
        .map((p) => ({
          id: p.id,
          splitExpenseId: p.splitExpenseId,
          friendId: p.friendId,
          name: p.name,
          amount: p.amount,
          isPaid: p.isPaid,
          settledAt: p.settledAt,
        })),
    }));
  },

  addSplitExpense(
    split: Omit<SplitExpense, 'participants'>,
    participants: SplitParticipant[]
  ) {
    if (activeOwnerId === '__signed_out__') return;
    const db = getDb();
    db.insert(schema.splitExpenses)
      .values({ ...split, ownerId: activeOwnerId })
      .run();
    for (const p of participants) {
      db.insert(schema.splitParticipants)
        .values({ ...p, ownerId: activeOwnerId })
        .run();
    }
  },

  updateSplitExpense(
    id: string,
    data: Partial<Omit<SplitExpense, 'participants'>>,
    participants?: SplitParticipant[]
  ) {
    const db = getDb();
    db.update(schema.splitExpenses)
      .set(data as any)
      .where(and(eq(schema.splitExpenses.id, id), eq(schema.splitExpenses.ownerId, activeOwnerId)))
      .run();

    if (participants) {
      db.delete(schema.splitParticipants)
        .where(
          and(
            eq(schema.splitParticipants.splitExpenseId, id),
            eq(schema.splitParticipants.ownerId, activeOwnerId)
          )
        )
        .run();
      for (const p of participants) {
        db.insert(schema.splitParticipants)
          .values({ ...p, ownerId: activeOwnerId })
          .run();
      }
    }
  },

  settleSplitParticipant(
    splitExpenseId: string,
    participantId: string,
    settledAt: string,
    newStatus: SplitStatus
  ) {
    const db = getDb();
    db.update(schema.splitParticipants)
      .set({ isPaid: true, settledAt })
      .where(
        and(
          eq(schema.splitParticipants.id, participantId),
          eq(schema.splitParticipants.ownerId, activeOwnerId)
        )
      )
      .run();

    db.update(schema.splitExpenses)
      .set({ status: newStatus })
      .where(
        and(
          eq(schema.splitExpenses.id, splitExpenseId),
          eq(schema.splitExpenses.ownerId, activeOwnerId)
        )
      )
      .run();
  },

  deleteSplitExpense(id: string) {
    const db = getDb();
    db.delete(schema.splitParticipants)
      .where(
        and(
          eq(schema.splitParticipants.splitExpenseId, id),
          eq(schema.splitParticipants.ownerId, activeOwnerId)
        )
      )
      .run();
    db.delete(schema.splitExpenses)
      .where(and(eq(schema.splitExpenses.id, id), eq(schema.splitExpenses.ownerId, activeOwnerId)))
      .run();
  },

  deleteSplitByTransactionId(transactionId: string) {
    const db = getDb();
    const linkedSplits = db
      .select({ id: schema.splitExpenses.id })
      .from(schema.splitExpenses)
      .where(
        and(
          eq(schema.splitExpenses.transactionId, transactionId),
          eq(schema.splitExpenses.ownerId, activeOwnerId)
        )
      )
      .all();

    for (const s of linkedSplits) {
      this.deleteSplitExpense(s.id);
    }
  },

  // ─── Groups ──────────────────────────────────────────────────────────
  getGroups(): Group[] {
    const db = getDb();
    const groupRows = db.select().from(schema.groups).all();
    const memberRows = db.select().from(schema.groupMembers).all();
    const inviteRows = db.select().from(schema.groupInvites).all();
    const friendRows = db.select().from(schema.friends).all();
    const friendMap = new Map(friendRows.map((f) => [f.id, f]));

    return groupRows.map((g) => {
      const activeInvite = inviteRows.find(
        (i) => i.groupId === g.id && i.isActive && (!i.expiresAt || new Date(i.expiresAt).getTime() > Date.now())
      ) || null;

      return {
        id: g.id,
        name: g.name,
        icon: g.icon,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
        activeInvite: activeInvite
          ? {
              id: activeInvite.id,
              groupId: activeInvite.groupId,
              code: activeInvite.code,
              createdBy: activeInvite.createdBy,
              createdAt: activeInvite.createdAt,
              expiresAt: activeInvite.expiresAt,
              isActive: Boolean(activeInvite.isActive),
            }
          : null,
        members: memberRows
          .filter((m) => m.groupId === g.id)
          .map((m) => ({
            id: m.id,
            groupId: m.groupId,
            friendId: m.friendId,
            userId: m.userId,
            name: m.name,
            avatarUrl: m.avatarUrl,
            role: (m.role as any) || 'member',
            createdAt: m.createdAt,
            friend: m.friendId ? friendMap.get(m.friendId) || null : null,
          })),
      };
    });
  },

  addGroup(group: Group, members: GroupMember[]) {
    const db = getDb();
    db.insert(schema.groups).values({
      id: group.id,
      name: group.name,
      icon: group.icon,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
    }).run();

    for (const m of members) {
      db.insert(schema.groupMembers).values({
        id: m.id,
        groupId: m.groupId,
        friendId: m.friendId,
        userId: m.userId || null,
        name: m.name || null,
        avatarUrl: m.avatarUrl || null,
        role: m.role || 'member',
        createdAt: m.createdAt,
      }).run();
    }
  },

  updateGroup(id: string, data: Partial<Group>) {
    const db = getDb();
    db.update(schema.groups)
      .set(data as any)
      .where(eq(schema.groups.id, id))
      .run();
  },

  deleteGroup(id: string) {
    const db = getDb();
    // Delete expense participants first
    const expenses = db
      .select({ id: schema.groupExpenses.id })
      .from(schema.groupExpenses)
      .where(eq(schema.groupExpenses.groupId, id))
      .all();

    for (const exp of expenses) {
      db.delete(schema.groupExpenseParticipants)
        .where(eq(schema.groupExpenseParticipants.groupExpenseId, exp.id))
        .run();
    }

    // Delete group expenses
    db.delete(schema.groupExpenses).where(eq(schema.groupExpenses.groupId, id)).run();

    // Delete settlements
    db.delete(schema.groupSettlements).where(eq(schema.groupSettlements.groupId, id)).run();

    // Delete invites
    db.delete(schema.groupInvites).where(eq(schema.groupInvites.groupId, id)).run();

    // Delete members
    db.delete(schema.groupMembers).where(eq(schema.groupMembers.groupId, id)).run();

    // Delete group
    db.delete(schema.groups).where(eq(schema.groups.id, id)).run();
  },

  addGroupMember(member: GroupMember) {
    const db = getDb();
    const existingMembers = db
      .select()
      .from(schema.groupMembers)
      .where(eq(schema.groupMembers.groupId, member.groupId))
      .all();

    const duplicate = existingMembers.find(
      (m) =>
        m.id === member.id ||
        (member.userId && m.userId === member.userId) ||
        (member.friendId && m.friendId === member.friendId)
    );

    if (duplicate) {
      db.update(schema.groupMembers)
        .set({
          name: member.name || duplicate.name,
          avatarUrl: member.avatarUrl || duplicate.avatarUrl,
          role: member.role || duplicate.role || 'member',
          userId: member.userId || duplicate.userId,
          friendId: member.friendId ?? duplicate.friendId,
        })
        .where(eq(schema.groupMembers.id, duplicate.id))
        .run();
      return;
    }

    db.insert(schema.groupMembers).values({
      id: member.id,
      groupId: member.groupId,
      friendId: member.friendId,
      userId: member.userId || null,
      name: member.name || null,
      avatarUrl: member.avatarUrl || null,
      role: member.role || 'member',
      createdAt: member.createdAt,
    }).run();
  },

  removeGroupMember(groupId: string, friendId: string | null) {
    const db = getDb();
    const allMembers = db
      .select()
      .from(schema.groupMembers)
      .where(eq(schema.groupMembers.groupId, groupId))
      .all();

    const target = allMembers.find((m) => m.friendId === friendId);
    if (target) {
      db.delete(schema.groupMembers)
        .where(eq(schema.groupMembers.id, target.id))
        .run();
    }
  },

  getGroupMembers(groupId: string): GroupMember[] {
    const db = getDb();
    const memberRows = db
      .select()
      .from(schema.groupMembers)
      .where(eq(schema.groupMembers.groupId, groupId))
      .all();
    const friendRows = db.select().from(schema.friends).all();
    const friendMap = new Map(friendRows.map((f) => [f.id, f]));

    return memberRows.map((m) => ({
      id: m.id,
      groupId: m.groupId,
      friendId: m.friendId,
      userId: m.userId,
      name: m.name,
      avatarUrl: m.avatarUrl,
      role: (m.role as any) || 'member',
      createdAt: m.createdAt,
      friend: m.friendId ? friendMap.get(m.friendId) || null : null,
    }));
  },

  joinGroup(groupId: string, member: GroupMember, groupToInsert?: Group): { success: boolean; message?: string } {
    const db = getDb();
    let grp = db.select().from(schema.groups).where(eq(schema.groups.id, groupId)).get();
    if (!grp) {
      if (groupToInsert) {
        db.insert(schema.groups).values({
          id: groupToInsert.id,
          name: groupToInsert.name,
          icon: groupToInsert.icon || '🏖',
          createdAt: groupToInsert.createdAt,
          updatedAt: groupToInsert.updatedAt,
        }).run();
        grp = db.select().from(schema.groups).where(eq(schema.groups.id, groupId)).get();

        if (groupToInsert.members && groupToInsert.members.length > 0) {
          for (const m of groupToInsert.members) {
            try {
              db.insert(schema.groupMembers).values({
                id: m.id,
                groupId: m.groupId,
                friendId: m.friendId || null,
                userId: m.userId || null,
                name: m.name || null,
                avatarUrl: m.avatarUrl || null,
                role: m.role || 'member',
                createdAt: m.createdAt,
              }).run();
            } catch (e) {
              // Ignore if already inserted
            }
          }
        }
      } else {
        return { success: false, message: 'This group is no longer available.' };
      }
    }

    const existingMembers = db
      .select()
      .from(schema.groupMembers)
      .where(eq(schema.groupMembers.groupId, groupId))
      .all();

    const isAlreadyMember = existingMembers.some(
      (m) =>
        Boolean(member.userId && m.userId && m.userId === member.userId) ||
        Boolean(member.id && m.id === member.id)
    );

    if (isAlreadyMember) {
      return { success: false, message: "You're already a member of this group." };
    }

    db.insert(schema.groupMembers).values({
      id: member.id,
      groupId: member.groupId,
      friendId: member.friendId,
      userId: member.userId || null,
      name: member.name || null,
      avatarUrl: member.avatarUrl || null,
      role: member.role || 'member',
      createdAt: member.createdAt,
    }).run();

    const verified = db
      .select()
      .from(schema.groupMembers)
      .where(eq(schema.groupMembers.id, member.id))
      .get();

    if (!verified) {
      return { success: false, message: 'Database failed to verify membership.' };
    }

    return { success: true };
  },

  // ─── Group Invites ─────────────────────────────────────────────────────
  upsertGroupInvite(invite: GroupInvite): GroupInvite {
    const db = getDb();
    const normalizedCode = invite.code.trim().toUpperCase();

    // 1. Check if a row with this code already exists
    const existingByCode = db
      .select()
      .from(schema.groupInvites)
      .where(eq(schema.groupInvites.code, normalizedCode))
      .get();

    if (existingByCode) {
      // Conflict detection: if the code is already associated with a different group, do not silently reassign it
      if (existingByCode.groupId !== invite.groupId) {
        throw new Error(
          `[REPOSITORY] Invite code conflict: code "${normalizedCode}" is already associated with group "${existingByCode.groupId}" (cannot reassign to group "${invite.groupId}")`
        );
      }

      // Same group: update or reuse that row rather than inserting a duplicate
      // If marked active, deactivate other active invites for this group to maintain 1 active invite per group
      if (invite.isActive) {
        db.update(schema.groupInvites)
          .set({ isActive: false })
          .where(
            and(
              eq(schema.groupInvites.groupId, invite.groupId),
              eq(schema.groupInvites.isActive, true)
            )
          )
          .run();
      }

      // Preserve existing row's primary key (id) and createdAt, update mutable fields
      db.update(schema.groupInvites)
        .set({
          isActive: Boolean(invite.isActive),
          expiresAt: invite.expiresAt || null,
          createdBy: invite.createdBy || existingByCode.createdBy,
        })
        .where(eq(schema.groupInvites.id, existingByCode.id))
        .run();

      // If a redundant placeholder row exists with id === invite.id (and id !== existingByCode.id), remove duplicate
      if (invite.id && invite.id !== existingByCode.id) {
        try {
          db.delete(schema.groupInvites)
            .where(eq(schema.groupInvites.id, invite.id))
            .run();
        } catch (_) {}
      }

      return {
        id: existingByCode.id,
        groupId: existingByCode.groupId,
        code: normalizedCode,
        createdBy: invite.createdBy || existingByCode.createdBy,
        createdAt: existingByCode.createdAt,
        expiresAt: invite.expiresAt || null,
        isActive: Boolean(invite.isActive),
      };
    }

    // 2. Check if a row with this id already exists (e.g. invite code was regenerated)
    const existingById = db
      .select()
      .from(schema.groupInvites)
      .where(eq(schema.groupInvites.id, invite.id))
      .get();

    if (existingById) {
      if (existingById.groupId !== invite.groupId) {
        throw new Error(
          `[REPOSITORY] Invite id conflict: invite id "${invite.id}" belongs to group "${existingById.groupId}" (cannot reassign to group "${invite.groupId}")`
        );
      }

      if (invite.isActive) {
        db.update(schema.groupInvites)
          .set({ isActive: false })
          .where(
            and(
              eq(schema.groupInvites.groupId, invite.groupId),
              eq(schema.groupInvites.isActive, true)
            )
          )
          .run();
      }

      db.update(schema.groupInvites)
        .set({
          code: normalizedCode,
          isActive: Boolean(invite.isActive),
          expiresAt: invite.expiresAt || null,
          createdBy: invite.createdBy || existingById.createdBy,
        })
        .where(eq(schema.groupInvites.id, existingById.id))
        .run();

      return {
        id: existingById.id,
        groupId: existingById.groupId,
        code: normalizedCode,
        createdBy: invite.createdBy || existingById.createdBy,
        createdAt: existingById.createdAt,
        expiresAt: invite.expiresAt || null,
        isActive: Boolean(invite.isActive),
      };
    }

    // 3. Brand new invite: deactivate existing active invites for this group if this invite is active
    if (invite.isActive) {
      db.update(schema.groupInvites)
        .set({ isActive: false })
        .where(
          and(
            eq(schema.groupInvites.groupId, invite.groupId),
            eq(schema.groupInvites.isActive, true)
          )
        )
        .run();
    }

    try {
      db.insert(schema.groupInvites).values({
        id: invite.id,
        groupId: invite.groupId,
        code: normalizedCode,
        createdBy: invite.createdBy,
        createdAt: invite.createdAt || new Date().toISOString(),
        expiresAt: invite.expiresAt || null,
        isActive: Boolean(invite.isActive),
      }).run();
    } catch (insertErr: any) {
      // Concurrency race guard: if another thread inserted the same code simultaneously
      const fallbackRow = db
        .select()
        .from(schema.groupInvites)
        .where(eq(schema.groupInvites.code, normalizedCode))
        .get();

      if (fallbackRow) {
        if (fallbackRow.groupId !== invite.groupId) {
          throw new Error(
            `[REPOSITORY] Invite code conflict: code "${normalizedCode}" belongs to group "${fallbackRow.groupId}"`
          );
        }
        db.update(schema.groupInvites)
          .set({
            isActive: Boolean(invite.isActive),
            expiresAt: invite.expiresAt || null,
          })
          .where(eq(schema.groupInvites.id, fallbackRow.id))
          .run();

        return {
          id: fallbackRow.id,
          groupId: fallbackRow.groupId,
          code: normalizedCode,
          createdBy: invite.createdBy || fallbackRow.createdBy,
          createdAt: fallbackRow.createdAt,
          expiresAt: invite.expiresAt || null,
          isActive: Boolean(invite.isActive),
        };
      }
      throw insertErr;
    }

    return {
      id: invite.id,
      groupId: invite.groupId,
      code: normalizedCode,
      createdBy: invite.createdBy,
      createdAt: invite.createdAt || new Date().toISOString(),
      expiresAt: invite.expiresAt || null,
      isActive: Boolean(invite.isActive),
    };
  },

  createGroupInvite(invite: GroupInvite): GroupInvite {
    return this.upsertGroupInvite(invite);
  },

  getInviteByCode(code: string): GroupInvite | null {
    const db = getDb();
    const upperCode = code.trim().toUpperCase();
    const row = db
      .select()
      .from(schema.groupInvites)
      .where(eq(schema.groupInvites.code, upperCode))
      .get();

    if (!row) return null;
    return {
      id: row.id,
      groupId: row.groupId,
      code: row.code,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      isActive: Boolean(row.isActive),
    };
  },

  getInvitesByGroupId(groupId: string): GroupInvite[] {
    const db = getDb();
    const rows = db
      .select()
      .from(schema.groupInvites)
      .where(eq(schema.groupInvites.groupId, groupId))
      .all();

    return rows.map((r) => ({
      id: r.id,
      groupId: r.groupId,
      code: r.code,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      isActive: Boolean(r.isActive),
    }));
  },

  getActiveInviteByGroupId(groupId: string): GroupInvite | null {
    const db = getDb();
    const rows = db
      .select()
      .from(schema.groupInvites)
      .where(and(eq(schema.groupInvites.groupId, groupId), eq(schema.groupInvites.isActive, true)))
      .all();

    const activeRows = rows.filter((r) => {
      if (!r.isActive) return false;
      if (r.expiresAt && new Date(r.expiresAt).getTime() < Date.now()) return false;
      return true;
    });

    if (activeRows.length === 0) return null;
    activeRows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const active = activeRows[0];

    return {
      id: active.id,
      groupId: active.groupId,
      code: active.code,
      createdBy: active.createdBy,
      createdAt: active.createdAt,
      expiresAt: active.expiresAt,
      isActive: Boolean(active.isActive),
    };
  },

  revokeGroupInvite(inviteId: string) {
    const db = getDb();
    db.update(schema.groupInvites)
      .set({ isActive: false })
      .where(eq(schema.groupInvites.id, inviteId))
      .run();
  },

  // ─── Group Expenses ──────────────────────────────────────────────────
  getGroupExpenses(groupId?: string): GroupExpense[] {
    const db = getDb();
    const query = groupId
      ? db.select().from(schema.groupExpenses).where(eq(schema.groupExpenses.groupId, groupId)).orderBy(desc(schema.groupExpenses.date))
      : db.select().from(schema.groupExpenses).orderBy(desc(schema.groupExpenses.date));
    const expenseRows = query.all();

    const participantRows = db.select().from(schema.groupExpenseParticipants).all();
    const friendRows = db.select().from(schema.friends).all();
    const friendMap = new Map(friendRows.map((f) => [f.id, f]));

    return expenseRows.map((e) => ({
      id: e.id,
      groupId: e.groupId,
      description: e.description,
      amount: e.amount,
      paidByFriendId: e.paidByFriendId,
      paidByMemberId: e.paidByMemberId ?? null,
      paidByUserId: e.paidByUserId ?? null,
      date: e.date,
      splitMethod: (e.splitMethod as any) || 'equal',
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      paidByFriend: e.paidByFriendId ? friendMap.get(e.paidByFriendId) || null : null,
      participants: participantRows
        .filter((p) => p.groupExpenseId === e.id)
        .map((p) => ({
          id: p.id,
          groupExpenseId: p.groupExpenseId,
          friendId: p.friendId,
          memberId: p.memberId ?? null,
          userId: p.userId ?? null,
          shareAmount: p.shareAmount,
          friend: p.friendId ? friendMap.get(p.friendId) || null : null,
        })),
    }));
  },

  addGroupExpense(
    expense: Omit<GroupExpense, 'participants'>,
    participants: GroupExpenseParticipant[]
  ) {
    const db = getDb();
    db.insert(schema.groupExpenses).values({
      id: expense.id,
      groupId: expense.groupId,
      description: expense.description,
      amount: expense.amount,
      paidByFriendId: expense.paidByFriendId,
      paidByMemberId: expense.paidByMemberId ?? null,
      paidByUserId: expense.paidByUserId ?? null,
      date: expense.date,
      splitMethod: expense.splitMethod,
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
    }).run();

    for (const p of participants) {
      db.insert(schema.groupExpenseParticipants).values({
        id: p.id,
        groupExpenseId: p.groupExpenseId,
        friendId: p.friendId,
        memberId: p.memberId ?? null,
        userId: p.userId ?? null,
        shareAmount: p.shareAmount,
      }).run();
    }
  },

  updateGroupExpense(
    id: string,
    data: Partial<Omit<GroupExpense, 'participants'>>,
    participants?: GroupExpenseParticipant[]
  ) {
    const db = getDb();
    db.update(schema.groupExpenses)
      .set(data as any)
      .where(eq(schema.groupExpenses.id, id))
      .run();

    if (participants) {
      db.delete(schema.groupExpenseParticipants)
        .where(eq(schema.groupExpenseParticipants.groupExpenseId, id))
        .run();

      for (const p of participants) {
        db.insert(schema.groupExpenseParticipants).values({
          id: p.id,
          groupExpenseId: p.groupExpenseId,
          friendId: p.friendId,
          memberId: p.memberId ?? null,
          userId: p.userId ?? null,
          shareAmount: p.shareAmount,
        }).run();
      }
    }
  },

  deleteGroupExpense(id: string) {
    const db = getDb();
    db.delete(schema.groupExpenseParticipants)
      .where(eq(schema.groupExpenseParticipants.groupExpenseId, id))
      .run();
    db.delete(schema.groupExpenses)
      .where(eq(schema.groupExpenses.id, id))
      .run();
  },

  // ─── Group Settlements ───────────────────────────────────────────────
  getGroupSettlements(groupId?: string): GroupSettlement[] {
    const db = getDb();
    const query = groupId
      ? db.select().from(schema.groupSettlements).where(eq(schema.groupSettlements.groupId, groupId)).orderBy(desc(schema.groupSettlements.date))
      : db.select().from(schema.groupSettlements).orderBy(desc(schema.groupSettlements.date));
    const settlementRows = query.all();

    const friendRows = db.select().from(schema.friends).all();
    const friendMap = new Map(friendRows.map((f) => [f.id, f]));

    return settlementRows.map((s) => ({
      id: s.id,
      groupId: s.groupId,
      fromFriendId: s.fromFriendId,
      fromMemberId: s.fromMemberId ?? null,
      fromUserId: s.fromUserId ?? null,
      toFriendId: s.toFriendId,
      toMemberId: s.toMemberId ?? null,
      toUserId: s.toUserId ?? null,
      amount: s.amount,
      date: s.date,
      createdAt: s.createdAt,
      fromFriend: s.fromFriendId ? friendMap.get(s.fromFriendId) || null : null,
      toFriend: s.toFriendId ? friendMap.get(s.toFriendId) || null : null,
    }));
  },

  addGroupSettlement(settlement: GroupSettlement) {
    const db = getDb();
    db.insert(schema.groupSettlements).values({
      id: settlement.id,
      groupId: settlement.groupId,
      fromFriendId: settlement.fromFriendId,
      fromMemberId: settlement.fromMemberId ?? null,
      fromUserId: settlement.fromUserId ?? null,
      toFriendId: settlement.toFriendId,
      toMemberId: settlement.toMemberId ?? null,
      toUserId: settlement.toUserId ?? null,
      amount: settlement.amount,
      date: settlement.date,
      createdAt: settlement.createdAt,
    }).run();
  },

  deleteGroupSettlement(id: string) {
    const db = getDb();
    db.delete(schema.groupSettlements)
      .where(eq(schema.groupSettlements.id, id))
      .run();
  },

  upsertGroup(group: Group) {
    const db = getDb();
    const existing = db.select().from(schema.groups).where(eq(schema.groups.id, group.id)).all();
    if (existing.length > 0) {
      db.update(schema.groups)
        .set({
          name: group.name,
          icon: group.icon,
          updatedAt: group.updatedAt,
        })
        .where(eq(schema.groups.id, group.id))
        .run();
    } else {
      db.insert(schema.groups)
        .values({
          id: group.id,
          name: group.name,
          icon: group.icon,
          createdAt: group.createdAt,
          updatedAt: group.updatedAt,
        })
        .run();
    }
  },

  upsertGroupMember(member: GroupMember) {
    const db = getDb();
    const byId = db.select().from(schema.groupMembers).where(eq(schema.groupMembers.id, member.id)).all();
    const byUser =
      byId.length === 0 && member.userId
        ? db
            .select()
            .from(schema.groupMembers)
            .where(
              and(
                eq(schema.groupMembers.groupId, member.groupId),
                eq(schema.groupMembers.userId, member.userId)
              )
            )
            .all()
        : [];
    const existing = byId.length > 0 ? byId : byUser;

    if (existing.length > 0) {
      db.update(schema.groupMembers)
        .set({
          name: member.name ?? existing[0].name,
          avatarUrl: member.avatarUrl ?? existing[0].avatarUrl,
          role: member.role || existing[0].role || 'member',
          userId: member.userId ?? existing[0].userId,
          friendId: member.friendId ?? existing[0].friendId,
        })
        .where(eq(schema.groupMembers.id, existing[0].id))
        .run();
    } else {
      db.insert(schema.groupMembers)
        .values({
          id: member.id,
          groupId: member.groupId,
          friendId: member.friendId || null,
          userId: member.userId || null,
          name: member.name || null,
          avatarUrl: member.avatarUrl || null,
          role: member.role || 'member',
          createdAt: member.createdAt,
        })
        .run();
    }
  },

  upsertGroupExpense(
    expense: Omit<GroupExpense, 'participants'>,
    participants: GroupExpenseParticipant[]
  ) {
    const db = getDb();
    const existing = db.select().from(schema.groupExpenses).where(eq(schema.groupExpenses.id, expense.id)).all();
    if (existing.length > 0) {
      this.updateGroupExpense(expense.id, expense, participants);
    } else {
      this.addGroupExpense(expense, participants);
    }
  },

  upsertGroupSettlement(settlement: GroupSettlement) {
    const db = getDb();
    const existing = db.select().from(schema.groupSettlements).where(eq(schema.groupSettlements.id, settlement.id)).all();
    if (existing.length > 0) {
      db.update(schema.groupSettlements)
        .set({
          fromFriendId: settlement.fromFriendId,
          fromMemberId: settlement.fromMemberId ?? null,
          fromUserId: settlement.fromUserId ?? null,
          toFriendId: settlement.toFriendId,
          toMemberId: settlement.toMemberId ?? null,
          toUserId: settlement.toUserId ?? null,
          amount: settlement.amount,
          date: settlement.date,
        })
        .where(eq(schema.groupSettlements.id, settlement.id))
        .run();
    } else {
      this.addGroupSettlement(settlement);
    }
  },


  // ─── Settings ────────────────────────────────────────────────────────
  getSetting(key: string): string | null {
    const db = getDb();
    const resolvedKey = scopedSettingKey(key);
    const res = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, resolvedKey)).all();
    return res.length > 0 ? res[0].value : null;
  },

  setSetting(key: string, value: string): void {
    if (activeOwnerId === '__signed_out__' && key !== 'themeMode' && key !== 'legacy_owner_claimed') {
      return;
    }
    const db = getDb();
    const resolvedKey = scopedSettingKey(key);
    const existing = db.select().from(schema.appSettings).where(eq(schema.appSettings.key, resolvedKey)).all();
    if (existing.length > 0) {
      db.update(schema.appSettings).set({ value }).where(eq(schema.appSettings.key, resolvedKey)).run();
    } else {
      db.insert(schema.appSettings).values({ key: resolvedKey, value }).run();
    }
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
    const db = getDb();
    db.delete(schema.groupExpenseParticipants).run();
    db.delete(schema.groupExpenses).run();
    db.delete(schema.groupSettlements).run();
    db.delete(schema.groupInvites).run();
    db.delete(schema.groupMembers).run();
    db.delete(schema.groups).run();
  },

  clearUserProfileSettings() {
    const db = getDb();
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
      db.delete(schema.appSettings)
        .where(eq(schema.appSettings.key, scopedSettingKey(key)))
        .run();
    }
  },
};

