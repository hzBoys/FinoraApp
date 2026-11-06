import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { LAYOUT } from '../../../constants/theme';
import { FONT } from '../../../constants/typography';
import { FinancialRole, Tx } from '../../../models/types';
import { CategoryIconBadge } from '../icons/CategoryIconBadge';

export type ClassifyTransactionModalProps = {
  visible: boolean;
  transaction: Tx | null;
  onClose: () => void;
  onSelectRole: (tx: Tx, role: FinancialRole) => Promise<void> | void;
  bottomSafeInset?: number;
};

type RoleOption = {
  role: FinancialRole;
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
  colorLight: string;
  colorDark: string;
};

const OUTGOING_OPTIONS: RoleOption[] = [
  {
    role: 'essential',
    label: 'Kebutuhan Pokok',
    desc: 'Pengeluaran wajib rutin (makan, transportasi, sewa, tagihan utilitas)',
    icon: 'restaurant-outline',
    colorLight: '#2E7D32',
    colorDark: '#81C784',
  },
  {
    role: 'debt',
    label: 'Cicilan / Kewajiban',
    desc: 'Pembayaran pinjaman, tagihan kartu kredit, cicilan motor/rumah',
    icon: 'card-outline',
    colorLight: '#7E22CE',
    colorDark: '#D8B4FE',
  },
  {
    role: 'flexible',
    label: 'Belanja Fleksibel',
    desc: 'Belanja gaya hidup, hiburan, makan di luar, hobi & rekreasi',
    icon: 'cart-outline',
    colorLight: '#0284C7',
    colorDark: '#7DD3FC',
  },
  {
    role: 'safety_contribution',
    label: 'Dana Darurat',
    desc: 'Alokasi atau setoran simpanan khusus dana darurat',
    icon: 'shield-outline',
    colorLight: '#0F766E',
    colorDark: '#5EEAD4',
  },
  {
    role: 'goal_contribution',
    label: 'Target Keuangan',
    desc: 'Setoran tabungan atau investasi untuk target finansial tertentu',
    icon: 'flag-outline',
    colorLight: '#B45309',
    colorDark: '#FCD34D',
  },
  {
    role: 'transfer',
    label: 'Transfer',
    desc: 'Pindah dana antar-rekening sendiri (bukan konsumsi)',
    icon: 'swap-horizontal-outline',
    colorLight: '#475569',
    colorDark: '#CBD5E1',
  },
];

export const ClassifyTransactionModal: React.FC<ClassifyTransactionModalProps> = ({
  visible,
  transaction,
  onClose,
  onSelectRole,
  bottomSafeInset = LAYOUT.bottomSafeHeight,
}) => {
  const { colors, isDark } = useThemeContext();
  const [isSaving, setIsSaving] = useState(false);

  if (!transaction) return null;

  const handleSelectRole = async (role: FinancialRole) => {
    if (isSaving) return;

    setIsSaving(true);
    try {
      await onSelectRole(transaction, role);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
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
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>
                Klasifikasikan Transaksi
              </Text>
              <Text style={[styles.sheetSub, { color: colors.textMuted }]}>
                Tentukan peran finansial transaksi agar Safe-to-Spend akurat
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

          {/* Transaction Summary Card */}
          <View style={styles.contentWrap}>
            <View
              style={[
                styles.txCard,
                {
                  backgroundColor: isDark ? '#1C1C1E' : colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <CategoryIconBadge
                categoryOrType={transaction.income ? 'Pemasukan' : transaction.cat}
                size={38}
                iconSize={19}
                borderRadius={10}
              />
              <View style={{ flex: 1, paddingLeft: 6 }}>
                <Text
                  style={[styles.txName, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {transaction.name}
                </Text>
                <Text style={[styles.txMeta, { color: colors.textSecondary }]}>
                  {transaction.cat} · {transaction.date}
                </Text>
              </View>
              <Text
                style={[
                  styles.txAmount,
                  {
                    color: transaction.income ? colors.incomeText : colors.expenseText,
                  },
                ]}
              >
                {transaction.income ? '+' : '-'}Rp
                {transaction.amount.toLocaleString('id-ID')}
              </Text>
            </View>

            <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>
              PILIH PERAN PENGELUARAN
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.optionsList}
            >
              {OUTGOING_OPTIONS.map((opt) => {
                const isSelected = transaction.financial_role_override === opt.role;
                const iconColor = isDark ? opt.colorDark : opt.colorLight;

                return (
                  <TouchableOpacity
                    key={opt.role}
                    style={[
                      styles.optionRow,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? '#1C3D2F'
                            : colors.mintBg
                          : isDark
                          ? '#242426'
                          : colors.surface,
                        borderColor: isSelected
                          ? isDark
                            ? colors.secondary
                            : colors.primary
                          : colors.border,
                      },
                    ]}
                    onPress={() => void handleSelectRole(opt.role)}
                    disabled={isSaving}
                    activeOpacity={0.75}
                  >
                    <View
                      style={[
                        styles.optionIconBox,
                        {
                          backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Ionicons name={opt.icon} size={20} color={iconColor} />
                    </View>

                    <View style={{ flex: 1, paddingHorizontal: 10 }}>
                      <Text
                        style={[
                          styles.optionLabel,
                          { color: colors.textPrimary },
                          isSelected && { fontFamily: FONT.bold },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      <Text
                        style={[styles.optionDesc, { color: colors.textSecondary }]}
                        numberOfLines={2}
                      >
                        {opt.desc}
                      </Text>
                    </View>

                    {isSelected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={22}
                        color={colors.secondary}
                      />
                    ) : (
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={colors.textMuted}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </View>
    </Modal>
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
    maxHeight: '88%',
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
  contentWrap: {
    padding: 20,
    gap: 12,
  },
  txCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  txName: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  txMeta: {
    fontFamily: FONT.regular,
    fontSize: 11,
    marginTop: 2,
  },
  txAmount: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
  },
  sectionHeading: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginTop: 4,
  },
  optionsList: {
    gap: 8,
    paddingBottom: 12,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  optionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  optionLabel: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  optionDesc: {
    fontFamily: FONT.regular,
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
});
