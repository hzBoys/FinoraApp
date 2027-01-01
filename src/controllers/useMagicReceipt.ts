import { useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { Tx } from '../models/types';
import {
  extractMockReceipt,
  OCRReceiptResult,
  validateReceiptFile,
} from './services/magicReceiptService';
import { processReceiptWithOCR } from '../services/ocrService';
import { isSupabaseConfigured } from '../services/supabase';
import { resolveImagePayload, storageService } from '../services/db/storageService';
import { scanService } from '../services/db/scanService';
import { showFinoraDialog, showFinoraToast } from '../views/components/feedback/FinoraFeedback';

export type MagicReceiptStep = 'idle' | 'processing' | 'review';

/**
 * Real pipeline phases, in order. The UI renders these instead of a fake
 * count-up timer: each phase flips only when the matching await resolves.
 */
export type ReceiptPhase = 'reading' | 'analyzing' | 'saving';

export const RECEIPT_PHASES: { key: ReceiptPhase; label: string }[] = [
  { key: 'reading', label: 'Membaca file gambar' },
  { key: 'analyzing', label: 'AI membaca struk (tanggal, nominal, merchant)' },
  { key: 'saving', label: 'Menyimpan hasil pemindaian' },
];

export function useMagicReceipt(
  onTransactionSaved: (tx: Tx) => Promise<{ transactionId: string | null } | null>,
  userId?: string | number
) {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState<MagicReceiptStep>('idle');
  const [receiptImageUri, setReceiptImageUri] = useState<string | null>(null);
  const [extractedData, setExtractedData] = useState<OCRReceiptResult | null>(null);
  const [ocrPhase, setOcrPhase] = useState<ReceiptPhase>('reading');
  const lastScanIdRef = useRef<string | null>(null);

  const reset = () => {
    setIsOpen(false);
    setStep('idle');
    setReceiptImageUri(null);
    setExtractedData(null);
    setOcrPhase('reading');
    lastScanIdRef.current = null;
  };

  const processReceiptAsset = async (
    imageUri: string,
    providedBase64?: string | null,
    providedMimeType?: string | null,
    providedFileSize?: number | null
  ) => {
    const isRemoteUser = typeof userId === 'string' && userId.includes('-');
    const mimeCandidate = providedMimeType || (imageUri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');

    if (providedFileSize && providedFileSize > 0) {
      const check = validateReceiptFile(providedFileSize, mimeCandidate);
      if (!check.valid) {
        showFinoraToast({ title: 'File Tidak Valid', message: check.error ?? 'Format atau ukuran file tidak didukung.', variant: 'error' });
        return;
      }
    }

    setReceiptImageUri(imageUri);
    setStep('processing');
    setOcrPhase('reading');
    lastScanIdRef.current = null;

    try {
      const imagePayload = await resolveImagePayload(imageUri, providedBase64, mimeCandidate);
      if (!imagePayload) {
        throw new Error('Gagal membaca file gambar dari perangkat.');
      }

      const sizeValidation = validateReceiptFile(
        providedFileSize ?? imagePayload.sizeBytes,
        imagePayload.mimeType
      );
      if (!sizeValidation.valid) {
        setStep('idle');
        showFinoraToast({ title: 'File Tidak Valid', message: sizeValidation.error ?? 'Format atau ukuran file tidak didukung.', variant: 'error' });
        return;
      }

      // Offline Demo Account fallback if Supabase server is not configured
      if (!isSupabaseConfigured) {
        if (!isRemoteUser) {
          setExtractedData(extractMockReceipt());
          setStep('review');
          return;
        }
        throw new Error('Layanan OCR server belum terkonfigurasi.');
      }

      // ponytail: the `receipts` storage bucket does not exist yet, so upload is
      // best-effort and never blocks or fails the OCR path. Create the bucket when
      // scan receipts need to be re-openable from history.
      setOcrPhase('analyzing');
      const [ocrOutcome, uploadOutcome] = await Promise.allSettled([
        processReceiptWithOCR(imagePayload.base64, imagePayload.mimeType),
        isRemoteUser
          ? storageService.uploadReceiptImage(userId as string, imagePayload.base64, imagePayload.mimeType)
          : Promise.resolve(null),
      ]);

      if (uploadOutcome.status === 'rejected') {
        console.warn('Magic receipt upload skipped:', uploadOutcome.reason?.message);
      }
      const uploadedFileUrl =
        uploadOutcome.status === 'fulfilled' ? uploadOutcome.value : null;

      if (ocrOutcome.status === 'rejected') {
        const errMsg =
          ocrOutcome.reason?.message || 'Gagal mengekstrak teks struk dengan AI.';
        setStep('idle');
        // Scan log is best-effort telemetry; it must not replace the real error.
        if (isRemoteUser) {
          void scanService.createScanLog({
            userId: userId as string,
            jenisScan: 'struk',
            fileUrl: uploadedFileUrl,
            teksOcr: errMsg,
            status: 'failed',
          });
        }
        setStep('idle');
        showFinoraDialog({
          title: 'Pemindaian Struk Gagal',
          message: errMsg,
          confirmLabel: 'Coba Lagi',
          cancelLabel: 'Tutup',
          onConfirm: () => {
            void processReceiptAsset(imageUri, providedBase64, providedMimeType, providedFileSize);
          },
        });
        return;
      }

      const aiResult = ocrOutcome.value;

      let scanId: string | null = null;
      if (isRemoteUser) {
        setOcrPhase('saving');
        scanId = await scanService.createScanLog({
          userId: userId as string,
          jenisScan: 'struk',
          fileUrl: uploadedFileUrl,
          teksOcr: aiResult.ringkasan_ocr,
          merchantExtracted: aiResult.merchant,
          nominalExtracted: aiResult.nominal,
          kategoriExtracted: aiResult.kategori,
          metodeExtracted: aiResult.metode_bayar,
          processingTimeMs: aiResult.processingTimeMs,
          status: 'success',
        });
      }

      lastScanIdRef.current = scanId;
      setExtractedData({
        merchant: aiResult.merchant,
        nominal: aiResult.nominal,
        tanggal: aiResult.tanggal,
        metode_bayar: aiResult.metode_bayar,
        kategori: aiResult.kategori,
        ringkasan_ocr: aiResult.ringkasan_ocr,
        processingTimeMs: aiResult.processingTimeMs,
        scanId,
        fileUrl: uploadedFileUrl,
      });
      setStep('review');
    } catch (err: any) {
      setStep('idle');
      showFinoraDialog({
        title: 'Pemindaian Struk Gagal',
        message: err?.message || 'Pastikan koneksi internet aktif dan foto struk terlihat jelas.',
        confirmLabel: 'Coba Lagi',
        cancelLabel: 'Tutup',
        onConfirm: () => {
          void processReceiptAsset(imageUri, providedBase64, providedMimeType, providedFileSize);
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
            message: 'Finora membutuhkan akses galeri untuk membaca struk.',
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
          await processReceiptAsset(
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
            message: 'Finora membutuhkan izin kamera untuk memotret struk.',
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
          await processReceiptAsset(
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

  const confirmAndSaveTransaction = async (
    merchant: string,
    nominal: number,
    kategori: string,
    tanggal: string,
    metodeBayar: string,
    accountId: number | string
  ) => {
    const scanIdToLink = lastScanIdRef.current;

    const newTx: Tx = {
      id: Date.now(),
      name: merchant,
      amount: nominal,
      cat: kategori,
      date: tanggal,
      income: false,
      merchant,
      metode_bayar: metodeBayar,
      account_id: accountId,
      catatan: extractedData?.ringkasan_ocr
        ? `Scan AI: ${extractedData.ringkasan_ocr.slice(0, 120)}`
        : undefined,
    };

    const saved = await onTransactionSaved(newTx);
    if (!saved) return;
    reset();
    const savedTxId = saved.transactionId;

    if (scanIdToLink && typeof savedTxId === 'string' && savedTxId.includes('-')) {
      void scanService.linkScanToTransaction(scanIdToLink, savedTxId);
    }

    showFinoraToast({
      title: 'Transaksi Berhasil Disimpan',
      message: `Struk dari "${merchant}" sebesar Rp${nominal.toLocaleString('id-ID')} otomatis tercatat ke kategori ${kategori}.`,
      variant: 'success',
    });
  };

  return {
    isOpen,
    setIsOpen,
    step,
    setStep,
    receiptImageUri,
    extractedData,
    ocrPhase,
    reset,
    handlePickGallery,
    handleLaunchCamera,
    confirmAndSaveTransaction,
  };
}
