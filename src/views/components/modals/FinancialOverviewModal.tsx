import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { FinoraModal } from '../feedback/FinoraFeedback';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { LAYOUT } from '../../../constants/theme';
import { FONT } from '../../../constants/typography';
import {
  FinancialPositionResult,
  MonthlyRoleBreakdown,
  SafeToSpendResult,
} from '../../../models/financialIntelligence';

export type FinancialOverviewModalProps = {
  visible: boolean;
  onClose: () => void;
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  roleBreakdown: MonthlyRoleBreakdown;
  totalBalance?: number;
  bottomSafeInset?: number;
};

export const FinancialOverviewModal: React.FC<FinancialOverviewModalProps> = ({
  visible,
  onClose,
  safeToSpend,
  financialPosition,
  roleBreakdown,
  totalBalance,
  bottomSafeInset = LAYOUT.bottomSafeHeight,
}) => {
  const { colors, isDark } = useThemeContext();

  const b = safeToSpend.breakdown;

  const renderBreakdownRow = (
    label: string,
    sign: '+' | '-',
    value: number,
    detail?: string,
    color?: string
  ) => {
    return (
      <View style={styles.breakdownRow}>
        <View style={styles.rowLabelWrap}>
          <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
          {detail ? (
            <Text style={[styles.rowDetail, { color: colors.textMuted }]}>{detail}</Text>
          ) : null}
        </View>
        <Text
          style={[
            styles.rowValue,
            { color: color ?? (sign === '+' ? colors.incomeText : colors.expenseText) },
          ]}
        >
          {sign} Rp{value.toLocaleString('id-ID')}
        </Text>
      </View>
    );
  };

  return (
    <FinoraModal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              paddingBottom: Math.max(bottomSafeInset, 16),
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                Rincian Safe-to-Spend
              </Text>
              <Text style={[styles.sheetSub, { color: colors.textMuted }]}>
                Transparansi perhitungan batas belanja fleksibel.
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[
                styles.closeBtn,
                { backgroundColor: isDark ? '#242426' : colors.surface },
              ]}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Main Result Card */}
            <View
              style={[
                styles.resultCard,
                {
                  backgroundColor: isDark ? '#14382C' : colors.mintBg,
                  borderColor: isDark ? '#2D6A4F' : colors.mintBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.resultLabel,
                  { color: isDark ? colors.mintBorder : colors.primary },
                ]}
              >
                Hasil Safe-to-Spend Saat Ini
              </Text>

              {safeToSpend.status === 'ready' ? (
                <>
                  <Text
                    style={[
                      styles.resultValue,
                      { color: isDark ? '#FFFFFF' : colors.primary },
                    ]}
                  >
                    Rp{(safeToSpend.amount ?? 0).toLocaleString('id-ID')}
                  </Text>
                  {safeToSpend.shortfall > 0 && (
                    <Text
                      style={[
                        styles.resultShortfall,
                        { color: colors.expenseText },
                      ]}
                    >
                      Kelebihan pengeluaran fleksibel: Rp
                      {safeToSpend.shortfall.toLocaleString('id-ID')}
                    </Text>
                  )}
                </>
              ) : (
                <Text
                  style={[
                    styles.resultStateMsg,
                    { color: isDark ? '#FFFFFF' : colors.textPrimary },
                  ]}
                >
                  {safeToSpend.status === 'incomplete_profile'
                    ? 'Profil belum lengkap (lengkapi data pendapatan & komitmen wajib)'
                    : safeToSpend.status === 'classification_required'
                    ? `${safeToSpend.unclassifiedCount} transaksi pengeluaran belum terklasifikasi`
                    : 'Menunggu validasi metodologi untuk pendapatan fluktuatif'}
                </Text>
              )}
            </View>

            {/* Formula Explanation */}
            <View style={[styles.infoCard, { backgroundColor: isDark ? '#242426' : colors.surface, borderColor: colors.border }]}>
              <View style={styles.infoTitleRow}>
                <Ionicons name="calculator-outline" size={16} color={colors.secondary} />
                <Text style={[styles.infoTitle, { color: colors.textPrimary }]}>
                  Formula Perlindungan
                </Text>
              </View>
              <Text style={[styles.formulaText, { color: colors.textSecondary }]}>
                Safe-to-Spend = Pendapatan − Belanja Fleksibel Terpakai − Proteksi Kebutuhan Pokok − Proteksi Cicilan − Proteksi Dana Darurat − Proteksi Target Finansial
              </Text>
            </View>

            {/* Breakdown Table */}
            {b ? (
              <View style={[styles.breakdownCard, { borderColor: colors.border }]}>
                <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>
                  KOMPONEN PERHITUNGAN BULAN INI
                </Text>

                {renderBreakdownRow(
                  'Pendapatan Diperhitungkan',
                  '+',
                  b.income,
                  'Berdasarkan profil pendapatan bulanan'
                )}

                <View style={[styles.divider, { backgroundColor: colors.border }]} />

                {renderBreakdownRow(
                  'Belanja Fleksibel Terpakai',
                  '-',
                  b.flexiblePaid,
                  'Pengeluaran gaya hidup, belanja bebas & hiburan'
                )}

                <View style={[styles.divider, { backgroundColor: colors.border }]} />

                {renderBreakdownRow(
                  'Proteksi Kebutuhan Pokok',
                  '-',
                  b.essentialProtected,
                  `Profil: Rp${b.essentialPlanned.toLocaleString('id-ID')} | Terbayar: Rp${b.essentialPaid.toLocaleString('id-ID')}`
                )}

                <View style={[styles.divider, { backgroundColor: colors.border }]} />

                {renderBreakdownRow(
                  'Proteksi Cicilan & Kewajiban',
                  '-',
                  b.debtProtected,
                  `Profil: Rp${b.debtPlanned.toLocaleString('id-ID')} | Terbayar: Rp${b.debtPaid.toLocaleString('id-ID')}`
                )}

                <View style={[styles.divider, { backgroundColor: colors.border }]} />

                {renderBreakdownRow(
                  'Proteksi Alokasi Dana Darurat',
                  '-',
                  b.safetyProtected,
                  `Profil: Rp${b.safetyPlanned.toLocaleString('id-ID')} | Disetor: Rp${b.safetyPaid.toLocaleString('id-ID')}`
                )}

                <View style={[styles.divider, { backgroundColor: colors.border }]} />

                {renderBreakdownRow(
                  'Proteksi Target Finansial',
                  '-',
                  b.goalProtected,
                  `Profil: Rp${b.goalPlanned.toLocaleString('id-ID')} | Disetor: Rp${b.goalPaid.toLocaleString('id-ID')}`
                )}
              </View>
            ) : null}

            {/* Excluded Transfers */}
            <View style={[styles.noteCard, { backgroundColor: isDark ? '#242426' : colors.surface, borderColor: colors.border }]}>
              <View style={styles.infoTitleRow}>
                <Ionicons name="repeat-outline" size={16} color={colors.secondary} />
                <Text style={[styles.infoTitle, { color: colors.textPrimary }]}>
                  Mutasi Transfer (Dikecualikan)
                </Text>
              </View>
              <Text style={[styles.noteText, { color: colors.textSecondary }]}>
                Pindah saldo antar-rekening sebesar Rp{roleBreakdown.transferPaid.toLocaleString('id-ID')} dikecualikan dari perhitungan konsumsi karena bukan pengeluaran konsumtif.
              </Text>
            </View>

            {/* Factual Context */}
            <View style={[styles.noteCard, { backgroundColor: isDark ? '#242426' : colors.surface, borderColor: colors.border }]}>
              <View style={styles.infoTitleRow}>
                <Ionicons name="information-circle-outline" size={16} color={colors.secondary} />
                <Text style={[styles.infoTitle, { color: colors.textPrimary }]}>
                  Konteks Finansial Aktual
                </Text>
              </View>
              {totalBalance !== undefined && (
                <Text style={[styles.noteText, { color: colors.textSecondary }]}>
                  • Total Saldo Portofolio Likuid: Rp{totalBalance.toLocaleString('id-ID')}
                </Text>
              )}
              <Text style={[styles.noteText, { color: colors.textSecondary }]}>
                • Arus Kas Tercatat Bulan Ini:{' '}
                {financialPosition.status === 'recorded_cash_flow_surplus'
                  ? `Surplus (+Rp${(financialPosition.netCashFlow ?? 0).toLocaleString('id-ID')})`
                  : financialPosition.status === 'recorded_cash_flow_deficit'
                  ? `Defisit (-Rp${Math.abs(financialPosition.netCashFlow ?? 0).toLocaleString('id-ID')})`
                  : financialPosition.status === 'recorded_cash_flow_balanced'
                  ? 'Seimbang (Rp0)'
                  : 'Sebagian tercatat'}
              </Text>
            </View>

            {/* Caveats */}
            <View style={styles.caveatWrap}>
              <Text style={[styles.caveatText, { color: colors.textMuted }]}>
                Prinsip perlindungan Finora: Selalu mengunci nilai maksimum antara komitmen yang dideklarasikan vs realisasi yang tercatat, agar kewajiban pokok dan target tabungan pengguna tidak tergerus oleh pengeluaran fleksibel.
              </Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </FinoraModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  sheetTitle: {
    fontFamily: FONT.bold,
    fontSize: 18,
    fontWeight: '700',
  },
  sheetSub: {
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 20,
    gap: 16,
  },
  resultCard: {
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    gap: 6,
  },
  resultLabel: {
    fontFamily: FONT.medium,
    fontSize: 12,
  },
  resultValue: {
    fontFamily: FONT.bold,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  resultShortfall: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  resultStateMsg: {
    fontFamily: FONT.semiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  infoCard: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    gap: 6,
  },
  infoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  formulaText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  breakdownCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionHeading: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    gap: 8,
  },
  rowLabelWrap: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    fontFamily: FONT.medium,
    fontSize: 13,
  },
  rowDetail: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  rowValue: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    width: '100%',
  },
  noteCard: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    gap: 6,
  },
  noteText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 18,
  },
  caveatWrap: {
    paddingVertical: 8,
  },
  caveatText: {
    fontFamily: FONT.regular,
    fontSize: 11,
    lineHeight: 16,
    fontStyle: 'italic',
  },
});
