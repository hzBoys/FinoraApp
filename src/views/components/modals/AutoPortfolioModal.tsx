import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeContext } from '../../../context/ThemeContext';
import { LAYOUT } from '../../../constants/theme';
import { FONT } from '../../../constants/typography';
import { Account, AccountType } from '../../../models/types';
import {
  BRAND_PILLARS,
  pillarLabel,
  suggestPillar,
} from '../../../models/accountBrands';
import { OCRBalanceResult } from '../../../services/ocrService';
import {
  AutoPortfolioMode,
  AutoPortfolioStep,
  BALANCE_PHASES,
  BalancePhase,
} from '../../../controllers/useAutoPortfolioScan';
import { useAccountBrands } from '../../../controllers/useAccountBrands';
import { AiPhaseList } from './AiPhaseList';
import { FinoraModal, showFinoraToast } from '../feedback/FinoraFeedback';
import { formatRupiahInput, parseRupiahInput } from '../../../utils/currency';
import { CategoryIconBadge } from '../icons/CategoryIconBadge';

type AutoPortfolioModalProps = {
  visible: boolean;
  mode: AutoPortfolioMode;
  onChangeMode: (mode: AutoPortfolioMode) => void;
  step: AutoPortfolioStep;
  imageUri: string | null;
  extractedData: OCRBalanceResult | null;
  phase: BalancePhase;
  accounts: Account[];
  /** Connected brand accounts; pillar seed rows excluded. */
  accountCount: number;
  userId?: string | number;
  onClose: () => void;
  onLaunchCamera: () => void;
  onPickGallery: () => void;
  onConfirmBalance: (namaAkun: string, tipe: AccountType, nominalSaldo: number) => void;
  bottomSafeInset?: number;
};

