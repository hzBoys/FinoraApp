import { AccountType } from '../models/types';
import { formatToDisplay, getDeviceNow } from '../utils/date';
import { cleanBase64String, normalizeImageMimeType } from './db/storageService';
import { autoCategorizeMerchant, OCRReceiptResult } from '../controllers/services/magicReceiptService';
import { invokeEdgeFunction } from './edgeFunction';
import { isSupabaseConfigured, supabase } from './supabase';

const OCR_FUNCTION = 'ai-extract-document';
/** Gemini extraction usually lands in 2-4s; 25s is the hard ceiling per attempt. */
const OCR_TIMEOUT_MS = 25000;

function callOcrFunction(body: Record<string, unknown>): Promise<any> {
  return invokeEdgeFunction(
    () => supabase.functions.invoke(OCR_FUNCTION, { body }),
    { timeoutMs: OCR_TIMEOUT_MS }
  );
}

export type OCRBalanceResult = {
  nama_akun: string;
  tipe: AccountType;
  saldo: number;
  ringkasan_ocr?: string;
  processingTimeMs?: number;
  scanId?: string | null;
  fileUrl?: string | null;
};

const VALID_EXPENSE_CATEGORIES = ['Makan', 'Transportasi', 'Belanja', 'Tagihan', 'Hiburan'] as const;
const VALID_PAYMENT_PILLARS = ['Bank', 'E-Wallet', 'Investasi'] as const;

function normalizePaymentPillar(rawMethod?: string, rawSummary?: string): 'Bank' | 'E-Wallet' | 'Investasi' {
  const combined = `${rawMethod || ''} ${rawSummary || ''}`.toLowerCase();
  if (/qris|gopay|ovo|dana|shopeepay|linkaja|e-wallet|ewallet/i.test(combined)) {
    return 'E-Wallet';
  }
  if (/bibit|bareksa|ajaib|investasi|reksadana|saham/i.test(combined)) {
    return 'Investasi';
  }
  if (VALID_PAYMENT_PILLARS.includes(rawMethod as any)) {
    return rawMethod as 'Bank' | 'E-Wallet' | 'Investasi';
  }
  return 'Bank';
}

function normalizeCategory(rawCat?: string, merchant?: string, summary?: string): string {
  if (rawCat && VALID_EXPENSE_CATEGORIES.includes(rawCat as any)) {
    return rawCat;
  }
  return autoCategorizeMerchant(merchant || '', summary || '');
}

export async function processReceiptWithOCR(
  base64Image: string,
  mimeType: string = 'image/jpeg'
): Promise<OCRReceiptResult & { ringkasan_ocr: string; processingTimeMs: number }> {
  if (!isSupabaseConfigured) {
    throw new Error('Layanan Supabase belum terkonfigurasi untuk memproses OCR struk.');
  }

  const cleanBase64 = cleanBase64String(base64Image);
  const normalizedMime = normalizeImageMimeType(mimeType);
  const today = getDeviceNow();

  const data = await callOcrFunction({
    image_base64: cleanBase64,
    mime_type: normalizedMime,
    jenis_scan: 'struk',
  });

  const parsed = data.result || {};
  if (parsed.is_valid_receipt === false && (!parsed.nominal || Number(parsed.nominal) <= 0)) {
    throw new Error(
      'Gambar tidak terdeteksi sebagai struk atau bukti pembayaran. Pastikan nominal pembayaran terlihat jelas.'
    );
  }

  const cleanMerchant = String(parsed.merchant || '').trim() || 'Struk Belanja';
  const rawNominal = Math.round(Math.abs(Number(parsed.nominal) || 0));
  if (rawNominal <= 0) {
    throw new Error(
      'Nominal pada struk belum terbaca dengan jelas. Coba gunakan foto yang lebih terang dan fokus.'
    );
  }

  const rawTanggal = String(parsed.tanggal || '').trim();
  const displayTanggal = rawTanggal ? formatToDisplay(rawTanggal) : today.displayDate;
  const ringkasanOcr = String(parsed.ringkasan_ocr || cleanMerchant).trim().slice(0, 500);
  const metodeBayar = normalizePaymentPillar(parsed.metode_bayar, ringkasanOcr);
  const kategori = normalizeCategory(parsed.kategori, cleanMerchant, ringkasanOcr);

  return {
    merchant: cleanMerchant,
    nominal: rawNominal,
    tanggal: displayTanggal,
    metode_bayar: metodeBayar,
    kategori,
    ringkasan_ocr: ringkasanOcr,
    processingTimeMs: Number(data.processing_time_ms) || 0,
  };
}

export async function processPortfolioWithOCR(
  base64Image: string,
  mimeType: string = 'image/jpeg'
): Promise<OCRBalanceResult & { ringkasan_ocr: string; processingTimeMs: number }> {
  if (!isSupabaseConfigured) {
    throw new Error('Layanan Supabase belum terkonfigurasi untuk memproses OCR saldo.');
  }

  const cleanBase64 = cleanBase64String(base64Image);
  const normalizedMime = normalizeImageMimeType(mimeType);

  const data = await callOcrFunction({
    image_base64: cleanBase64,
    mime_type: normalizedMime,
    jenis_scan: 'saldo',
  });

  const parsed = data.result || {};
  if (parsed.is_valid_balance === false && (!parsed.saldo || Number(parsed.saldo) < 0)) {
    throw new Error(
      'Gambar tidak terdeteksi sebagai informasi saldo akun keuangan yang valid.'
    );
  }

  const cleanNamaAkun = String(parsed.nama_akun || '').trim() || 'Akun Keuangan';
  const rawTipe = String(parsed.tipe || '').toLowerCase();
  const tipe: AccountType = rawTipe === 'bank' || rawTipe === 'ewallet' || rawTipe === 'investasi' ? rawTipe : 'bank';
  const safeSaldo = Math.max(0, Math.round(Number(parsed.saldo) || 0));
  const ringkasanOcr = String(parsed.ringkasan_ocr || `${cleanNamaAkun} Rp ${safeSaldo}`).trim().slice(0, 500);

  return {
    nama_akun: cleanNamaAkun,
    tipe,
    saldo: safeSaldo,
    ringkasan_ocr: ringkasanOcr,
    processingTimeMs: Number(data.processing_time_ms) || 0,
  };
}

export const extractReceiptWithOCR = processReceiptWithOCR;
export const extractBalanceWithOCR = processPortfolioWithOCR;
export const processWithOCR = processReceiptWithOCR;
