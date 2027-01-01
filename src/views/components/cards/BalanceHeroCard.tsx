import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import { accountCountLabel } from '../../../models/accountSelection';
import { AccountType } from '../../../models/types';
import { Ionicons } from '@expo/vector-icons';

type BalanceHeroCardProps = {
  totalBalance: number;
  pillars: Record<AccountType, number>;
  accountCount?: number;
  /** No rows yet and nothing cached — render placeholders, not "Rp0". */
  isLoading?: boolean;
  onPressManagePortfolio?: () => void;
};

export const BalanceHeroCard = React.memo(function BalanceHeroCard({
  totalBalance,
  pillars,
  accountCount,
  isLoading = false,
  onPressManagePortfolio,
}: BalanceHeroCardProps) {
  const { colors } = useThemeContext();

  // Structure draws immediately; only the figures are placeholders, so the card
  // never reflows when the numbers arrive.
  const amount = (value: number, style: object, placeholderWidth: number) =>
    isLoading ? (
      <View
        style={[
          styles.placeholder,
          { width: placeholderWidth, backgroundColor: 'rgba(196,235,217,0.18)' },
        ]}
      />
    ) : (
      <Text style={style}>Rp{value.toLocaleString('id-ID')}</Text>
    );

  return (
    <View
      style={[
        styles.balanceCard,
        {
          backgroundColor: colors.widgetBg,
          borderColor: colors.widgetBorder,
          borderWidth: colors.isDark ? 1 : 0,
        },
      ]}
    >
      {/* Decorative glows */}
      <View style={styles.deco1} />
      <View style={styles.deco2} />

      <View style={styles.balanceCardInner}>
        <View style={styles.topHeaderRow}>
          <View>
            <Text style={[styles.balanceLabel, { color: colors.textOnDarkDim }]}>
              Total Saldo Portofolio
            </Text>
            {typeof accountCount === 'number' && !isLoading && (
              <Text style={[styles.accountSubCount, { color: colors.textOnDarkDim }]}>
                {accountCountLabel(accountCount)}
              </Text>
            )}
          </View>

          {onPressManagePortfolio && (
            <TouchableOpacity
              style={styles.managePillBtn}
              onPress={onPressManagePortfolio}
              activeOpacity={0.8}
            >
              <Ionicons name="scan-outline" size={13} color={colors.textOnDark} />
              <Text style={[styles.managePillText, { color: colors.textOnDark }]}>
                Scan / Kelola
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {amount(
          totalBalance,
          [styles.balanceAmount, { color: colors.textOnDark }],
          160
        )}

        {/* 3 Pillars */}
        <View style={styles.pillarsRow}>
          <View style={styles.pillar}>
            <View style={styles.pillarHeader}>
              <Ionicons name="business" size={13} color={colors.textOnDarkDim} />
              <Text style={[styles.pillarLabel, { color: colors.textOnDarkDim }]}>Bank</Text>
            </View>
            {amount(pillars.bank || 0, [styles.pillarAmount, { color: colors.textOnDark }], 72)}
            <Text style={[styles.pillarSub, { color: colors.textOnDarkDim }]}>Rekening Utama</Text>
          </View>
          <View style={[styles.pillar, styles.pillarBorder]}>
            <View style={styles.pillarHeader}>
              <Ionicons name="wallet" size={13} color={colors.textOnDarkDim} />
              <Text style={[styles.pillarLabel, { color: colors.textOnDarkDim }]}>E-Wallet</Text>
            </View>
            {amount(pillars.ewallet || 0, [styles.pillarAmount, { color: colors.textOnDark }], 72)}
            <Text style={[styles.pillarSub, { color: colors.textOnDarkDim }]}>Dompet Digital</Text>
          </View>
          <View style={[styles.pillar, styles.pillarBorder]}>
            <View style={styles.pillarHeader}>
              <Ionicons name="trending-up" size={13} color={colors.textOnDarkDim} />
              <Text style={[styles.pillarLabel, { color: colors.textOnDarkDim }]}>Investasi</Text>
            </View>
            {amount(pillars.investasi || 0, [styles.pillarAmount, { color: colors.textOnDark }], 72)}
            <Text style={[styles.pillarSub, { color: colors.textOnDarkDim }]}>Portofolio Aset</Text>
          </View>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  placeholder: {
    height: 16,
    borderRadius: 6,
  },
  balanceCard: {
    borderRadius: 20,
    overflow: 'hidden',
    marginBottom: 4,
  },
  deco1: {
    position: 'absolute',
    top: -40,
    right: -40,
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(82, 183, 136, 0.12)',
  },
  deco2: {
    position: 'absolute',
    bottom: -30,
    left: -30,
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(82, 183, 136, 0.08)',
  },
  balanceCardInner: {
    padding: 20,
  },
  topHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  balanceLabel: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  accountSubCount: {
    fontFamily: FONT.regular,
    fontSize: 10,
    opacity: 0.78,
    marginTop: 1,
  },
  managePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  managePillText: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
  },
  balanceAmount: {
    fontFamily: FONT.bold,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 16,
  },
  pillarsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
    paddingTop: 12,
  },
  pillar: {
    flex: 1,
    paddingRight: 8,
  },
  pillarBorder: {
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(255, 255, 255, 0.12)',
    paddingLeft: 8,
  },
  pillarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 3,
  },
  pillarLabel: {
    fontFamily: FONT.medium,
    fontSize: 11,
    fontWeight: '500',
  },
  pillarAmount: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  pillarSub: {
    fontFamily: FONT.regular,
    fontSize: 10,
    fontWeight: '400',
    marginTop: 1,
    opacity: 0.7,
  },
});
