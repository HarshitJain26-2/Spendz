import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, FileText } from 'lucide-react-native';
import { useTheme } from '@/hooks/useTheme';
import { Card } from '@/components/ui/Card';
import { typography } from '@/theme/typography';
import { spacing } from '@/theme/spacing';

export default function TermsOfServiceScreen() {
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
          Terms of Service
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <Card padding="lg" style={styles.card}>
          <View style={styles.banner}>
            <FileText size={22} color={colors.accent} />
            <Text style={[styles.updatedText, { color: colors.textSecondary }]}>
              Effective Date: [OWNER ACTION REQUIRED: Insert Effective Date]
            </Text>
          </View>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            1. Use of Spendz
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Spendz is a personal expense tracking and shared bill-splitting tool. Spendz does not execute financial transfers, connect to bank accounts, or provide financial, tax, or legal advice.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            2. User Responsibilities
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            You are responsible for maintaining the confidentiality of your account credentials and for the accuracy of expenses and settlements you record. Only share group invite codes with people you intend to collaborate with.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            3. Service Availability & Data
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Personal records are stored locally on your device; clearing app data or uninstalling the app removes local-only data. Shared group features depend on network connectivity and Supabase cloud availability.
          </Text>

          <Text style={[styles.heading, { color: colors.textPrimary }]}>
            4. Contact & Hosted Terms
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Publisher: [OWNER ACTION REQUIRED: Legal Name / Entity]{'\n'}
            Contact Email: [OWNER ACTION REQUIRED: support@yourdomain.com]{'\n'}
            Hosted Terms URL: [OWNER ACTION REQUIRED: https://yourdomain.com/terms]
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
