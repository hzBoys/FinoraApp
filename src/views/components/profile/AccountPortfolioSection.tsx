import React, { useCallback, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { FONT } from '../../../constants/typography';
import { Account } from '../../../models/types';
import { pillarLabel } from '../../../models/accountBrands';
import { renderableAccounts } from '../../../models/accountSelection';
import { formatRupiahInput, parseRupiahInput } from '../../../utils/currency';
import { CategoryIconBadge } from '../icons/CategoryIconBadge';
import { showFinoraDialog, showFinoraToast } from '../feedback/FinoraFeedback';

export type PortfolioAccountActions = {
  onUpdateBalance: (namaAkun: string, saldo: number) => Promise<unknown> | void;
  onRename: (accountId: number | string, nextName: string) => { ok: boolean; error?: string };
  onArchive: (namaAkun: string) => void;
  onRestore: (namaAkun: string) => void;
};

type Props = PortfolioAccountActions & {
  accounts: Account[];
  isArchived: (namaAkun: string) => boolean;
  onAddAccount: () => void;
};

/**
 * "Akun & Portofolio": the only place the account list lives. The auto-portfolio
 * sheet adds accounts, this manages them.
 */
export const AccountPortfolioSection: React.FC<Props> = ({
  accounts,
  isArchived,
  onAddAccount,
  onUpdateBalance,
  onRename,
  onArchive,
  onRestore,
}) => {
  const { colors } = useThemeContext();
  const [editing, setEditing] = useState<{ namaAkun: string; mode: 'saldo' | 'nama' } | null>(null);
  const [inputValue, setInputValue] = useState('');

  // Pillar-named seed rows (Bank/E-Wallet/Investasi) are display-only filtered
  // here; they stay in state and in the dashboard totals.
  const { active, archived } = useMemo(
    () => renderableAccounts(accounts, isArchived),
    [accounts, isArchived]
  );

  const openSaldo = useCallback((acc: Account) => {
    setEditing({ namaAkun: acc.nama_akun, mode: 'saldo' });
    setInputValue(formatRupiahInput(acc.saldo));
  }, []);

  const openRename = useCallback((acc: Account) => {
    setEditing({ namaAkun: acc.nama_akun, mode: 'nama' });
    setInputValue(acc.nama_akun);
  }, []);

  const closeEditor = () => {
    setEditing(null);
    setInputValue('');
  };

  const submitEditor = () => {
    if (!editing) return;
    const acc = accounts.find((a) => a.nama_akun === editing.namaAkun);
    if (!acc) {
      closeEditor();
      return;
    }

    if (editing.mode === 'saldo') {
      const amount = parseRupiahInput(inputValue);
      if (amount < 0) {
        showFinoraToast({ title: 'Saldo Tidak Valid', message: 'Saldo tidak boleh negatif.', variant: 'error' });
        return;
      }
      // Explicit action: the sheet closes on tap, the row updates optimistically.
      void onUpdateBalance(acc.nama_akun, amount);
      closeEditor();
      return;
    }

    const result = onRename(acc.account_id, inputValue);
    if (!result.ok) {
      showFinoraToast({ title: 'Nama Tidak Tersimpan', message: result.error ?? 'Coba lagi.', variant: 'error' });
      return;
    }
    closeEditor();
  };

  const confirmArchive = useCallback((acc: Account) => {
    showFinoraDialog({
      title: 'Arsipkan Akun',
      message: `"${acc.nama_akun}" tidak lagi dihitung di total saldo dan tidak muncul saat mencatat transaksi. Riwayat transaksinya tetap aman dan bisa dipulihkan kapan saja.`,
      confirmLabel: 'Arsipkan',
      cancelLabel: 'Batal',
      destructive: true,
      onConfirm: () => onArchive(acc.nama_akun),
    });
  }, [onArchive]);

  const renderRow = (acc: Account, archivedRow: boolean) => {
    const isEditingThis = editing?.namaAkun === acc.nama_akun;
    return (
      <View key={String(acc.account_id)}>
        <PortfolioAccountRow
          acc={acc}
          archivedRow={archivedRow}
          openSaldo={openSaldo}
          openRename={openRename}
          confirmArchive={confirmArchive}
          onRestore={onRestore}
        />

        {isEditingThis && (
          <View
            style={[
              styles.editorBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.editorLabel, { color: colors.textSecondary }]}>
              {editing.mode === 'saldo' ? 'Saldo terbaru' : 'Nama akun baru'}
            </Text>
            <TextInput
              style={[
                styles.editorInput,
                { backgroundColor: colors.card, borderColor: colors.border, color: colors.textPrimary },
              ]}
              value={inputValue}
              onChangeText={
                editing.mode === 'saldo'
                  ? (t) => setInputValue(formatRupiahInput(t))
                  : setInputValue
              }
              keyboardType={editing.mode === 'saldo' ? 'number-pad' : 'default'}
              autoFocus
              placeholder={editing.mode === 'saldo' ? '0' : acc.nama_akun}
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.editorActions}>
              <TouchableOpacity
                style={[styles.editorBtn, { borderColor: colors.border }]}
                onPress={closeEditor}
                activeOpacity={0.75}
              >
                <Text style={[styles.editorBtnText, { color: colors.textSecondary }]}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.editorBtn,
                  styles.editorBtnPrimary,
                  { backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary },
                ]}
                onPress={submitEditor}
                activeOpacity={0.85}
              >
                <Text style={[styles.editorBtnText, { color: '#FFFFFF' }]}>Simpan</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={[styles.groupTitle, { color: colors.textSecondary }]}>
          Akun &amp; Portofolio
        </Text>
        <TouchableOpacity onPress={onAddAccount} activeOpacity={0.7} style={styles.addBtn}>
          <Ionicons name="add" size={14} color={colors.primary} />
          <Text style={[styles.addBtnText, { color: colors.primary }]}>Tambah</Text>
        </TouchableOpacity>
      </View>

      {active.length === 0 && archived.length === 0 ? (
        <View style={[styles.emptyBox, { borderColor: colors.border }]}>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            Belum ada akun. Tambahkan akun pertamamu untuk mulai mengonsolidasikan saldo.
          </Text>
        </View>
      ) : (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {active.map((acc, idx) => (
            <View
              key={String(acc.account_id)}
              style={idx < active.length - 1 && [styles.divider, { borderBottomColor: colors.border }]}
            >
              {renderRow(acc, false)}
            </View>
          ))}
        </View>
      )}

      {archived.length > 0 && (
        <>
          <Text style={[styles.subGroupTitle, { color: colors.textMuted }]}>Terarsip</Text>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {archived.map((acc, idx) => (
              <View
                key={String(acc.account_id)}
                style={idx < archived.length - 1 && [styles.divider, { borderBottomColor: colors.border }]}
              >
                {renderRow(acc, true)}
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
};

const PortfolioAccountRow = React.memo(function PortfolioAccountRow({
  acc, archivedRow, openSaldo, openRename, confirmArchive, onRestore,
}: {
  acc: Account;
  archivedRow: boolean;
  openSaldo: (account: Account) => void;
  openRename: (account: Account) => void;
  confirmArchive: (account: Account) => void;
  onRestore: PortfolioAccountActions['onRestore'];
}) {
  const { colors } = useThemeContext();
  return (
    <>
      <View style={styles.row}>
        <CategoryIconBadge categoryOrType={acc.nama_akun} size={32} iconSize={15} />

        <View style={styles.rowMain}>
          <View style={styles.nameLine}>
            <Text
              numberOfLines={1}
              style={[
                styles.name,
                { color: archivedRow ? colors.textMuted : colors.textPrimary },
              ]}
            >
              {acc.nama_akun}
            </Text>
            {archivedRow && (
              <View style={[styles.archivedBadge, { backgroundColor: colors.warningBg }]}>
                <Text style={[styles.archivedBadgeText, { color: colors.warningText }]}>
                  Terarsip
                </Text>
              </View>
            )}
          </View>
          {/* Pillar is a label here, deliberately not a tappable chip. */}
          <Text style={[styles.pillar, { color: colors.textMuted }]}>
            {pillarLabel(acc.tipe)}
          </Text>
        </View>

        <Text
          style={[
            styles.balance,
            { color: archivedRow ? colors.textMuted : colors.textPrimary },
          ]}
        >
          Rp{acc.saldo.toLocaleString('id-ID')}
        </Text>
      </View>

      <View style={styles.actionRow}>
          {archivedRow ? (
            <TouchableOpacity
              style={[styles.actionChip, { borderColor: colors.border }]}
              onPress={() => onRestore(acc.nama_akun)}
              activeOpacity={0.75}
            >
              <Ionicons name="refresh" size={12} color={colors.textSecondary} />
              <Text style={[styles.actionChipText, { color: colors.textSecondary }]}>
                Pulihkan
              </Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.actionChip, { borderColor: colors.border }]}
                onPress={() => openSaldo(acc)}
                activeOpacity={0.75}
              >
                <Ionicons name="cash-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.actionChipText, { color: colors.textSecondary }]}>
                  Ubah saldo
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionChip, { borderColor: colors.border }]}
                onPress={() => openRename(acc)}
                activeOpacity={0.75}
              >
                <Ionicons name="pencil-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.actionChipText, { color: colors.textSecondary }]}>
                  Ganti nama
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionChip, { borderColor: colors.border }]}
                onPress={() => confirmArchive(acc)}
                activeOpacity={0.75}
              >
                <Ionicons name="archive-outline" size={12} color={colors.textSecondary} />
                <Text style={[styles.actionChipText, { color: colors.textSecondary }]}>
                  Arsipkan
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
    </>
  );
});

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  subGroupTitle: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  addBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  divider: {
    borderBottomWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontFamily: FONT.semiBold,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  archivedBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 9999,
  },
  archivedBadgeText: {
    fontFamily: FONT.semiBold,
    fontSize: 9,
    fontWeight: '600',
  },
  pillar: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  balance: {
    fontFamily: FONT.bold,
    fontSize: 14,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingBottom: 12,
    paddingTop: 8,
    paddingLeft: 42,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  actionChipText: {
    fontFamily: FONT.medium,
    fontSize: 11,
  },
  editorBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    marginBottom: 12,
  },
  editorLabel: {
    fontFamily: FONT.medium,
    fontSize: 11,
  },
  editorInput: {
    height: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontFamily: FONT.regular,
    fontSize: 14,
  },
  editorActions: {
    flexDirection: 'row',
    gap: 8,
  },
  editorBtn: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorBtnPrimary: {
    borderWidth: 0,
  },
  editorBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 16,
  },
  emptyText: {
    fontFamily: FONT.regular,
    fontSize: 12,
    lineHeight: 17,
  },
});
