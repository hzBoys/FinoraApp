import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import {
  GoalType,
  GoalWithProjection,
  GoalsSummary,
} from '../../../models/financialGoals';
import { requiredMonthly } from '../../../services/financialCalculationEngine';

const GOAL_TYPE_ICONS: Record<GoalType, keyof typeof Ionicons.glyphMap> = {
  emergency_fund: 'shield-checkmark-outline',
  gadget: 'phone-portrait-outline',
  education: 'school-outline',
  travel: 'airplane-outline',
  business_capital: 'briefcase-outline',
  skill_capital: 'bulb-outline',
  investment_capital: 'trending-up-outline',
  asset_purchase: 'home-outline',
  income_target: 'cash-outline',
  custom: 'flag-outline',
};

const GOAL_TYPE_LABELS: Record<GoalType, string> = {
  emergency_fund: 'Dana Darurat',
  gadget: 'Gadget / Elektronik',
  education: 'Pendidikan',
  travel: 'Liburan / Perjalanan',
  business_capital: 'Modal Bisnis',
  skill_capital: 'Pengembangan Diri',
  investment_capital: 'Modal Investasi',
  asset_purchase: 'Aset / Properti',
  income_target: 'Target Pendapatan',
  custom: 'Target Kustom',
};

export type GoalCardProps = {
  goals: GoalWithProjection[];
  summary: GoalsSummary;
  hasConstraintCollision?: boolean;
  collisionShortfall?: number;
  onPressManageGoals: () => void;
  onPressAddGoal: () => void;
  onPressGoalItem?: (goal: GoalWithProjection) => void;
};

