import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemeContext } from '../../context/ThemeContext';
import { LAYOUT } from '../../constants/theme';
import { FONT } from '../../constants/typography';
import { AccountType, Tx } from '../../models/types';
import {
  FinancialPositionResult,
  SafeToSpendResult,
} from '../../models/financialIntelligence';
import { GoalWithProjection, GoalsSummary } from '../../models/financialGoals';
import { FinoraInsight } from '../../models/financialInsights';
import {
  AssistantCtaAction,
  FinoraAssistantState,
} from '../../models/financialAssistant';
import { FinoraAssistantCard } from '../components/cards/FinoraAssistantCard';
import { BalanceHeroCard } from '../components/cards/BalanceHeroCard';
import { BudgetProgressCard } from '../components/cards/BudgetProgressCard';
import { CashFlowCard } from '../components/cards/CashFlowCard';
import { FinancialOverviewCard } from '../components/cards/FinancialOverviewCard';
import { GoalCard } from '../components/goals/GoalCard';
import { TransactionRowItem } from '../components/transactions/TransactionRowItem';
import { getCurrentPeriodLabel } from '../../utils/date';
import { Ionicons } from '@expo/vector-icons';

/** Quick-action tints sampled from Tabi's reference; single-file, so kept local. */
const ACTION_TINTS = {
  light: {
    catat: { bg: '#CAE8D5', text: '#0F3B2B', icon: '#14382C' },
    pindai: { bg: '#FEE9C0', text: '#6B4212', icon: '#A4701F' },
  },
  dark: {
    catat: { bg: '#1A3328', text: '#9FE3BE', icon: '#9FE3BE' },
    pindai: { bg: '#2E2415', text: '#F0C27B', icon: '#F0C27B' },
  },
} as const;

type HomeScreenProps = {
  totalBalance: number;
  isBalanceLoading?: boolean;
  pillars: Record<AccountType, number>;
  accountCount?: number;
  totalIn: number;
  totalOut: number;
  totalBudget: number;
  totalUsed: number;
  totalPct: number;
  totalRemaining: number;
  categorySpendings: { key: string; label: string; budget: number; used: number; pct: number }[];
  unbudgetedUsed?: number;
  overbudgetAmount?: number;
  insights?: readonly FinoraInsight[];
  assistantState?: FinoraAssistantState;
  onPressAssistantCta?: (action: AssistantCtaAction) => void;
  recentTransactions: Tx[];
  safeToSpend?: SafeToSpendResult;
  financialPosition?: FinancialPositionResult;
  unclassifiedCount?: number;
  goals?: GoalWithProjection[];
  goalsSummary?: GoalsSummary;
  hasConstraintCollision?: boolean;
  collisionShortfall?: number;
  onPressManageGoals?: () => void;
  onPressAddGoal?: () => void;
  onPressGoalItem?: (goal: GoalWithProjection) => void;
  onPressWhySafeToSpend?: () => void;
  onPressCompleteFinancialProfile?: (step?: 1 | 2 | 3) => void;
  onPressClassifyTransactions?: () => void;
  onOpenAddModal: () => void;
  onScanReceipt: () => void;
  onOpenAutoPortfolio?: () => void;
  onDeleteTransaction?: (tx: Tx) => void;
  onClassifyTransaction?: (tx: Tx) => void;
  bottomSafeInset?: number;
};

