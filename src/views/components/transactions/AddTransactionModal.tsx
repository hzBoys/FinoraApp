import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { FinoraModal } from '../feedback/FinoraFeedback';
import { useThemeContext } from '../../../context/ThemeContext';
import { LAYOUT } from '../../../constants/theme';
import { FONT } from '../../../constants/typography';
import { Account, Tx } from '../../../models/types';
import { FinancialGoal } from '../../../models/financialGoals';
import { CategoryIconBadge } from '../icons/CategoryIconBadge';
import { CalendarDatePickerModal } from '../modals/CalendarDatePickerModal';
import { getDeviceNow, SelectedDateResult } from '../../../utils/date';
import { formatRupiahInput, parseRupiahInput } from '../../../utils/currency';
import { Ionicons } from '@expo/vector-icons';
import { selectTransactionAccount } from '../../../models/accountSelection';

const EXPENSE_CATS = [
  'Makan',
  'Transportasi',
  'Belanja',
  'Hiburan',
  'Tagihan',
  'Transfer',
  'Tabungan',
] as const;

type AddTransactionModalProps = {
  visible: boolean;
  onClose: () => void;
  onSave: (tx: Tx) => Promise<{ transactionId: string | null } | null>;
  accounts: Account[];
  accountsLoading: boolean;
  onAddAccount: () => void;
  goals?: FinancialGoal[];
  bottomSafeInset?: number;
};

