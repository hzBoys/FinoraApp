import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import {
  FinancialPositionResult,
  SafeToSpendResult,
} from '../../../models/financialIntelligence';

export type FinancialOverviewCardProps = {
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  unclassifiedCount: number;
  onPressWhy: () => void;
  onPressCompleteProfile?: (step?: 1 | 2 | 3) => void;
  onPressClassifyTransactions?: () => void;
};

export const FinancialOverviewCard = React.memo(function FinancialOverviewCard({
  safeToSpend,
  financialPosition,
  unclassifiedCount,
  onPressWhy,
  onPressCompleteProfile,
  onPressClassifyTransactions,
}: FinancialOverviewCardProps) {
  const { colors, isDark } = useThemeContext();

  const renderSafeToSpendContent = () => {
    switch (safeToSpend.status) {
      case 'ready': {
        const hasShortfall = safeToSpend.shortfall > 0;
        const displayAmount = safeToSpend.amount ?? 0;
        return (
          <View style={styles.contentWrap}>
            <Text style={[styles.amountDisplay, { color: hasShortfall ? colors.expenseText : colors.textPrimary }]}>
              Rp{displayAmount.toLocaleString('id-ID')}
            </Text>

            {hasShortfall ? (
              <View
                style={[
                  styles.shortfallBadge,
                  {
                    backgroundColor: isDark ? '#3E1F1F' : '#FFF5F5',
                    borderColor: isDark ? '#7F1D1D' : '#FED7D7',
                  },
                ]}
              >
                <Ionicons name="warning-outline" size={14} color={colors.expenseText} style={{ marginRight: 6 }} />
                <Text style={[styles.shortfallText, { color: colors.expenseText }]}>
                  Kelebihan Pengeluaran: Rp{safeToSpend.shortfall.toLocaleString('id-ID')}
                </Text>
              </View>
            ) : (
              <Text style={[styles.subText, { color: colors.textSecondary }]}>
                Sisa batas belanja fleksibel setelah komitmen pokok & tabungan terlindungi.
              </Text>
            )}
          </View>
        );
      }

      case 'incomplete_profile': {
        return (
          <View style={styles.actionStateWrap}>
            <View style={styles.actionStateTextWrap}>
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                Profil Keuangan Belum Lengkap
              </Text>
              <Text style={[styles.subText, { color: colors.textSecondary }]}>
                Lengkapi pendapatan, biaya pokok, cicilan, dan target untuk menghitung Safe-to-Spend.
              </Text>
            </View>
            {onPressCompleteProfile && (
              <TouchableOpacity
                style={[
                  styles.stateBtn,
                  { backgroundColor: isDark ? '#2D6A4F' : colors.primary },
                ]}
                onPress={() => onPressCompleteProfile()}
                activeOpacity={0.85}
              >
                <Text style={styles.stateBtnText}>Lengkapi Profil</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      }

      case 'classification_required': {
        return (
          <View style={styles.actionStateWrap}>
            <View style={styles.actionStateTextWrap}>
              <Text style={[styles.stateTitle, { color: colors.warningText ?? '#D97706' }]}>
                {unclassifiedCount} Transaksi Perlu Klasifikasi
              </Text>
              <Text style={[styles.subText, { color: colors.textSecondary }]}>
                Safe-to-Spend membutuhkan kepastian peran finansial setiap pengeluaran bulan ini.
              </Text>
            </View>
            {onPressClassifyTransactions && (
              <TouchableOpacity
                style={[
                  styles.stateBtn,
                  {
                    backgroundColor: isDark ? '#422006' : '#FEF3C7',
                    borderColor: isDark ? '#B45309' : '#FDE68A',
                    borderWidth: 1,
                  },
                ]}
                onPress={onPressClassifyTransactions}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.stateBtnText,
                    { color: isDark ? '#FDE68A' : '#92400E' },
                  ]}
                >
                  Klasifikasikan
                </Text>
              </TouchableOpacity>
            )}
          </View>
        );
      }

      case 'methodology_pending': {
        return (
          <View style={styles.actionStateWrap}>
            <View style={styles.actionStateTextWrap}>
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                Pendapatan Fluktuatif
              </Text>
              <Text style={[styles.subText, { color: colors.textSecondary }]}>
                Metodologi Safe-to-Spend saat ini dioptimalkan untuk profil berpendapatan stabil/relatif stabil.
              </Text>
            </View>
            {onPressCompleteProfile && (
              <TouchableOpacity
                style={[
                  styles.stateBtn,
                  {
                    backgroundColor: isDark ? '#1C1C1E' : colors.chipBg,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
                onPress={() => onPressCompleteProfile(1)}
                activeOpacity={0.85}
              >
                <Text style={[styles.stateBtnText, { color: colors.textPrimary }]}>
                  Ubah Profil
                </Text>
              </TouchableOpacity>
            )}
          </View>
        );
      }

      default:
        return null;
    }
  };

  const renderFinancialPositionBadge = () => {
    switch (financialPosition.status) {
      case 'recorded_cash_flow_surplus': {
        const net = financialPosition.netCashFlow ?? 0;
        return (
          <View style={styles.posRow}>
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Arus Kas Tercatat Bulan Ini:</Text>
            <Text style={[styles.posValue, { color: colors.incomeText }]}>
              Surplus (+Rp{net.toLocaleString('id-ID')})
            </Text>
          </View>
        );
      }
      case 'recorded_cash_flow_deficit': {
        const net = financialPosition.netCashFlow ?? 0;
        return (
          <View style={styles.posRow}>
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Arus Kas Tercatat Bulan Ini:</Text>
            <Text style={[styles.posValue, { color: colors.expenseText }]}>
              Defisit (-Rp{Math.abs(net).toLocaleString('id-ID')})
            </Text>
          </View>
        );
      }
      case 'recorded_cash_flow_balanced':
        return (
          <View style={styles.posRow}>
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Arus Kas Tercatat Bulan Ini:</Text>
            <Text style={[styles.posValue, { color: colors.textPrimary }]}>Seimbang (Rp0)</Text>
          </View>
        );
      case 'partial':
        return (
          <View style={styles.posRow}>
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Arus Kas Tercatat Bulan Ini:</Text>
            <Text style={[styles.posValue, { color: colors.warningText ?? '#D97706' }]}>
              Sebagian (ada transaksi belum terklasifikasi)
            </Text>
          </View>
        );
      case 'incomplete':
      default:
        return (
          <View style={styles.posRow}>
            <Text style={[styles.posLabel, { color: colors.textMuted }]}>Arus Kas Tercatat Bulan Ini:</Text>
            <Text style={[styles.posValue, { color: colors.textMuted }]}>
              Belum ada mutasi bulan ini
            </Text>
          </View>
        );
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.titleWrap}>
          <View
            style={[
              styles.iconBox,
              { backgroundColor: isDark ? '#1C4032' : colors.mintBg },
            ]}
          >
            <Ionicons
              name="shield-checkmark"
              size={16}
              color={isDark ? colors.secondary : colors.primary}
            />
          </View>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
            Safe-to-Spend
          </Text>
        </View>

        <TouchableOpacity
          style={styles.whyBtn}
          onPress={onPressWhy}
          activeOpacity={0.7}
        >
          <Ionicons
            name="help-circle-outline"
            size={14}
            color={colors.secondary}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.whyBtnText, { color: colors.secondary }]}>
            Kenapa angka ini?
          </Text>
        </TouchableOpacity>
      </View>

      {/* Main Safe-to-Spend display */}
      {renderSafeToSpendContent()}

      {/* Factual Financial Position Footer */}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      {renderFinancialPositionBadge()}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontFamily: FONT.bold,
    fontSize: 15,
    fontWeight: '700',
  },
  whyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  whyBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  contentWrap: {
    gap: 6,
  },
  amountDisplay: {
    fontFamily: FONT.bold,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  shortfallBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  shortfallText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  actionStateWrap: {
    gap: 10,
  },
  actionStateTextWrap: {
    gap: 4,
  },
  stateTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  stateBtn: {
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    alignSelf: 'flex-start',
  },
  stateBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  divider: {
    height: 1,
    width: '100%',
  },
  posRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 4,
  },
  posLabel: {
    fontFamily: FONT.medium,
    fontSize: 12,
  },
  posValue: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
});