export const AutoPortfolioModal: React.FC<AutoPortfolioModalProps> = ({
  visible,
  mode,
  onChangeMode,
  step,
  imageUri,
  extractedData,
  phase,
  accounts,
  accountCount,
  userId,
  onClose,
  onLaunchCamera,
  onPickGallery,
  onConfirmBalance,
  bottomSafeInset = LAYOUT.bottomSafeHeight,
}) => {
  const { colors } = useThemeContext();
  const brandStore = useAccountBrands(userId);

  // Review & Manual Management state
  const [namaAkun, setNamaAkun] = useState('BCA');
  const [tipe, setTipe] = useState<AccountType>('bank');
  const [saldoStr, setSaldoStr] = useState('');

  // Brand add/rename sheet state. null = closed.
  const [brandForm, setBrandForm] = useState<
    { mode: 'add'; name: string; tipe: AccountType } | { mode: 'rename'; original: string; name: string; tipe: AccountType } | null
  >(null);

  useEffect(() => {
    if (extractedData) {
      setNamaAkun(extractedData.nama_akun);
      setTipe(extractedData.tipe);
      setSaldoStr(formatRupiahInput(extractedData.saldo));
    }
  }, [extractedData]);

  useEffect(() => {
    if (visible && mode === 'manage' && step === 'idle') {
      const first = accounts[0];
      if (first) {
        setNamaAkun(first.nama_akun);
        setTipe(first.tipe);
        setSaldoStr(formatRupiahInput(first.saldo));
      } else {
        setNamaAkun('BCA');
        setTipe('bank');
        setSaldoStr('');
      }
      setBrandForm(null);
    }
  }, [visible, mode]);

  /**
   * Picking a brand is the identity step. The pillar follows the brand's
   * suggestion, but the user keeps the small segment below to override it —
   * "Jago" suggests Bank and can still be filed as E-Wallet.
   */
  const handleSelectBrand = (targetName: string, suggestedTipe: AccountType) => {
    setNamaAkun(targetName);
    setTipe(suggestedTipe);
    const existing = accounts.find(
      (a) => a.nama_akun.trim().toLowerCase() === targetName.trim().toLowerCase()
    );
    setSaldoStr(existing ? formatRupiahInput(existing.saldo) : '');
  };

  const openAddBrand = () =>
    setBrandForm({ mode: 'add', name: '', tipe: suggestPillar('') });

  const openRenameBrand = (brandName: string, brandTipe: AccountType) =>
    setBrandForm({ mode: 'rename', original: brandName, name: brandName, tipe: brandTipe });

  const submitBrandForm = () => {
    if (!brandForm) return;
    const result =
      brandForm.mode === 'add'
        ? brandStore.add(brandForm.name, brandForm.tipe)
        : brandStore.rename(brandForm.original, brandForm.name);

    if (!result.ok) {
      showFinoraToast({ title: 'Merk Tidak Tersimpan', message: result.error ?? 'Coba lagi.', variant: 'error' });
      return;
    }

    // Keep the selection on the brand the user just created or renamed.
    if (result.name) {
      setNamaAkun(result.name);
      if (brandForm.mode === 'add') setTipe(brandForm.tipe);
    }
    setBrandForm(null);
  };

  const confirmRemoveBrand = (brandName: string) => {
    const result = brandStore.remove(brandName, accounts);
    if (!result.ok) {
      showFinoraToast({ title: 'Merk Tidak Dapat Dihapus', message: result.error ?? 'Coba lagi.', variant: 'error' });
    }
  };

  const handleSave = () => {
    const cleanName = namaAkun.trim();
    const GENERIC = ['bank', 'ewallet', 'e-wallet', 'investasi'];
    if (!cleanName || GENERIC.includes(cleanName.toLowerCase())) {
      showFinoraToast({
        title: 'Nama Akun Tidak Valid',
        message: 'Gunakan nama spesifik, contoh: BCA, GoPay, Bibit.',
        variant: 'error',
      });
      return;
    }
    const num = parseRupiahInput(saldoStr);
    onConfirmBalance(cleanName, tipe, Math.max(0, num));
  };

  // The pillar is a label on the group heading and a suggestion chip here —
  // never a required first choice.
  const suggestion = useMemo(() => suggestPillar(namaAkun, brandStore.brands), [namaAkun, brandStore.brands]);
  const isOverridden = suggestion !== tipe;

  return (
    <FinoraModal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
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
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[styles.title, { color: colors.isDark ? '#FFFFFF' : colors.primary }]}>
                {step === 'processing'
                  ? 'Memproses Screenshot Saldo...'
                  : step === 'review'
                  ? 'Review Saldo Auto-Portfolio'
                  : 'Auto-Portfolio & Kelola Akun'}
              </Text>
              <Text style={[styles.subTitle, { color: colors.textSecondary }]}>
                {step === 'review'
                  ? 'Periksa nama akun, pilar, dan nominal sebelum sinkronisasi'
                  : 'Pindai screenshot m-Banking/E-Wallet atau kelola multi-akun'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.closeBtnContainer}
            >
              <Text style={[styles.closeIcon, { color: colors.textSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Mode Tabs (only shown when not mid-OCR processing/review) */}
          {step === 'idle' && (
            <View
              style={[
                styles.segmentRow,
                {
                  backgroundColor: colors.isDark ? '#242426' : colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.segmentBtn,
                  mode === 'scan' && {
                    backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary,
                  },
                ]}
                onPress={() => onChangeMode('scan')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="scan-outline"
                  size={14}
                  color={mode === 'scan' ? '#FFFFFF' : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: mode === 'scan' ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  Scan Saldo AI
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.segmentBtn,
                  mode === 'manage' && {
                    backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary,
                  },
                ]}
                onPress={() => onChangeMode('manage')}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="wallet-outline"
                  size={14}
                  color={mode === 'manage' ? '#FFFFFF' : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: mode === 'manage' ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  Kelola Akun ({accountCount})
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* MODE 1: SCAN SALDO AI (IDLE) */}
          {step === 'idle' && mode === 'scan' && (
            <View style={styles.body}>
              <View style={styles.actionButtonsCol}>
                <TouchableOpacity
                  style={[
                    styles.primaryPickBtn,
                    {
                      backgroundColor: colors.isDark ? '#1C4032' : '#F0FAF4',
                      borderColor: colors.isDark ? colors.secondary : '#B7E4C7',
                    },
                  ]}
                  onPress={onLaunchCamera}
                  activeOpacity={0.85}
                >
                  <View style={styles.appleSquircleCamera}>
                    <Ionicons name="camera" size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.pickBtnTitle,
                        { color: colors.isDark ? '#FFFFFF' : colors.primary },
                      ]}
                    >
                      Potret Layar Saldo via Kamera
                    </Text>
                    <Text style={[styles.pickBtnDesc, { color: colors.textSecondary }]}>
                      Arahkan kamera ke tampilan info saldo bank, e-wallet, atau investasi
                    </Text>
                  </View>
                  <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.secondaryPickBtn,
                    {
                      backgroundColor: colors.isDark ? '#242426' : colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                  onPress={onPickGallery}
                  activeOpacity={0.85}
                >
                  <View style={styles.appleSquircleGallery}>
                    <Ionicons name="images" size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.pickBtnTitle,
                        { color: colors.isDark ? '#FFFFFF' : colors.primary },
                      ]}
                    >
                      Unggah Screenshot Saldo
                    </Text>
                    <Text style={[styles.pickBtnDesc, { color: colors.textSecondary }]}>
                      Pilih screenshot m-Banking, GoPay, OVO, DANA, atau Bibit (JPEG/PNG ≤ 5 MB)
                    </Text>
                  </View>
                  <Text style={[styles.chevron, { color: colors.textMuted }]}>›</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* PROCESSING OCR */}
          {step === 'processing' && (
            <View style={styles.processingWrap}>
              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.previewImageSmall} />
              ) : null}
              <Text style={[styles.processingTitle, { color: colors.isDark ? '#FFFFFF' : colors.primary }]}>
                Mengekstrak Saldo via AI...
              </Text>
              <Text style={[styles.processingSub, { color: colors.textSecondary }]}>
                Mengenali penyedia akun (Bank / E-Wallet / Investasi) dan membaca nominal saldo utama
              </Text>

              {/* Honest phases: one flips per resolved await, no fake timer */}
              <AiPhaseList steps={BALANCE_PHASES} current={phase} />
            </View>
          )}

          {/* REVIEW HASIL SCAN ATAU MODE KELOLA MULTI-AKUN */}
          {(step === 'review' || (step === 'idle' && mode === 'manage')) && (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
              {step === 'review' && imageUri && (
                <View
                  style={[
                    styles.receiptPreviewCard,
                    {
                      backgroundColor: colors.isDark ? '#242426' : colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Image source={{ uri: imageUri }} style={styles.receiptThumb} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.badgeSuccess, { color: colors.incomeText }]}>
                      ✓ Saldo Terbaca AI
                      {extractedData?.processingTimeMs
                        ? ` (${(extractedData.processingTimeMs / 1000).toFixed(1)} dtk)`
                        : ''}
                    </Text>
                    <Text style={[styles.detectedText, { color: colors.textPrimary }]}>
                      Akun: {namaAkun} ({pillarLabel(tipe)})
                    </Text>
                    {extractedData?.ringkasan_ocr ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.detectedText, { color: colors.textSecondary, marginTop: 2 }]}
                      >
                        {extractedData.ringkasan_ocr}
                      </Text>
                    ) : null}
                  </View>
                </View>
              )}

              {/* The active-account list deliberately lives in Profil → Akun &
                  Portofolio now; this sheet only adds and scans. Showing it here
                  too would be the same data in two places. */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Pilih Merk Akun
              </Text>
              <Text style={[styles.hintText, { color: colors.textMuted }]}>
                Merk menentukan identitas akun. Pilar di atas tiap kelompok hanya penanda —
                kamu tetap bisa menggantinya di bawah.
              </Text>
              {brandStore.groups.map((group) => (
                <View key={group.tipe} style={{ marginBottom: 10 }}>
                  <Text style={[styles.presetGroupLabel, { color: colors.textMuted }]}>
                    {group.label}
                  </Text>
                  <View style={styles.catGrid}>
                    {group.brands.map((brand) => {
                      const active =
                        namaAkun.trim().toLowerCase() === brand.name.toLowerCase();
                      return (
                        <TouchableOpacity
                          key={brand.name}
                          style={[
                            styles.catChip,
                            {
                              backgroundColor: active
                                ? colors.isDark ? '#2D6A4F' : colors.primary
                                : colors.isDark ? '#242426' : colors.surface,
                              borderColor: active
                                ? colors.isDark ? colors.secondary : colors.primary
                                : colors.border,
                            },
                          ]}
                          onPress={() => handleSelectBrand(brand.name, brand.tipe)}
                          onLongPress={
                            brand.custom ? () => openRenameBrand(brand.name, brand.tipe) : undefined
                          }
                          activeOpacity={0.75}
                        >
                          <CategoryIconBadge
                            categoryOrType={brand.name}
                            size={20}
                            iconSize={11}
                            borderRadius={6}
                          />
                          <Text
                            style={[
                              styles.catChipText,
                              { color: active ? '#FFFFFF' : colors.textSecondary },
                              active && { fontFamily: FONT.bold },
                            ]}
                          >
                            {brand.name}
                          </Text>
                          {brand.custom && (
                            <View style={styles.customDot} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}

              <TouchableOpacity
                style={[
                  styles.catChip,
                  styles.addBrandChip,
                  { borderColor: colors.border, backgroundColor: 'transparent' },
                ]}
                onPress={openAddBrand}
                activeOpacity={0.75}
              >
                <Ionicons name="add" size={14} color={colors.textSecondary} />
                <Text style={[styles.catChipText, { color: colors.textSecondary }]}>
                  Tambah merk
                </Text>
              </TouchableOpacity>

              {/* Custom brands are the only editable ones; long-press renames,
                  the trash chip removes. Presets never show these controls. */}
              {brandStore.customBrands.length > 0 && (
                <View style={{ marginBottom: 4 }}>
                  <Text style={[styles.presetGroupLabel, { color: colors.textMuted }]}>
                    Merk Buatanmu
                  </Text>
                  {brandStore.customBrands.map((brand) => (
                    <View
                      key={brand.name}
                      style={[styles.customBrandRow, { borderColor: colors.border }]}
                    >
                      <CategoryIconBadge
                        categoryOrType={brand.name}
                        size={24}
                        iconSize={12}
                        borderRadius={7}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.accountRowName, { color: colors.textPrimary }]}>
                          {brand.name}
                        </Text>
                        <Text style={[styles.accountRowType, { color: colors.textMuted }]}>
                          Saran pilar: {pillarLabel(brand.tipe)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => openRenameBrand(brand.name, brand.tipe)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={styles.brandActionBtn}
                      >
                        <Ionicons name="pencil-outline" size={16} color={colors.textSecondary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => confirmRemoveBrand(brand.name)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        style={styles.brandActionBtn}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.expenseText} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              {/* Add / rename sheet, inline so it does not stack a third modal. */}
              {brandForm && (
                <View
                  style={[
                    styles.brandFormBox,
                    {
                      backgroundColor: colors.isDark ? '#242426' : colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.brandFormTitle, { color: colors.textPrimary }]}>
                    {brandForm.mode === 'add' ? 'Tambah Merk Baru' : 'Ubah Nama Merk'}
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        color: colors.textPrimary,
                      },
                    ]}
                    value={brandForm.name}
                    onChangeText={(name) =>
                      setBrandForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              name,
                              // Only the add form follows the name with a fresh
                              // suggestion; a rename keeps the chosen pillar.
                              tipe:
                                prev.mode === 'add' ? suggestPillar(name, brandStore.brands) : prev.tipe,
                            }
                          : prev
                      )
                    }
                    placeholder="Contoh: Jago, SeaBank, Pluang..."
                    placeholderTextColor={colors.textMuted}
                    autoFocus
                  />

                  {brandForm.mode === 'add' && (
                    <>
                      <Text style={[styles.brandFormSuggestion, { color: colors.textMuted }]}>
                        Saran pilar: {pillarLabel(brandForm.tipe)} — boleh diubah
                      </Text>
                      <View style={styles.pillarSegmentRow}>
                        {BRAND_PILLARS.map((p) => {
                          const active = brandForm.tipe === p.key;
                          return (
                            <TouchableOpacity
                              key={p.key}
                              style={[
                                styles.pillarSegmentBtn,
                                {
                                  backgroundColor: active
                                    ? colors.isDark ? '#2D6A4F' : colors.primary
                                    : 'transparent',
                                  borderColor: active
                                    ? colors.isDark ? colors.secondary : colors.primary
                                    : colors.border,
                                },
                              ]}
                              onPress={() =>
                                setBrandForm((prev) => (prev ? { ...prev, tipe: p.key } : prev))
                              }
                              activeOpacity={0.8}
                            >
                              <Text
                                style={[
                                  styles.pillarSegmentText,
                                  { color: active ? '#FFFFFF' : colors.textSecondary },
                                ]}
                              >
                                {p.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </>
                  )}

                  <View style={styles.brandFormActions}>
                    <TouchableOpacity
                      style={[styles.brandFormBtn, { borderColor: colors.border }]}
                      onPress={() => setBrandForm(null)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.brandFormBtnText, { color: colors.textSecondary }]}>
                        Batal
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.brandFormBtn,
                        styles.brandFormBtnPrimary,
                        { backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary },
                      ]}
                      onPress={submitBrandForm}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.brandFormBtnText, { color: '#FFFFFF' }]}>
                        {brandForm.mode === 'add' ? 'Tambah Merk' : 'Simpan Nama'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Nama Akun *
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.isDark ? '#242426' : colors.surface,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                  },
                ]}
                value={namaAkun}
                onChangeText={setNamaAkun}
                placeholder="Contoh: BCA, Mandiri, GoPay, OVO, Bibit..."
                placeholderTextColor={colors.textMuted}
              />

              {/* Pilar: a discreet segment with the suggestion pre-filled, not a
                  required chip row. It still drives accounts.tipe. */}
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Pilar Portofolio
                {isOverridden ? ' (diubah dari saran)' : ` (saran: ${pillarLabel(suggestion)})`}
              </Text>
              <View style={styles.pillarSegmentRow}>
                {BRAND_PILLARS.map((p) => {
                  const active = tipe === p.key;
                  return (
                    <TouchableOpacity
                      key={p.key}
                      style={[
                        styles.pillarSegmentBtn,
                        {
                          backgroundColor: active
                            ? colors.isDark ? '#2D6A4F' : colors.primary
                            : 'transparent',
                          borderColor: active
                            ? colors.isDark ? colors.secondary : colors.primary
                            : colors.border,
                        },
                      ]}
                      onPress={() => setTipe(p.key)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.pillarSegmentText,
                          { color: active ? '#FFFFFF' : colors.textSecondary },
                        ]}
                      >
                        {p.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Nominal Saldo Aktif (Rp) *
              </Text>
              <View
                style={[
                  styles.currencyInputWrap,
                  {
                    backgroundColor: colors.isDark ? '#242426' : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.currencyPrefix, { color: colors.textSecondary }]}>Rp</Text>
                <TextInput
                  style={[styles.currencyInput, { color: colors.textPrimary }]}
                  value={saldoStr}
                  onChangeText={(t) => setSaldoStr(formatRupiahInput(t))}
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[
                    styles.cancelBtn,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.isDark ? '#242426' : colors.surface,
                    },
                  ]}
                  onPress={onClose}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    { backgroundColor: colors.isDark ? '#2D6A4F' : colors.primary },
                  ]}
                  onPress={handleSave}
                  activeOpacity={0.85}
                >
                  <Text style={styles.submitBtnText}>
                    {step === 'review' ? 'Konfirmasi & Simpan' : 'Simpan Saldo Akun'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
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
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  title: {
    fontFamily: FONT.bold,
    fontSize: 18,
    fontWeight: '700',
  },
  subTitle: {
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 2,
  },
  closeBtnContainer: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIcon: {
    fontSize: 18,
  },
  segmentRow: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 6,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segmentText: {
    fontFamily: FONT.semiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  body: {
    paddingBottom: 16,
  },
  actionButtonsCol: {
    gap: 12,
    paddingVertical: 8,
  },
  primaryPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 14,
  },
  secondaryPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 14,
  },
  appleSquircleCamera: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#34C759',
    alignItems: 'center',
    justifyContent: 'center',
  },
  appleSquircleGallery: {
    width: 38,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#007AFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickBtnTitle: {
    fontFamily: FONT.bold,
    fontSize: 15,
    fontWeight: '700',
  },
  pickBtnDesc: {
    fontFamily: FONT.regular,
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  chevron: {
    fontSize: 22,
  },
  processingWrap: {
    alignItems: 'center',
    paddingVertical: 36,
  },
  previewImageSmall: {
    width: 80,
    height: 100,
    borderRadius: 10,
    marginBottom: 16,
  },
  processingTitle: {
    fontFamily: FONT.bold,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 6,
  },
  processingSub: {
    fontFamily: FONT.regular,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 20,
  },
  receiptPreviewCard: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  receiptThumb: {
    width: 50,
    height: 64,
    borderRadius: 8,
  },
  badgeSuccess: {
    fontFamily: FONT.bold,
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 3,
  },
  detectedText: {
    fontFamily: FONT.medium,
    fontSize: 12,
  },
  accountListBox: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 8,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  accountRowName: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
  },
  accountRowType: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  accountRowBalance: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  label: {
    fontFamily: FONT.medium,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 6,
    marginTop: 8,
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
  presetGroupLabel: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 6,
    marginTop: 2,
  },
  hintText: {
    fontFamily: FONT.regular,
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 8,
  },
  customDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#52B788',
  },
  addBrandChip: {
    borderStyle: 'dashed',
  },
  customBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  brandActionBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandFormBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
    marginBottom: 8,
  },
  brandFormTitle: {
    fontFamily: FONT.bold,
    fontSize: 13,
    fontWeight: '700',
  },
  brandFormSuggestion: {
    fontFamily: FONT.regular,
    fontSize: 11,
  },
  pillarSegmentRow: {
    flexDirection: 'row',
    gap: 6,
  },
  pillarSegmentBtn: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillarSegmentText: {
    fontFamily: FONT.semiBold,
    fontSize: 11,
    fontWeight: '600',
  },
  brandFormActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  brandFormBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandFormBtnPrimary: {
    borderWidth: 0,
  },
  brandFormBtnText: {
    fontFamily: FONT.semiBold,
    fontSize: 13,
    fontWeight: '600',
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
