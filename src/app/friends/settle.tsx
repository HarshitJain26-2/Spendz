import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useFriendStore } from '@/store/friendStore';
import { useSplitStore } from '@/store/splitStore';
import { useAccountStore } from '@/store/accountStore';
import { useTransactionStore } from '@/store/transactionStore';
import { AccountPicker } from '@/components/transaction/AccountPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatCurrency } from '@/utils/currency';
import { getTodayISO } from '@/utils/date';
import { typography } from '@/theme/typography';
import { spacing, borderRadius, shadows } from '@/theme/spacing';

export default function SettleScreen() {
  const { friendId } = useLocalSearchParams<{ friendId: string }>();
  const router = useRouter();
  const { colors } = useTheme();

  const friends = useFriendStore((s) => s.friends);
  const friend = useMemo(
    () => friends.find((f) => f.id === friendId),
    [friends, friendId]
  );
  const splitExpenses = useSplitStore((s) => s.splitExpenses);
  const transactions = useTransactionStore((s) => s.transactions);
  const validTxIds = useMemo(
    () => new Set(transactions.map((t) => t.id)),
    [transactions]
  );
  const splits = useMemo(
    () =>
      splitExpenses.filter(
        (split) =>
          validTxIds.has(split.transactionId) &&
          (split.paidByFriendId === friendId ||
            split.participants?.some((p) => p.friendId === friendId))
      ),
    [splitExpenses, validTxIds, friendId]
  );
  const settleCustomAmount = useSplitStore((s) => s.settleCustomAmount);
  const accounts = useAccountStore((s) => s.accounts);
  const addTransaction = useTransactionStore((s) => s.addTransaction);

  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [applyAccountEffect, setApplyAccountEffect] = useState(true);
  const [customAmount, setCustomAmount] = useState('');
  const [hasEditedAmount, setHasEditedAmount] = useState(false);

  if (!friend) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()}>
            <ArrowLeft size={24} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <View style={styles.notFound}>
          <Text style={{ color: colors.textSecondary }}>Friend not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  // 1. Unsettled items where friend owes user
  const itemsOwedToMe: Array<{
    splitId: string;
    participantId: string;
    amount: number;
    transactionId: string;
  }> = [];

  // 2. Unsettled items where user owes friend
  const itemsIOwe: Array<{
    splitId: string;
    participantId: string;
    amount: number;
    transactionId: string;
  }> = [];

  for (const split of splits) {
    const paidByType = split.paidByType || 'me';

    if (paidByType === 'me') {
      const participant = split.participants?.find(
        (p) => p.friendId === friend.id && !p.isPaid
      );
      if (participant) {
        itemsOwedToMe.push({
          splitId: split.id,
          participantId: participant.id,
          amount: participant.amount,
          transactionId: split.transactionId,
        });
      }
    } else if (paidByType === 'friend' && split.paidByFriendId === friend.id) {
      const myParticipant = split.participants?.find(
        (p) => p.friendId === null && !p.isPaid
      );
      if (myParticipant) {
        itemsIOwe.push({
          splitId: split.id,
          participantId: myParticipant.id,
          amount: myParticipant.amount,
          transactionId: split.transactionId,
        });
      }
    }
  }

  const totalOwedToMe = itemsOwedToMe.reduce((sum, item) => sum + item.amount, 0);
  const totalIOwe = itemsIOwe.reduce((sum, item) => sum + item.amount, 0);
  const netBalance = totalOwedToMe - totalIOwe;
  const isUserOwing = netBalance < 0;
  const absNet = Math.abs(netBalance);
  const roundedAbsNet = Math.round(absNet * 100) / 100;
  const totalUnsettledCount = itemsOwedToMe.length + itemsIOwe.length;

  const displayAmountText = hasEditedAmount
    ? customAmount
    : roundedAbsNet > 0
    ? String(roundedAbsNet)
    : '';
  const parsedAmount = Math.round((parseFloat(displayAmountText) || 0) * 100) / 100;
  const isOverLimit = roundedAbsNet > 0 && parsedAmount > roundedAbsNet;
  const isValidAmount =
    roundedAbsNet === 0
      ? totalUnsettledCount > 0
      : parsedAmount > 0 && !isOverLimit;
  const effectiveAmount = roundedAbsNet === 0 ? 0 : parsedAmount;
  const remainingAfterSettle = Math.max(
    0,
    Math.round((roundedAbsNet - effectiveAmount) * 100) / 100
  );

  const amountError =
    roundedAbsNet > 0 && isOverLimit
      ? `Amount cannot exceed ${formatCurrency(roundedAbsNet)}`
      : roundedAbsNet > 0 && hasEditedAmount && displayAmountText !== '' && parsedAmount <= 0
      ? 'Enter an amount greater than ₹0'
      : null;

  const handleAmountChange = (text: string) => {
    const cleaned = text.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length > 2) return;
    if (parts[1] && parts[1].length > 2) return;
    setHasEditedAmount(true);
    setCustomAmount(cleaned);
  };

  const handleResetFullAmount = () => {
    setHasEditedAmount(false);
    setCustomAmount(roundedAbsNet > 0 ? String(roundedAbsNet) : '');
  };

  const handleSettle = () => {
    if (totalUnsettledCount === 0) {
      router.back();
      return;
    }

    if (!isValidAmount) {
      Alert.alert(
        'Invalid Amount',
        amountError || 'Please enter a valid settlement amount.'
      );
      return;
    }

    // Settle full or partial custom amount across split records
    settleCustomAmount(friend.id, effectiveAmount);

    // Handle account balance updates
    if (applyAccountEffect && accountId && effectiveAmount > 0) {
      if (isUserOwing) {
        // User is paying friend back: directly deduct from account WITHOUT creating an expense transaction
        useAccountStore.getState().updateBalance(accountId, -effectiveAmount);
      } else {
        // Friend is paying user: record incoming income transaction to reflect received funds
        addTransaction({
          type: 'income',
          amount: effectiveAmount,
          accountId,
          categoryId: null,
          note: `Settlement from ${friend.name}`,
          date: getTodayISO(),
        });
      }
    }

    const isPartial = remainingAfterSettle > 0;
    Alert.alert(
      isPartial ? 'Partial Settlement Recorded' : 'Settled!',
      isPartial
        ? `Settled ${formatCurrency(effectiveAmount)} with ${friend.name}. Remaining balance: ${formatCurrency(remainingAfterSettle)}.`
        : `Successfully settled ${formatCurrency(effectiveAmount)} with ${friend.name}.`,
      [{ text: 'OK', onPress: () => router.back() }]
    );
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          activeOpacity={0.7}
          style={styles.backButton}
        >
          <ArrowLeft size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          Settle Up
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Hero Amount Card */}
        <Card style={styles.amountCard} padding="xl">
          <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>
            {isUserOwing
              ? `You owe ${friend.name}`
              : totalUnsettledCount > 0
              ? `${friend.name} owes you`
              : 'All settled up'}
          </Text>
          <Text
            style={[
              styles.amountValue,
              { color: isUserOwing ? colors.expense : colors.income },
            ]}
          >
            {formatCurrency(absNet)}
          </Text>
          <Text style={[styles.itemCount, { color: colors.textTertiary }]}>
            {totalUnsettledCount} unsettled shared{' '}
            {totalUnsettledCount === 1 ? 'expense' : 'expenses'}
          </Text>
        </Card>

        {/* Account selector */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
            {isUserOwing ? 'PAY FROM ACCOUNT' : 'DEPOSIT TO ACCOUNT'}
          </Text>
        </View>
        <AccountPicker
          accounts={accounts}
          selectedId={accountId}
          onSelect={(a) => setAccountId(a.id)}
        />

        {/* Option toggle */}
        <TouchableOpacity
          onPress={() => setApplyAccountEffect(!applyAccountEffect)}
          style={[
            styles.toggleRow,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
            shadows.sm,
          ]}
          activeOpacity={0.7}
        >
          <View style={styles.toggleTextWrap}>
            <Text
              style={[styles.toggleTitle, { color: colors.textPrimary }]}
            >
              {isUserOwing ? 'Deduct from Account Balance' : 'Add to Account Balance'}
            </Text>
            <Text
              style={[styles.toggleDesc, { color: colors.textSecondary }]}
            >
              {isUserOwing
                ? `Deduct ${formatCurrency(absNet)} directly from your selected account`
                : `Record an incoming transaction of ${formatCurrency(absNet)}`}
            </Text>
          </View>
          <CheckCircle2
            size={22}
            color={applyAccountEffect ? colors.accent : colors.border}
          />
        </TouchableOpacity>
      </ScrollView>

      {/* Settle CTA */}
      <View style={[styles.bottom, { backgroundColor: colors.background }]}>
        <Button
          title={`Confirm Settlement (${formatCurrency(absNet)})`}
          onPress={handleSettle}
          size="lg"
          fullWidth
          disabled={totalUnsettledCount === 0}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  backButton: {
    padding: spacing.xs,
  },
  title: {
    fontFamily: typography.fontFamily.bold,
    fontSize: 20,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: 40,
    gap: spacing.lg,
  },
  amountCard: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  amountLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.fontSize.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  amountValue: {
    fontFamily: typography.fontFamily.bold,
    fontSize: typography.fontSize.hero,
  },
  itemCount: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.fontSize.small,
  },
  sectionHeader: {
    marginBottom: -spacing.sm,
  },
  sectionTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: 11,
    letterSpacing: 0.8,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
  },
  toggleTextWrap: {
    flex: 1,
    marginRight: spacing.md,
  },
  toggleTitle: {
    fontFamily: typography.fontFamily.semiBold,
    fontSize: 14,
    marginBottom: 2,
  },
  toggleDesc: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 12,
    lineHeight: 16,
  },
  bottom: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing['2xl'],
    paddingTop: spacing.sm,
  },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
