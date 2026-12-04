import { describe, it, expect } from 'vitest';

declare const require: any;
const { DatabaseSync } = require('node:sqlite');

describe('SQLite v0 -> v1 -> v2 Non-Destructive Migration (P0-1, P0-2)', () => {
  it('upgrades a legacy v0 database to v2 preserving all personal and group records with valid foreign keys', () => {
    const db = new DatabaseSync(':memory:');

    // 1. Create a representative legacy v0 schema (without owner_id, without user/member cols on group_expenses/settlements)
    db.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        balance REAL NOT NULL DEFAULT 0,
        icon TEXT NOT NULL DEFAULT 'Wallet',
        color TEXT NOT NULL DEFAULT '#3B82F6',
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        type TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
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
      CREATE TABLE friends (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT,
        avatar_color TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE split_expenses (
        id TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL REFERENCES transactions(id),
        total_amount REAL NOT NULL,
        split_method TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );
      CREATE TABLE split_participants (
        id TEXT PRIMARY KEY,
        split_expense_id TEXT NOT NULL REFERENCES split_expenses(id),
        friend_id TEXT REFERENCES friends(id),
        name TEXT NOT NULL,
        amount REAL NOT NULL,
        is_paid INTEGER NOT NULL DEFAULT 0,
        settled_at TEXT
      );
      CREATE TABLE groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '🏖',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE group_members (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES groups(id),
        friend_id TEXT REFERENCES friends(id),
        created_at TEXT NOT NULL
      );
      CREATE TABLE group_expenses (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES groups(id),
        description TEXT NOT NULL,
        amount REAL NOT NULL,
        paid_by_friend_id TEXT REFERENCES friends(id),
        date TEXT NOT NULL,
        split_method TEXT NOT NULL DEFAULT 'equal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE group_expense_participants (
        id TEXT PRIMARY KEY,
        group_expense_id TEXT NOT NULL REFERENCES group_expenses(id),
        friend_id TEXT REFERENCES friends(id),
        share_amount REAL NOT NULL
      );
      CREATE TABLE group_settlements (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES groups(id),
        from_friend_id TEXT REFERENCES friends(id),
        to_friend_id TEXT REFERENCES friends(id),
        amount REAL NOT NULL,
        date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // 2. Seed representative legacy data
    db.exec(`
      INSERT INTO accounts VALUES ('acc1', 'Cash', 'cash', 4500, 'Wallet', '#10B981', 1, '2026-10-01', '2026-10-01');
      INSERT INTO categories VALUES ('cat1', 'Food', 'Utensils', '#F59E0B', 'expense', 1, '2026-10-01');
      INSERT INTO categories VALUES ('cat2', 'Salary', 'Briefcase', '#10B981', 'income', 1, '2026-10-01');
      INSERT INTO transactions VALUES ('tx1', 'expense', 500, 'cat1', 'acc1', NULL, 'Lunch', '2026-10-02', '2026-10-02', '2026-10-02');
      INSERT INTO transactions VALUES ('tx2', 'income', 5000, 'cat2', 'acc1', NULL, 'Paycheck', '2026-10-03', '2026-10-03', '2026-10-03');
      INSERT INTO friends VALUES ('fr1', 'Rohan', '9999999999', '#3B82F6', '2026-10-01');
      INSERT INTO split_expenses VALUES ('sp1', 'tx1', 500, 'equal', 'pending', '2026-10-02');
      INSERT INTO split_participants VALUES ('spp1', 'sp1', 'fr1', 'Rohan', 250, 0, NULL);
      INSERT INTO groups VALUES ('grp1', 'Goa', '🏖', '2026-10-05', '2026-10-05');
      INSERT INTO group_members VALUES ('gm1', 'grp1', NULL, '2026-10-05');
      INSERT INTO group_members VALUES ('gm2', 'grp1', 'fr1', '2026-10-05');
      INSERT INTO group_expenses VALUES ('ge1', 'grp1', 'Hotel', 2000, NULL, '2026-10-05', 'equal', '2026-10-05', '2026-10-05');
      INSERT INTO group_expense_participants VALUES ('gep1', 'ge1', 'fr1', 1000);
      INSERT INTO group_settlements VALUES ('gs1', 'grp1', 'fr1', NULL, 500, '2026-10-06', '2026-10-06');
      INSERT INTO app_settings VALUES ('hasOnboarded', 'true');
    `);

    const safeAddColumn = (table: string, colDef: string) => {
      try {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${colDef};`);
      } catch {
        // ignore if already exists
      }
    };

    const runMigrations = () => {
      db.exec('PRAGMA foreign_keys = ON;');
      const vRow = db.prepare('PRAGMA user_version;').get() as { user_version: number };
      const currentVersion = vRow?.user_version ?? 0;

      if (currentVersion < 1) {
        safeAddColumn('split_expenses', "paid_by_type TEXT NOT NULL DEFAULT 'me'");
        safeAddColumn('split_expenses', 'paid_by_friend_id TEXT');
        safeAddColumn('group_members', 'user_id TEXT');
        safeAddColumn('group_members', 'name TEXT');
        safeAddColumn('group_members', 'avatar_url TEXT');
        safeAddColumn('group_members', "role TEXT DEFAULT 'member'");
        db.exec(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_group_members_group_user
          ON group_members(group_id, user_id) WHERE user_id IS NOT NULL;
          PRAGMA user_version = 1;
        `);
      }

      if (currentVersion < 2) {
        safeAddColumn('accounts', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn('categories', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn('transactions', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn('friends', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn('split_expenses', "owner_id TEXT NOT NULL DEFAULT 'local'");
        safeAddColumn('split_participants', "owner_id TEXT NOT NULL DEFAULT 'local'");

        safeAddColumn('group_expenses', 'paid_by_member_id TEXT');
        safeAddColumn('group_expenses', 'paid_by_user_id TEXT');
        safeAddColumn('group_expense_participants', 'member_id TEXT');
        safeAddColumn('group_expense_participants', 'user_id TEXT');
        safeAddColumn('group_settlements', 'from_member_id TEXT');
        safeAddColumn('group_settlements', 'from_user_id TEXT');
        safeAddColumn('group_settlements', 'to_member_id TEXT');
        safeAddColumn('group_settlements', 'to_user_id TEXT');

        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_accounts_owner ON accounts(owner_id);
          CREATE INDEX IF NOT EXISTS idx_categories_owner ON categories(owner_id);
          CREATE INDEX IF NOT EXISTS idx_transactions_owner ON transactions(owner_id);
          CREATE INDEX IF NOT EXISTS idx_friends_owner ON friends(owner_id);
          CREATE INDEX IF NOT EXISTS idx_split_expenses_owner ON split_expenses(owner_id);
          CREATE INDEX IF NOT EXISTS idx_split_participants_owner ON split_participants(owner_id);
          PRAGMA user_version = 2;
        `);
      }
    };

    // Run migration once and then run again to verify idempotency
    runMigrations();
    runMigrations();

    const versionAfter = db.prepare('PRAGMA user_version;').get() as { user_version: number };
    expect(versionAfter.user_version).toBe(2);

    // Verify foreign key integrity
    const fkViolations = db.prepare('PRAGMA foreign_key_check;').all();
    expect(fkViolations).toHaveLength(0);

    // Verify all legacy records survived with owner_id = 'local'
    const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get('acc1') as any;
    expect(acc.balance).toBe(4500);
    expect(acc.owner_id).toBe('local');

    const txs = db.prepare('SELECT * FROM transactions ORDER BY id').all() as any[];
    expect(txs).toHaveLength(2);
    expect(txs[0].type).toBe('expense');
    expect(txs[1].type).toBe('income');

    const split = db.prepare('SELECT * FROM split_expenses WHERE id = ?').get('sp1') as any;
    expect(split.paid_by_type).toBe('me');
    expect(split.owner_id).toBe('local');

    // Verify new group_expenses & group_settlements columns work and preserve identity
    db.prepare(
      'UPDATE group_expenses SET paid_by_member_id = ?, paid_by_user_id = ? WHERE id = ?'
    ).run('gm1', 'user_A', 'ge1');
    const ge = db.prepare('SELECT * FROM group_expenses WHERE id = ?').get('ge1') as any;
    expect(ge.paid_by_member_id).toBe('gm1');
    expect(ge.paid_by_user_id).toBe('user_A');

    db.prepare(
      'UPDATE group_settlements SET from_member_id = ?, from_user_id = ?, to_member_id = ?, to_user_id = ? WHERE id = ?'
    ).run('gm2', 'user_B', 'gm1', 'user_A', 'gs1');
    const gs = db.prepare('SELECT * FROM group_settlements WHERE id = ?').get('gs1') as any;
    expect(gs.from_user_id).toBe('user_B');
    expect(gs.to_user_id).toBe('user_A');

    db.close();
  });
});
