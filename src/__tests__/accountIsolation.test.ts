import { describe, it, expect, beforeEach } from 'vitest';
import { repository } from '@/database/repository.web';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
  };
}

describe('Multi-Account Data Isolation & Account Deletion (P0-1, P1-2)', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    repository.setActiveOwnerId('local');
  });

  it('isolates Account A and Account B completely across sign-out and sign-in without deleting Account A data', () => {
    // 1. Account A signs in and creates personal data
    repository.setActiveOwnerId('user_A');
    repository.seedDefaultCategories();
    repository.saveAppSettings({ hasOnboarded: true, userProfile: { id: 'user_A', name: 'Alice' } });
    repository.addAccount({
      id: 'acc_A1',
      name: 'Alice Bank',
      type: 'bank',
      balance: 25000,
      icon: 'Landmark',
      color: '#10B981',
      isDefault: true,
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    });
    repository.addTransaction({
      id: 'tx_A1',
      type: 'expense',
      amount: 500,
      categoryId: null,
      accountId: 'acc_A1',
      toAccountId: null,
      note: 'Alice secret coffee',
      date: '2026-12-01',
      createdAt: '2026-12-01',
      updatedAt: '2026-12-01',
    });
    repository.addFriend({
      id: 'fr_A1',
      name: 'Alice Friend',
      phone: null,
      avatarColor: '#FF6B6B',
      createdAt: '2026-12-01',
    });

    expect(repository.getAccounts()).toHaveLength(1);
    expect(repository.getTransactions()).toHaveLength(1);
    expect(repository.getFriends()).toHaveLength(1);
    expect(repository.getAppSettings().hasOnboarded).toBe(true);

    // 2. Account A signs out
    repository.setActiveOwnerId(null);
    expect(repository.getActiveOwnerId()).toBe('__signed_out__');
    expect(repository.getAccounts()).toHaveLength(0);
    expect(repository.getTransactions()).toHaveLength(0);
    expect(repository.getFriends()).toHaveLength(0);
    expect(repository.getAppSettings().hasOnboarded).toBe(false);

    // 3. Account B signs in on the same device
    repository.setActiveOwnerId('user_B');
    repository.claimLegacyLocalDataForUser('user_B');
    repository.seedDefaultCategories();

    expect(repository.getAccounts()).toHaveLength(0);
    expect(repository.getTransactions()).toHaveLength(0);
    expect(repository.getFriends()).toHaveLength(0);
    expect(repository.getAppSettings().hasOnboarded).toBe(false);

    // Account B creates their own account
    repository.addAccount({
      id: 'acc_B1',
      name: 'Bob Wallet',
      type: 'cash',
      balance: 1000,
      icon: 'Wallet',
      color: '#3B82F6',
      isDefault: true,
      createdAt: '2026-12-02',
      updatedAt: '2026-12-02',
    });

    // 4. Account A signs back in -> Account A's data is preserved and Bob's is hidden
    repository.setActiveOwnerId('user_A');
    const aliceAccounts = repository.getAccounts();
    expect(aliceAccounts).toHaveLength(1);
    expect(aliceAccounts[0].name).toBe('Alice Bank');
    expect(aliceAccounts[0].balance).toBe(25000);
    expect(repository.getTransactions()[0].note).toBe('Alice secret coffee');
    expect(repository.getAppSettings().hasOnboarded).toBe(true);

    // 5. Deleting Account B only clears Account B's data
    repository.clearOwnerData('user_B');
    repository.setActiveOwnerId('user_B');
    expect(repository.getAccounts()).toHaveLength(0);

    repository.setActiveOwnerId('user_A');
    expect(repository.getAccounts()).toHaveLength(1);
  });

  it('migrates legacy local data to the first authenticated user once without leaking to a second user', () => {
    repository.setActiveOwnerId('local');
    repository.addAccount({
      id: 'legacy_acc',
      name: 'Legacy Cash',
      type: 'cash',
      balance: 700,
      icon: 'Wallet',
      color: '#000',
      isDefault: true,
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    });
    repository.setSetting('hasOnboarded', 'true');

    // First user claims legacy data
    repository.setActiveOwnerId('user_1');
    repository.claimLegacyLocalDataForUser('user_1');
    expect(repository.getAccounts()).toHaveLength(1);
    expect(repository.getAccounts()[0].name).toBe('Legacy Cash');
    expect(repository.getAppSettings().hasOnboarded).toBe(true);

    // Second user does NOT claim it again
    repository.setActiveOwnerId('user_2');
    repository.claimLegacyLocalDataForUser('user_2');
    expect(repository.getAccounts()).toHaveLength(0);
    expect(repository.getAppSettings().hasOnboarded).toBe(false);
  });

  it('deduplicates group members by (groupId, userId) on upsert', () => {
    repository.upsertGroupMember({
      id: 'gm_1',
      groupId: 'grp_1',
      friendId: null,
      userId: 'user_A',
      name: 'Alice',
      role: 'owner',
      createdAt: '2026-12-01',
    });
    repository.upsertGroupMember({
      id: 'gm_remote_1',
      groupId: 'grp_1',
      friendId: null,
      userId: 'user_A',
      name: 'Alice Updated',
      role: 'owner',
      createdAt: '2026-12-01',
    });

    const members = repository.getGroupMembers('grp_1');
    expect(members).toHaveLength(1);
    expect(members[0].name).toBe('Alice Updated');
  });
});