export const AddTransactionModal: React.FC<AddTransactionModalProps> = ({
  visible,
  onClose,
  onSave,
  accounts,
  accountsLoading,
  onAddAccount,
  goals = [],
  bottomSafeInset = LAYOUT.bottomSafeHeight,
}) => {
  const { colors, isDark } = useThemeContext();

  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [isIncome, setIsIncome] = useState(false);
  const [cat, setCat] = useState<string>('Makan');
  const [selectedAccountId, setSelectedAccountId] = useState<Account['account_id'] | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const selectedAccount = selectTransactionAccount(accounts, selectedAccountId);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  // Dynamic device date
  const [dateInfo, setDateInfo] = useState<SelectedDateResult>(getDeviceNow());
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [error, setError] = useState('');

  const resetForm = () => {
    setName('');
    setAmountStr('');
    setIsIncome(false);
    setCat('Makan');
    setSelectedAccountId(null);
    setSelectedGoalId(null);
    setDateInfo(getDeviceNow());
    setIsCalendarOpen(false);
    setError('');
  };

  useEffect(() => {
    if (visible) {
      resetForm();
    }
  }, [visible]);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSave = async () => {
    if (isSaving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Nama transaksi wajib diisi.');
      return;
    }
    const numAmount = parseRupiahInput(amountStr);
    if (numAmount <= 0) {
      setError('Nominal harus berupa angka lebih besar dari 0.');
      return;
    }

    if (!selectedAccount) {
      setError('Pilih akun aktif sebelum menyimpan transaksi.');
      return;
    }

    const newTx: Tx = {
      id: Date.now(),
      name: trimmedName,
      date: dateInfo.isoDate, // Store accurate ISO date "YYYY-MM-DD"
      cat: isIncome ? 'Pemasukan' : cat,
      amount: numAmount,
      income: isIncome,
      account_id: selectedAccount.account_id,
      metode_bayar: selectedAccount.nama_akun,
      goal_id: !isIncome && selectedGoalId ? selectedGoalId : null,
      financial_role_override:
        !isIncome && (selectedGoalId || cat === 'Tabungan')
          ? 'goal_contribution'
          : null,
    };

    setIsSaving(true);
    try {
      if (await onSave(newTx)) handleClose();
    } finally {
      setIsSaving(false);
    }
  };

  const dateLabel = dateInfo.isToday
    ? `Hari ini (${dateInfo.dayName}), ${dateInfo.displayDate}`
    : dateInfo.fullDisplay;

  return (
    <FinoraModal visible={visible} animationType="slide" transparent onRequestClose={() => { if (!isSaving) handleClose(); }}>
      <View style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.backdrop}
        >
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: bottomSafeInset + 20,
              },
            ]}
          >
            {/* Header Modal */}
            <View style={styles.header}>
              <Text style={[styles.title, { color: isDark ? '#FFFFFF' : colors.primary }]}>
                Catat Transaksi Manual
              </Text>
              <TouchableOpacity
                onPress={handleClose}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={styles.closeBtn}
              >
                <Text style={[styles.closeIcon, { color: colors.textSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
              {/* Toggle Jenis: Pengeluaran vs Pemasukan */}
              <View style={styles.typeToggleRow}>
                <TouchableOpacity
                  style={[
                    styles.typeBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    !isIncome && { backgroundColor: colors.expenseBg, borderColor: colors.expenseBorder },
                  ]}
                  onPress={() => {
                    setIsIncome(false);
                    if (cat === 'Pemasukan') setCat('Makan');
                    setError('');
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.typeBtnText,
                      { color: colors.textSecondary },
                      !isIncome && { color: colors.expenseText, fontFamily: FONT.bold },
                    ]}
                  >
                    ↑  Pengeluaran
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.typeBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    isIncome && { backgroundColor: colors.incomeBg, borderColor: colors.incomeBorder },
                  ]}
                  onPress={() => {
                    setIsIncome(true);
                    setError('');
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.typeBtnText,
                      { color: colors.textSecondary },
                      isIncome && { color: colors.incomeText, fontFamily: FONT.bold },
                    ]}
                  >
                    ↓  Pemasukan
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Input Nama Transaksi */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>Nama Transaksi *</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: isDark ? '#242426' : colors.surface,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                  },
                ]}
                placeholder={isIncome ? 'Misal: Gaji, Bonus, Freelance' : 'Misal: Makan Siang, Kopi, Bensin'}
                placeholderTextColor={colors.textMuted}
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  setError('');
                }}
              />

              {/* Input Nominal */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>Nominal (Rp) *</Text>
              <View
                style={[
                  styles.currencyInputWrap,
                  {
                    backgroundColor: isDark ? '#242426' : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.currencyPrefix, { color: colors.textSecondary }]}>Rp</Text>
                <TextInput
                  style={[styles.currencyInput, { color: colors.textPrimary }]}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  value={amountStr}
                  onChangeText={(t) => {
                    setAmountStr(formatRupiahInput(t));
                    setError('');
                  }}
                />
              </View>

              {/* Pilihan Kategori */}
              {!isIncome && (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>Kategori Pengeluaran *</Text>
                  <View style={styles.catGrid}>
                    {EXPENSE_CATS.map((c) => {
                      const active = cat === c;
                      return (
                        <TouchableOpacity
                          key={c}
                          style={[
                            styles.catChip,
                            {
                              backgroundColor: active
                                ? isDark
                                  ? '#2D6A4F'
                                  : colors.primary
                                : isDark
                                ? '#242426'
                                : colors.surface,
                              borderColor: active
                                ? isDark
                                  ? colors.secondary
                                  : colors.primary
                                : colors.border,
                            },
                          ]}
                          onPress={() => setCat(c)}
                          activeOpacity={0.7}
                        >
                          <CategoryIconBadge categoryOrType={c} size={24} iconSize={12} borderRadius={6} />
                          <Text
                            style={[
                              styles.catChipText,
                              { color: active ? '#FFFFFF' : colors.textSecondary },
                              active && { fontFamily: FONT.bold },
                            ]}
                          >
                            {c}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {/* Pilihan Target Finansial (Jika Pengeluaran & ada target aktif) */}
              {!isIncome && goals.length > 0 && (
                <>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Tautkan ke Target Finansial (Opsional)
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                    <TouchableOpacity
                      style={[
                        styles.catChip,
                        {
                          backgroundColor:
                            selectedGoalId === null
                              ? isDark
                                ? '#2D6A4F'
                                : colors.primary
                              : isDark
                              ? '#242426'
                              : colors.surface,
                          borderColor: selectedGoalId === null ? colors.primary : colors.border,
                          marginRight: 8,
                        },
                      ]}
                      onPress={() => setSelectedGoalId(null)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.catChipText,
                          { color: selectedGoalId === null ? '#FFFFFF' : colors.textSecondary },
                          selectedGoalId === null && { fontFamily: FONT.bold },
                        ]}
                      >
                        Tanpa Target
                      </Text>
                    </TouchableOpacity>

                    {goals
                      .filter((g) => g.status === 'in_progress')
                      .map((g) => {
                        const active = selectedGoalId === g.id;
                        return (
                          <TouchableOpacity
                            key={g.id}
                            style={[
                              styles.catChip,
                              {
                                backgroundColor: active
                                  ? isDark
                                    ? '#2D6A4F'
                                    : colors.primary
                                  : isDark
                                  ? '#242426'
                                  : colors.surface,
                                borderColor: active ? colors.primary : colors.border,
                                marginRight: 8,
                              },
                            ]}
                            onPress={() => {
                              setSelectedGoalId(g.id);
                              setCat('Tabungan');
                            }}
                            activeOpacity={0.7}
                          >
                            <Ionicons
                              name="flag-outline"
                              size={14}
                              color={active ? '#FFFFFF' : colors.secondary}
                            />
                            <Text
                              style={[
                                styles.catChipText,
                                { color: active ? '#FFFFFF' : colors.textSecondary },
                                active && { fontFamily: FONT.bold },
                              ]}
                            >
                              {g.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                  </ScrollView>
                </>
              )}

              {/* Pilihan Akun Keuangan */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>Akun Keuangan (Sumber/Tujuan) *</Text>
              {accounts.length === 0 ? (
                <View>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    {accountsLoading ? 'Memuat akun aktif…' : 'Belum ada akun aktif bernama. Tambahkan akun di Portofolio atau pulihkan akun yang terarsip di Profil.'}
                  </Text>
                  {!accountsLoading && (
                    <TouchableOpacity accessibilityRole="button" style={styles.catChip} onPress={onAddAccount} disabled={isSaving}>
                      <Text style={[styles.catChipText, { color: colors.textPrimary }]}>Tambah akun</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : selectedAccountId !== null && !selectedAccount ? (
                <Text style={[styles.label, { color: colors.expenseText }]}>Akun pilihan tidak tersedia. Pilih akun aktif lain.</Text>
              ) : null}
              <View style={styles.catGrid}>
                {accounts.map((acc) => {
                  const active = selectedAccountId === acc.account_id;
                  return (
                    <TouchableOpacity
                      key={String(acc.account_id)}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: active
                            ? colors.isDark
                              ? '#2D6A4F'
                              : colors.primary
                            : colors.isDark
                            ? '#242426'
                            : colors.surface,
                          borderColor: active
                            ? colors.isDark
                              ? colors.secondary
                              : colors.primary
                            : colors.border,
                        },
                      ]}
                      onPress={() => setSelectedAccountId(acc.account_id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: isSaving }}
                      disabled={isSaving}
                      activeOpacity={0.7}
                    >
                      <CategoryIconBadge categoryOrType={acc.nama_akun} size={24} iconSize={12} borderRadius={6} />
                      <Text
                        style={[
                          styles.catChipText,
                          { color: active ? '#FFFFFF' : colors.textSecondary },
                          active && { fontFamily: FONT.bold },
                        ]}
                      >
                        {acc.nama_akun}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Input Tanggal via Kalender Dinamis */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tanggal Transaksi *</Text>
              <TouchableOpacity
                style={[
                  styles.datePickerBtn,
                  {
                    backgroundColor: isDark ? '#242426' : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => {
                  Keyboard.dismiss();
                  setIsCalendarOpen(true);
                }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="calendar-outline"
                  size={18}
                  color={colors.isDark ? colors.secondary : colors.primary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.datePickerText, { color: colors.textPrimary }]}>
                    {dateLabel}
                  </Text>
                </View>
                <Text style={[styles.changeDateText, { color: colors.secondary }]}>Ganti ›</Text>
              </TouchableOpacity>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              {/* Tombol Aksi */}
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[
                    styles.cancelBtn,
                    {
                      borderColor: colors.border,
                      backgroundColor: isDark ? '#242426' : colors.surface,
                    },
                  ]}
                  onPress={handleClose}
                  disabled={isSaving}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    { backgroundColor: isDark ? '#2D6A4F' : colors.primary, opacity: !selectedAccount || isSaving ? 0.5 : 1 },
                  ]}
                  onPress={handleSave}
                  disabled={!selectedAccount || isSaving}
                  activeOpacity={0.85}
                >
                  <Text style={styles.submitBtnText}>{isSaving ? 'Menyimpan…' : 'Simpan Transaksi'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>

        {/* Calendar Picker as an In-Modal Overlay */}
        {isCalendarOpen && (
          <CalendarDatePickerModal
            selectedDate={dateInfo.isoDate}
            onSelectDate={(result) => {
              setDateInfo(result);
              setIsCalendarOpen(false);
            }}
            onClose={() => setIsCalendarOpen(false)}
          />
        )}
      </View>
    </FinoraModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '92%',
    paddingTop: 20,
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontFamily: FONT.bold,
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    fontSize: 18,
  },
  body: {
    paddingBottom: 16,
  },
  typeToggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  typeBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
  },
  label: {
    fontFamily: FONT.medium,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    height: 46,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: FONT.regular,
    fontSize: 14,
  },
  currencyInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  currencyPrefix: {
    fontFamily: FONT.bold,
    fontSize: 15,
    marginRight: 8,
  },
  currencyInput: {
    flex: 1,
    fontFamily: FONT.bold,
    fontSize: 16,
    letterSpacing: 0.5,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  catChipText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    gap: 10,
  },
  datePickerText: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
  },
  changeDateText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
  },
  errorText: {
    fontFamily: FONT.semiBold,
    color: '#C53030',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 12,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  cancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  submitBtn: {
    flex: 2,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
