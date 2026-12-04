import { describe, it, expect } from 'vitest';
import {
  calculateEqualSplit,
  validateCustomSplit,
  getUserPersonalExpense,
  calculateNetBalance,
} from '@/utils/calculations';
import type { Transaction, SplitExpense } from '@/types';

describe('Personal Finance & Split Calculations', () => {
  it('calculates equal split with exact penny distribution', () => {
    const shares = calculateEqualSplit(100, 3);
    const total = shares.reduce((a, b) => a + b, 0);
    expect(Math.round(total * 100) / 100).toBe(100);
    expect(shares).toHaveLength(3);
    expect(shares[0]).toBeCloseTo(33.34, 2);
    expect(shares[1]).toBeCloseTo(33.33, 2);
  });

  it('validates custom split sums accurately', () => {
    expect(validateCustomSplit(500, [200, 300])).toBeNull();
    const invalidMsg = validateCustomSplit(500, [200, 250]);
    expect(invalidMsg).toContain('50.00 remaining');
    expect(validateCustomSplit(500, [600, -100])).toContain('cannot be negative');
  });

  it('computes user personal expense for splits paid by me vs paid by friend', () => {
    const txMe: Transaction = {
      id: 'tx1',
      type: 'expense',
      amount: 1000,
      categoryId: 'c1',
      accountId: 'a1',
      toAccountId: null,
      note: 'Dinner',
      date: '2026-12-01',
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    };
    const splitMe: SplitExpense = {
      id: 'sp1',
      transactionId: 'tx1',
      totalAmount: 1000,
      splitMethod: 'equal',
      status: 'pending',
      paidByType: 'me',
      paidByFriendId: null,
      createdAt: '2026-12-01',
      participants: [
        { id: 'p1', splitExpenseId: 'sp1', friendId: null, name: 'You', amount: 500, isPaid: true, settledAt: null },
        { id: 'p2', splitExpenseId: 'sp1', friendId: 'f1', name: 'Alex', amount: 500, isPaid: false, settledAt: null },
      ],
    };
    expect(getUserPersonalExpense(txMe, splitMe)).toBe(500);

    const splitFriend: SplitExpense = {
      ...splitMe,
      paidByType: 'friend',
      paidByFriendId: 'f1',
      participants: [
        { id: 'p1', splitExpenseId: 'sp1', friendId: null, name: 'You', amount: 300, isPaid: false, settledAt: null },
        { id: 'p2', splitExpenseId: 'sp1', friendId: 'f1', name: 'Alex', amount: 700, isPaid: true, settledAt: null },
      ],
    };
    expect(getUserPersonalExpense(txMe, splitFriend)).toBe(300);
  });

  it('calculates bilateral net balance accurately', () => {
    expect(calculateNetBalance(1000, 200, 400, 100)).toBe(500);
    expect(calculateNetBalance(100, 500, 50, 250)).toBe(-200);
  });
});
