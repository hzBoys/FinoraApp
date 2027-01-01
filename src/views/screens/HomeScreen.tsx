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
  const { colors } = useThemeContext();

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

      {/* Quick Actions */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.btnPrimary, { backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary }]}
          onPress={onOpenAddModal}
          activeOpacity={0.85}
        >
          <Text style={styles.btnPrimaryText}>Catat Transaksi</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.btnSecondary,
            {
              backgroundColor: colors.isDark ? '#1C1C1E' : colors.mintBg,
              borderColor: colors.isDark ? colors.border : colors.mintBorder,
            },
          ]}
          onPress={onScanReceipt}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.btnSecondaryText,
              { color: colors.isDark ? colors.secondary : colors.primary },
            ]}
          >
            Pindai Struk
          </Text>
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
  btnPrimary: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: {
    fontFamily: FONT.bold,
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  btnSecondary: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryText: {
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
