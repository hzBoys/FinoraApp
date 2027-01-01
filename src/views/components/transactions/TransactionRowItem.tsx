import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import { FinancialRole, Tx } from '../../../models/types';
import { resolveEffectiveRole } from '../../../services/financialCalculationEngine';
import { CategoryIconBadge } from '../icons/CategoryIconBadge';
import { showFinoraDialog } from '../feedback/FinoraFeedback';

type TransactionRowItemProps = {
  tx: Tx;
  isLast?: boolean;
  onDelete?: (tx: Tx) => void;
  onClassify?: (tx: Tx) => void;
};

const ROLE_CONFIG: Record<
  FinancialRole,
  { label: string; bgLight: string; bgDark: string; textLight: string; textDark: string }
> = {
  essential: {
    label: 'Kebutuhan Pokok',
    bgLight: '#E8F5E9',
    bgDark: '#1B3E2B',
    textLight: '#2E7D32',
    textDark: '#81C784',
  },
  debt: {
    label: 'Cicilan',
    bgLight: '#F3E8FF',
    bgDark: '#3B1F54',
    textLight: '#7E22CE',
    textDark: '#D8B4FE',
  },
  flexible: {
    label: 'Belanja Fleksibel',
    bgLight: '#E0F2FE',
    bgDark: '#1E3A5F',
    textLight: '#0369A1',
    textDark: '#7DD3FC',
  },
  safety_contribution: {
    label: 'Dana Darurat',
    bgLight: '#CCFBF1',
    bgDark: '#134E4A',
    textLight: '#0F766E',
    textDark: '#5EEAD4',
  },
  goal_contribution: {
    label: 'Target Keuangan',
    bgLight: '#FEF3C7',
    bgDark: '#451A03',
    textLight: '#B45309',
    textDark: '#FCD34D',
  },
  transfer: {
    label: 'Transfer',
    bgLight: '#F1F5F9',
    bgDark: '#334155',
    textLight: '#475569',
    textDark: '#CBD5E1',
  },
  income: {
    label: 'Pemasukan',
    bgLight: '#F0FAF4',
    bgDark: '#1B3E2B',
    textLight: '#1A7A45',
    textDark: '#81C784',
  },
  unknown: {
    label: 'Perlu Klasifikasi',
    bgLight: '#FEF3C7',
    bgDark: '#451A03',
    textLight: '#B45309',
    textDark: '#FCD34D',
  },
};

export const TransactionRowItem = React.memo(function TransactionRowItem({
  tx,
  isLast = false,
  onDelete,
  onClassify,
}: TransactionRowItemProps) {
  const { colors, isDark } = useThemeContext();

  const roleInfo = resolveEffectiveRole(tx, tx.category_financial_role);
  const isUnknown = !tx.income && roleInfo.role === 'unknown';
  const roleCfg = ROLE_CONFIG[roleInfo.role] ?? ROLE_CONFIG.unknown;

  const handleLongPress = () => {
    if (!onDelete) return;
    const msg = `Hapus "${tx.name}" sebesar Rp${tx.amount.toLocaleString('id-ID')} dan kembalikan mutasi ke saldo akun?`;
    // Previously fell back to window.confirm on web; the Finora dialog works on
    // every platform, so the web-only branch is gone.
    showFinoraDialog({
      title: 'Hapus Transaksi',
      message: msg,
      confirmLabel: 'Hapus',
      cancelLabel: 'Batal',
      destructive: true,
      onConfirm: () => onDelete(tx),
    });
  };

  const rowContent = (
    <View style={[styles.txRow, !isLast && [styles.txBorder, { borderBottomColor: colors.border }]]}>
      <CategoryIconBadge
        categoryOrType={tx.income ? 'Pemasukan' : tx.cat}
        size={36}
        iconSize={18}
        borderRadius={11}
      />
      <View style={{ flex: 1, paddingLeft: 4, justifyContent: 'center' }}>
        <Text style={[styles.txName, { color: colors.textPrimary }]} numberOfLines={1}>
          {tx.name}
        </Text>
        <View style={styles.metaRow}>
          <Text style={[styles.txMeta, { color: colors.textSecondary }]}>
            {tx.cat} · {tx.date}
          </Text>
          <View
            style={[
              styles.roleBadge,
              {
                backgroundColor: isDark ? roleCfg.bgDark : roleCfg.bgLight,
                borderColor: isUnknown ? (isDark ? '#B45309' : '#FDE68A') : 'transparent',
                borderWidth: isUnknown ? 1 : 0,
              },
            ]}
          >
            <Text
              style={[
                styles.roleBadgeText,
                { color: isDark ? roleCfg.textDark : roleCfg.textLight },
              ]}
            >
              {roleCfg.label}
            </Text>
          </View>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', justifyContent: 'center' }}>
        <Text
          style={[
            styles.txAmount,
            { color: tx.income ? colors.incomeText : colors.expenseText },
          ]}
        >
          {tx.income ? '+' : '-'}Rp{tx.amount.toLocaleString('id-ID')}
        </Text>
        {isUnknown && onClassify && (
          <TouchableOpacity
            style={[
              styles.classifyBtn,
              {
                backgroundColor: isDark ? '#422006' : '#FEF3C7',
                borderColor: isDark ? '#B45309' : '#FDE68A',
              },
            ]}
            onPress={() => onClassify(tx)}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text
              style={[
                styles.classifyBtnText,
                { color: isDark ? '#FDE68A' : '#92400E' },
              ]}
            >
              Klasifikasikan
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  if (!onDelete) {
    return rowContent;
  }

  return (
    <TouchableOpacity onLongPress={handleLongPress} delayLongPress={380} activeOpacity={0.8}>
      {rowContent}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 10,
  },
  txBorder: {
    borderBottomWidth: 1,
  },
  txName: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  txMeta: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  roleBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  roleBadgeText: {
    fontFamily: FONT.medium,
    fontSize: 9.5,
    fontWeight: '500',
  },
  txAmount: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  classifyBtn: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  classifyBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 10,
    fontWeight: '600',
  },
});
