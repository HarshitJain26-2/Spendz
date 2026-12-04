import { sqliteTable, text, real, integer } from 'drizzle-orm/sqlite-core';

// ─── Accounts ─────────────────────────────────────────────────────────
export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  name: text('name').notNull(),
  type: text('type').notNull(), // 'cash' | 'bank' | 'wallet' | 'card' | 'custom'
  balance: real('balance').notNull().default(0),
  icon: text('icon').notNull().default('Wallet'),
  color: text('color').notNull().default('#3B82F6'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// ─── Categories ───────────────────────────────────────────────────────
export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  name: text('name').notNull(),
  icon: text('icon').notNull(),
  color: text('color').notNull(),
  type: text('type').notNull(), // 'expense' | 'income'
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

// ─── Transactions ─────────────────────────────────────────────────────
export const transactions = sqliteTable('transactions', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  type: text('type').notNull(), // 'expense' | 'income' | 'transfer'
  amount: real('amount').notNull(),
  categoryId: text('category_id').references(() => categories.id),
  accountId: text('account_id').notNull().references(() => accounts.id),
  toAccountId: text('to_account_id').references(() => accounts.id),
  note: text('note').notNull().default(''),
  date: text('date').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// ─── Friends ──────────────────────────────────────────────────────────
export const friends = sqliteTable('friends', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  name: text('name').notNull(),
  phone: text('phone'),
  avatarColor: text('avatar_color').notNull(),
  createdAt: text('created_at').notNull(),
});

// ─── Split Expenses ───────────────────────────────────────────────────
export const splitExpenses = sqliteTable('split_expenses', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  transactionId: text('transaction_id').notNull().references(() => transactions.id),
  totalAmount: real('total_amount').notNull(),
  splitMethod: text('split_method').notNull(), // 'equal' | 'custom'
  status: text('status').notNull().default('pending'), // 'pending' | 'partial' | 'settled'
  paidByType: text('paid_by_type').notNull().default('me'), // 'me' | 'friend'
  paidByFriendId: text('paid_by_friend_id').references(() => friends.id),
  createdAt: text('created_at').notNull(),
});

// ─── Split Participants ───────────────────────────────────────────────
export const splitParticipants = sqliteTable('split_participants', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().default('local'),
  splitExpenseId: text('split_expense_id').notNull().references(() => splitExpenses.id),
  friendId: text('friend_id').references(() => friends.id), // null = "you"
  name: text('name').notNull(),
  amount: real('amount').notNull(),
  isPaid: integer('is_paid', { mode: 'boolean' }).notNull().default(false),
  settledAt: text('settled_at'),
});

// ─── App Settings ──────────────────────────────────────────────────────
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// ─── Groups ────────────────────────────────────────────────────────────
export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('🏖'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// ─── Group Members ─────────────────────────────────────────────────────
export const groupMembers = sqliteTable('group_members', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().references(() => groups.id),
  friendId: text('friend_id').references(() => friends.id), // null = "You" (Me) or non-friend member
  userId: text('user_id'),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  role: text('role').default('member'),
  createdAt: text('created_at').notNull(),
});

// ─── Group Invites ─────────────────────────────────────────────────────
export const groupInvites = sqliteTable('group_invites', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().references(() => groups.id),
  code: text('code').notNull().unique(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
});

// ─── Group Expenses ────────────────────────────────────────────────────
export const groupExpenses = sqliteTable('group_expenses', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().references(() => groups.id),
  description: text('description').notNull(),
  amount: real('amount').notNull(),
  paidByFriendId: text('paid_by_friend_id').references(() => friends.id), // null = "You" (Me)
  paidByMemberId: text('paid_by_member_id'),
  paidByUserId: text('paid_by_user_id'),
  date: text('date').notNull(),
  splitMethod: text('split_method').notNull().default('equal'), // 'equal' | 'custom'
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// ─── Group Expense Participants ────────────────────────────────────────
export const groupExpenseParticipants = sqliteTable('group_expense_participants', {
  id: text('id').primaryKey(),
  groupExpenseId: text('group_expense_id').notNull().references(() => groupExpenses.id),
  friendId: text('friend_id').references(() => friends.id), // null = "You" (Me)
  memberId: text('member_id'),
  userId: text('user_id'),
  shareAmount: real('share_amount').notNull(),
});

// ─── Group Settlements ─────────────────────────────────────────────────
export const groupSettlements = sqliteTable('group_settlements', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull().references(() => groups.id),
  fromFriendId: text('from_friend_id').references(() => friends.id), // null = "You" (Me)
  fromMemberId: text('from_member_id'),
  fromUserId: text('from_user_id'),
  toFriendId: text('to_friend_id').references(() => friends.id), // null = "You" (Me)
  toMemberId: text('to_member_id'),
  toUserId: text('to_user_id'),
  amount: real('amount').notNull(),
  date: text('date').notNull(),
  createdAt: text('created_at').notNull(),
});