export const HomeScreen = React.memo(function HomeScreen({
  totalBalance,
  isBalanceLoading = false,
  pillars,
  accountCount,
  totalIn,
  totalOut,
  totalBudget,
  totalUsed,
  totalPct,
  totalRemaining,
  categorySpendings,
  unbudgetedUsed = 0,
  overbudgetAmount = 0,
  insights,
  assistantState,
  onPressAssistantCta,
  recentTransactions,
  safeToSpend,
  financialPosition,
  unclassifiedCount,
  goals,
  goalsSummary,
  hasConstraintCollision = false,
  collisionShortfall = 0,
  onPressManageGoals,
  onPressAddGoal,
  onPressGoalItem,
  onPressWhySafeToSpend,
  onPressCompleteFinancialProfile,
  onPressClassifyTransactions,
  onOpenAddModal,
  onScanReceipt,
  onOpenAutoPortfolio,
  onDeleteTransaction,
  onClassifyTransaction,
  bottomSafeInset = LAYOUT.bottomSafeHeight,
}: HomeScreenProps) {
  const { colors, isDark } = useThemeContext();
  const tint = isDark ? ACTION_TINTS.dark : ACTION_TINTS.light;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        {
          paddingBottom: LAYOUT.tabHeight + bottomSafeInset + 16,
          backgroundColor: colors.surface,
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Hero Balance Card */}
      <BalanceHeroCard
        totalBalance={totalBalance}
        isLoading={isBalanceLoading}
        pillars={pillars}
        accountCount={accountCount}
        onPressManagePortfolio={onOpenAutoPortfolio}
      />

      {/* Quick Actions — two sibling pastel buttons, each with an icon */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: tint.catat.bg }]}
          onPress={onOpenAddModal}
          activeOpacity={0.85}
        >
          <Ionicons name="add-circle-outline" size={18} color={tint.catat.icon} />
          <Text style={[styles.actionBtnText, { color: tint.catat.text }]}>Catat Transaksi</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: tint.pindai.bg }]}
          onPress={onScanReceipt}
          activeOpacity={0.85}
        >
          <Ionicons name="scan-outline" size={18} color={tint.pindai.icon} />
          <Text style={[styles.actionBtnText, { color: tint.pindai.text }]}>Pindai Struk</Text>
        </TouchableOpacity>
      </View>

      {/* Financial Intelligence: Safe-to-Spend Overview */}
      {safeToSpend && financialPosition && (
        <FinancialOverviewCard
          safeToSpend={safeToSpend}
          financialPosition={financialPosition}
          unclassifiedCount={unclassifiedCount ?? 0}
          onPressWhy={onPressWhySafeToSpend ?? (() => {})}
          onPressCompleteProfile={onPressCompleteFinancialProfile}
          onPressClassifyTransactions={onPressClassifyTransactions}
        />
      )}

      {/* Finora Assistant Card (Legacy 60/20/20 decommissioned from Home) */}
      {assistantState?.presentation && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
            Finora Assistant
          </Text>
          <FinoraAssistantCard
            assistantState={assistantState}
            onAction={onPressAssistantCta}
            onCompleteProfile={onPressCompleteFinancialProfile}
            onClassifyTransactions={onPressClassifyTransactions}
            onManageGoals={onPressManageGoals}
            onWhySafeToSpend={onPressWhySafeToSpend}
          />
        </>
      )}

      {/* Arus Kas Bulan Ini */}
      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
        Arus Kas{' '}
        <Text style={{ color: colors.secondary, fontFamily: FONT.bold, fontWeight: '700' }}>
          {getCurrentPeriodLabel()}
        </Text>
      </Text>
      <CashFlowCard totalIn={totalIn} totalOut={totalOut} />

      {/* Anggaran Bulanan */}
      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Anggaran Bulanan</Text>
      <BudgetProgressCard
        totalBudget={totalBudget}
        totalUsed={totalUsed}
        totalPct={totalPct}
        totalRemaining={totalRemaining}
        categorySpendings={categorySpendings}
        unbudgetedUsed={unbudgetedUsed}
        overbudgetAmount={overbudgetAmount}
      />

      {/* Financial Goals (P2) */}
      {goals && goalsSummary && (
        <GoalCard
          goals={goals}
          summary={goalsSummary}
          hasConstraintCollision={hasConstraintCollision}
          collisionShortfall={collisionShortfall}
          onPressManageGoals={onPressManageGoals ?? (() => {})}
          onPressAddGoal={onPressAddGoal ?? (() => {})}
          onPressGoalItem={onPressGoalItem}
        />
      )}

      {/* Transaksi Terbaru */}
      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Transaksi Terbaru</Text>
      <View style={[styles.whiteCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {recentTransactions.length === 0 ? (
          <View style={{ padding: 24, alignItems: 'center' }}>
            <Text style={{ fontFamily: FONT.regular, fontSize: 13, color: colors.textMuted }}>
              Belum ada transaksi tercatat.
            </Text>
          </View>
        ) : (
          recentTransactions.map((tx, i, arr) => (
            <TransactionRowItem
              key={tx.id}
              tx={tx}
              isLast={i === arr.length - 1}
              onDelete={onDeleteTransaction}
              onClassify={onClassifyTransaction}
            />
          ))
        )}
      </View>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: LAYOUT.screenGutter,
    paddingTop: 16,
    gap: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  // Both quick actions share one geometry; only the tint differs.
  actionBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  actionBtnText: {
    fontFamily: FONT.bold,
    fontWeight: '700',
    fontSize: 14,
  },
  sectionTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  whiteCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
