import { useCallback, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { Account, AccountType } from '../models/types';
import { validateReceiptFile } from './services/magicReceiptService';
import {
  OCRBalanceResult,
  processPortfolioWithOCR,
} from '../services/ocrService';
import { isSupabaseConfigured } from '../services/supabase';
import { resolveImagePayload, storageService } from '../services/db/storageService';
import { scanService } from '../services/db/scanService';
import { showFinoraDialog, showFinoraToast } from '../views/components/feedback/FinoraFeedback';

export type AutoPortfolioStep = 'idle' | 'processing' | 'review';
export type AutoPortfolioMode = 'scan' | 'manage';

/** Real pipeline phases — the UI renders these instead of a fake count-up timer. */
export type BalancePhase = 'reading' | 'analyzing' | 'saving';

export const BALANCE_PHASES: { key: BalancePhase; label: string }[] = [
  { key: 'reading', label: 'Membaca file screenshot' },
  { key: 'analyzing', label: 'AI membaca nama akun dan saldo' },
  { key: 'saving', label: 'Menyimpan hasil pemindaian' },
];

const MOCK_BALANCE_SAMPLES: OCRBalanceResult[] = [
  { nama_akun: 'BCA', tipe: 'bank', saldo: 4250000, ringkasan_ocr: 'myBCA Info Saldo Rp 4.250.000' },
  { nama_akun: 'GoPay', tipe: 'ewallet', saldo: 685000, ringkasan_ocr: 'GoPay Saldo Utama Rp 685.000' },
  { nama_akun: 'Bibit', tipe: 'investasi', saldo: 3150000, ringkasan_ocr: 'Portofolio Bibit Reksadana Rp 3.150.000' },
];

/** Demo-only sample pick, kept out of the hook body so it is not run during render. */
function pickMockBalanceSample(): OCRBalanceResult {
  return MOCK_BALANCE_SAMPLES[Math.floor(Math.random() * MOCK_BALANCE_SAMPLES.length)];
}

export function useAutoPortfolioScan(
  onBalanceSaved: (namaAkun: string, tipe: AccountType, nominalSaldo: number) => Promise<Account | null> | void,
  userId?: string | number
) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<AutoPortfolioMode>('scan');
  const [step, setStep] = useState<AutoPortfolioStep>('idle');
  const [balanceImageUri, setBalanceImageUri] = useState<string | null>(null);
  const [extractedBalance, setExtractedBalance] = useState<OCRBalanceResult | null>(null);
  const [ocrPhase, setOcrPhase] = useState<BalancePhase>('reading');

  const reset = () => {
    setIsOpen(false);
    setMode('scan');
    setStep('idle');
    setBalanceImageUri(null);
    setExtractedBalance(null);
    setOcrPhase('reading');
  };

  const openModal = useCallback((initialMode: AutoPortfolioMode = 'scan') => {
    setMode(initialMode);
    setStep('idle');
    setIsOpen(true);
  }, []);

  const processBalanceAsset = async (
    imageUri: string,
    providedBase64?: string | null,
    providedMimeType?: string | null,
    providedFileSize?: number | null
  ) => {
    const isRemoteUser = typeof userId === 'string' && userId.includes('-');
    const mimeCandidate =
      providedMimeType || (imageUri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');

    if (providedFileSize && providedFileSize > 0) {
      const check = validateReceiptFile(providedFileSize, mimeCandidate);
      if (!check.valid) {
        showFinoraToast({ title: 'File Tidak Valid', message: check.error ?? 'Format atau ukuran file tidak didukung.', variant: 'error' });
        return;
      }
    }

    setBalanceImageUri(imageUri);
    setStep('processing');
    setOcrPhase('reading');

    try {
      const imagePayload = await resolveImagePayload(imageUri, providedBase64, mimeCandidate);
      if (!imagePayload) {
        throw new Error('Gagal membaca file screenshot dari perangkat.');
      }

      const sizeValidation = validateReceiptFile(
        providedFileSize ?? imagePayload.sizeBytes,
        imagePayload.mimeType
      );
      if (!sizeValidation.valid) {
        setStep('idle');
        setOcrPhase('reading');
        showFinoraToast({ title: 'File Tidak Valid', message: sizeValidation.error ?? 'Format atau ukuran file tidak didukung.', variant: 'error' });
        return;
      }

      if (!isSupabaseConfigured) {
        if (!isRemoteUser) {
          setExtractedBalance(pickMockBalanceSample());
          setStep('review');
          return;
        }
        throw new Error('Layanan OCR server belum terkonfigurasi.');
      }

      setOcrPhase('analyzing');
      const [ocrOutcome, uploadOutcome] = await Promise.allSettled([
        processPortfolioWithOCR(imagePayload.base64, imagePayload.mimeType),
        isRemoteUser
          ? storageService.uploadReceiptImage(
              userId as string,
              imagePayload.base64,
              imagePayload.mimeType,
              'saldo'
            )
          : Promise.resolve(null),
      ]);

      const uploadedFileUrl = uploadOutcome.status === 'fulfilled' ? uploadOutcome.value : null;

      if (ocrOutcome.status === 'rejected') {
        const errMsg = ocrOutcome.reason?.message || 'Gagal mengekstrak saldo dengan AI.';
        setStep('idle');
        setOcrPhase('reading');
        // Scan log is best-effort telemetry; it must not replace the real error.
        if (isRemoteUser) {
          void scanService.createScanLog({
            userId: userId as string,
            jenisScan: 'saldo',
            fileUrl: uploadedFileUrl,
            teksOcr: errMsg,
            status: 'failed',
          });
        }
        showFinoraDialog({
          title: 'Pemindaian Saldo Gagal',
          message: errMsg,
          confirmLabel: 'Coba Lagi',
          cancelLabel: 'Tutup',
          onConfirm: () => {
            void processBalanceAsset(imageUri, providedBase64, providedMimeType, providedFileSize);
          },
        });
        return;
      }

      const aiResult = ocrOutcome.value;
      const pillarLabel =
        aiResult.tipe === 'ewallet'
          ? 'E-Wallet'
          : aiResult.tipe === 'investasi'
          ? 'Investasi'
          : 'Bank';

      let scanId: string | null = null;
      if (isRemoteUser) {
        setOcrPhase('saving');
        scanId = await scanService.createScanLog({
          userId: userId as string,
          jenisScan: 'saldo',
          fileUrl: uploadedFileUrl,
          teksOcr: aiResult.ringkasan_ocr,
          merchantExtracted: aiResult.nama_akun,
          nominalExtracted: aiResult.saldo,
          kategoriExtracted: 'Portofolio',
          metodeExtracted: pillarLabel,
          processingTimeMs: aiResult.processingTimeMs,
          status: 'success',
        });
      }

      setExtractedBalance({
        nama_akun: aiResult.nama_akun,
        tipe: aiResult.tipe,
        saldo: aiResult.saldo,
        ringkasan_ocr: aiResult.ringkasan_ocr,
        processingTimeMs: aiResult.processingTimeMs,
        scanId,
        fileUrl: uploadedFileUrl,
      });
      setStep('review');
    } catch (err: any) {
      setStep('idle');
      setOcrPhase('reading');
      showFinoraDialog({
        title: 'Pemindaian Saldo Gagal',
        message: err?.message || 'Pastikan screenshot menampilkan nama aplikasi dan nominal saldo dengan jelas.',
        confirmLabel: 'Coba Lagi',
        cancelLabel: 'Tutup',
        onConfirm: () => {
          void processBalanceAsset(imageUri, providedBase64, providedMimeType, providedFileSize);
        },
      });
    }
  };

  const handlePickGallery = async () => {
    if (ImagePicker && ImagePicker.launchImageLibraryAsync) {
      try {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showFinoraToast({
            title: 'Izin Ditolak',
            message: 'Finora membutuhkan akses galeri untuk membaca screenshot saldo.',
            variant: 'error',
          });
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.7,
          base64: true,
        });
        if (!result.canceled && result.assets && result.assets.length > 0) {
          const asset = result.assets[0];
          await processBalanceAsset(
            asset.uri,
            asset.base64,
            asset.mimeType ?? 'image/jpeg',
            asset.fileSize ?? null
          );
        }
      } catch {
        showFinoraToast({ title: 'Gagal', message: 'Terjadi kendala saat membuka galeri foto.', variant: 'error' });
      }
    } else {
      showFinoraToast({ title: 'Tidak Didukung', message: 'Fitur galeri tidak tersedia pada perangkat ini.', variant: 'error' });
    }
  };

  const handleLaunchCamera = async () => {
    if (ImagePicker && ImagePicker.launchCameraAsync) {
      try {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          showFinoraToast({
            title: 'Izin Kamera',
            message: 'Finora membutuhkan izin kamera untuk memotret layar saldo.',
            variant: 'error',
          });
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          allowsEditing: false,
          quality: 0.7,
          base64: true,
        });
        if (!result.canceled && result.assets && result.assets.length > 0) {
          const asset = result.assets[0];
          await processBalanceAsset(
            asset.uri,
            asset.base64,
            asset.mimeType ?? 'image/jpeg',
            asset.fileSize ?? null
          );
        }
      } catch {
        showFinoraToast({ title: 'Gagal', message: 'Kamera tidak dapat diakses.', variant: 'error' });
      }
    } else {
      showFinoraToast({ title: 'Tidak Didukung', message: 'Fitur kamera tidak tersedia pada perangkat ini.', variant: 'error' });
    }
  };

  const confirmAndSaveBalance = async (
    namaAkun: string,
    tipe: AccountType,
    nominalSaldo: number
  ) => {
    const cleanName = namaAkun.trim() || 'Bank';
    const safeNominal = Math.max(0, Math.round(nominalSaldo));
    reset();
    await onBalanceSaved(cleanName, tipe, safeNominal);
    showFinoraToast({
      title: 'Portofolio Diperbarui',
      message: `Saldo akun "${cleanName}" berhasil disinkronkan menjadi Rp${safeNominal.toLocaleString('id-ID')}.`,
      variant: 'success',
    });
  };

  return {
    isOpen,
    setIsOpen,
    openModal,
    mode,
    setMode,
    step,
    setStep,
    balanceImageUri,
    extractedBalance,
    ocrPhase,
    reset,
    handlePickGallery,
    handleLaunchCamera,
    confirmAndSaveBalance,
  };
}
