import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, ShieldCheck } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { Card } from '@/components/ui/Card';
import { typography } from '@/theme/typography';
import { spacing } from '@/theme/spacing';

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          activeOpacity={0.7}
          style={[
            styles.backButton,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <ArrowLeft size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
          Privacy Policy
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <Card padding="lg" style={styles.card}>
          <View style={styles.banner}>
            <ShieldCheck size={22} color={colors.accent} />
            <Text style={[styles.updatedText, { color: colors.textSecondary }]}>
              Effective Date: [OWNER ACTION REQUIRED: Insert Effective Date]
            </Text>
          </View>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            1. Data We Collect
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            • Account Information: Email address, display name, and optional phone number used for authentication and profile display.{'\n'}
            • Personal Financial Records: Accounts, balances, transactions, categories, and 1-on-1 friend splits are stored locally on your device (SQLite on Android / localStorage on Web), scoped to your account ID.{'\n'}
            • Shared Group Data: Groups, group memberships, invite codes, group expenses, and group settlements are synchronized via Supabase so group members can collaborate in real time.{'\n'}
            • Camera Permission: Used solely when you choose to scan a group invite QR code. No photos or video are stored or uploaded.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            2. How We Use & Protect Your Data
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Your authentication tokens are stored using platform-secure storage (Android Keystore via Expo SecureStore). Shared group data is protected by PostgreSQL Row Level Security (RLS) so only authorized group members can access group records.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            3. Data Retention & Account Deletion
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            You may delete your account at any time from Settings → Delete Account. Deleting your account permanently removes your authentication record, profile, and personal data. To preserve financial accuracy for other participants, shared group expense history is retained with your member display name anonymized ("Deleted User") and group ownership transferred to another member if needed.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            4. Contact & Hosted Policy
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Contact Email: [OWNER ACTION REQUIRED: support@yourdomain.com]{'\n'}
            Hosted Policy URL: [OWNER ACTION REQUIRED: https://yourdomain.com/privacy]
          </Text>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: typography.fontFamily.bold,
    fontSize: 18,
  },
  scrollContent: {
    padding: spacing.xl,
    paddingBottom: 40,
  },
  card: {
    gap: spacing.md,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  updatedText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: 12,
  },
  heading: {
    fontFamily: typography.fontFamily.bold,
    fontSize: 15,
    marginTop: spacing.xs,
  },
  body: {
    fontFamily: typography.fontFamily.regular,
    fontSize: 13,
    lineHeight: 20,
  },
});