export const GoalCard: React.FC<GoalCardProps> = ({
  goals,
  summary,
  hasConstraintCollision = false,
  collisionShortfall = 0,
  onPressManageGoals,
  onPressAddGoal,
  onPressGoalItem,
}) => {
  const { colors, isDark } = useThemeContext();

  const activeGoals = goals.filter((g) => g.status === 'in_progress');

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="flag" size={16} color={colors.secondary} />
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              Target Finansial
            </Text>
          </View>
          <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
            {summary.activeGoalsCount} target aktif · Alokasi Rp
            {summary.totalMonthlyAllocation.toLocaleString('id-ID')}/bulan
          </Text>
        </View>

        <TouchableOpacity
          onPress={goals.length > 0 ? onPressManageGoals : onPressAddGoal}
          style={[
            styles.actionChip,
            {
              backgroundColor: isDark ? 'rgba(82, 183, 136, 0.15)' : colors.mintBg,
              borderColor: isDark ? colors.secondary : colors.mintBorder,
            },
          ]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text
            style={[
              styles.actionChipText,
              { color: isDark ? colors.secondary : colors.primary },
            ]}
          >
            {goals.length > 0 ? 'Kelola' : '+ Tambah'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Constraint Collision Alert Banner */}
      {hasConstraintCollision && collisionShortfall > 0 && (
        <View
          style={[
            styles.collisionAlert,
            {
              backgroundColor: isDark ? '#3E1F1F' : '#FFF5F5',
              borderColor: isDark ? '#7F1D1D' : '#FED7D7',
            },
          ]}
        >
          <Ionicons
            name="alert-circle-outline"
            size={18}
            color={colors.expenseText}
            style={{ marginTop: 1 }}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.collisionTitle, { color: colors.expenseText }]}>
              Komitmen Melebihi Pendapatan
            </Text>
            <Text style={[styles.collisionDesc, { color: colors.textSecondary }]}>
              Total komitmen pokok dan alokasi target bulanan melebihi pendapatan sebesar Rp
              {collisionShortfall.toLocaleString('id-ID')}. Pertimbangkan untuk menyesuaikan alokasi
              target.
            </Text>
          </View>
        </View>
      )}

      {/* Goals List or Empty State */}
      {activeGoals.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="compass-outline" size={32} color={colors.textMuted} />
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            Belum ada target keuangan aktif. Tentukan target pertamamu untuk melacak progres secara
            otomatis.
          </Text>
          <TouchableOpacity
            style={[
              styles.addBtn,
              { backgroundColor: isDark ? '#2D6A4F' : colors.primary },
            ]}
            onPress={onPressAddGoal}
            activeOpacity={0.85}
          >
            <Text style={styles.addBtnText}>Buat Target Finansial</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.goalList}>
          {activeGoals.map((goal, index) => {
            const isLast = index === activeGoals.length - 1;
            const iconName = GOAL_TYPE_ICONS[goal.goal_type] || 'flag-outline';
            const progress = goal.current_progress;
            const target = goal.target_amount;
            const pct = goal.progress_percentage;

            let badgeText = 'Tepat Waktu';
            let badgeBg = isDark ? 'rgba(82, 183, 136, 0.15)' : colors.mintBg;
            let badgeColor = isDark ? colors.secondary : colors.primary;

            if (goal.is_target_met) {
              badgeText = 'Target Tercapai';
              badgeBg = isDark ? 'rgba(82, 183, 136, 0.25)' : '#D1FAE5';
              badgeColor = '#065F46';
            } else if (goal.deadline_status === 'DELAYED') {
              badgeText = 'Terlambat';
              badgeBg = isDark ? 'rgba(217, 119, 6, 0.15)' : '#FEF3C7';
              badgeColor = colors.warningText ?? '#D97706';
            } else if (goal.deadline_status === 'NO_DEADLINE') {
              badgeText = 'Tanpa Batas';
              badgeBg = isDark ? '#242426' : colors.surface;
              badgeColor = colors.textSecondary;
            }

            return (
              <TouchableOpacity
                key={goal.id}
                style={[
                  styles.goalItem,
                  !isLast && { borderBottomColor: colors.border, borderBottomWidth: 1 },
                ]}
                onPress={() => onPressGoalItem && onPressGoalItem(goal)}
                activeOpacity={onPressGoalItem ? 0.7 : 1}
              >
                <View style={styles.goalTopRow}>
                  <View style={styles.iconAndName}>
                    <View
                      style={[
                        styles.iconWrap,
                        {
                          backgroundColor: isDark ? '#242426' : colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Ionicons name={iconName} size={16} color={colors.secondary} />
                    </View>
                    <View style={{ flex: 1, paddingRight: 6 }}>
                      <Text
                        style={[styles.goalName, { color: colors.textPrimary }]}
                        numberOfLines={1}
                      >
                        {goal.name}
                      </Text>
                      <Text style={[styles.goalTypeLabel, { color: colors.textMuted }]}>
                        {GOAL_TYPE_LABELS[goal.goal_type] || 'Target'} · Rp
                        {goal.monthly_allocation.toLocaleString('id-ID')}/bln
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                    <Text style={[styles.badgeText, { color: badgeColor }]}>{badgeText}</Text>
                  </View>
                </View>

                {/* Progress bar */}
                <View
                  style={[
                    styles.progressBarTrack,
                    { backgroundColor: isDark ? '#2C2C2E' : colors.border },
                  ]}
                >
                  <View
                    style={[
                      styles.progressBarFill,
                      {
                        width: `${Math.min(pct, 100)}%`,
                        backgroundColor: goal.is_target_met ? '#10B981' : colors.secondary,
                      },
                    ]}
                  />
                </View>

                {/* Progress numbers & projection note */}
                <View style={styles.progressDetailRow}>
                  <Text style={[styles.progressNumbers, { color: colors.textSecondary }]}>
                    Rp{progress.toLocaleString('id-ID')} / Rp{target.toLocaleString('id-ID')} (
                    {pct}%)
                  </Text>
                  <Text style={[styles.projectionNote, { color: colors.textMuted }]}>
                    {goal.is_target_met
                      ? 'Selesai'
                      : goal.months_until_deadline !== null
                      ? // Deadline set: show the time left and the pace it demands.
                        `${goal.months_until_deadline} bulan lagi · Rp${requiredMonthly(
                          goal.remaining_target,
                          goal.months_until_deadline
                        ).toLocaleString('id-ID')}/bln`
                      : goal.projected_months !== null
                      ? `~${goal.projected_months} bulan lagi`
                      : 'Alokasi Rp0'}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: FONT.bold,
    fontSize: 15,
  },
  subTitle: {
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 2,
  },
  actionChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  actionChipText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
  },
  collisionAlert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  collisionTitle: {
    fontFamily: FONT.bold,
    fontSize: 12,
    marginBottom: 2,
  },
  collisionDesc: {
    fontFamily: FONT.regular,
    fontSize: 11,
    lineHeight: 16,
  },
  emptyWrap: {
    paddingVertical: 18,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 12,
  },
  addBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 4,
  },
  addBtnText: {
    fontFamily: FONT.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  goalList: {
    gap: 10,
  },
  goalItem: {
    paddingVertical: 8,
    gap: 8,
  },
  goalTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconAndName: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goalName: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
  },
  goalTypeLabel: {
    fontFamily: FONT.regular,
    fontSize: 11,
    marginTop: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressNumbers: {
    fontFamily: FONT.medium,
    fontSize: 11,
  },
  projectionNote: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
});
