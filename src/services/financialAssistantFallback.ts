import { FinoraInsight, InsightType } from '../models/financialInsights';
import { AssistantDataMinContext } from '../models/financialAssistant';

function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

export function shouldBypassAi(insightType: InsightType): boolean {
  // Invariant 7: Data readiness blockers do not require generative synthesis.
  return (
    insightType === 'financial_profile_incomplete' ||
    insightType === 'transaction_classification_required'
  );
}

export function getDeterministicFallback(
  input: FinoraInsight | AssistantDataMinContext
): string {
  const type: InsightType = 'type' in input ? input.type : input.insightType;
  const count =
    'type' in input ? input.metric.count ?? 0 : input.keyMetric.count ?? 0;
  const rawAmount =
    'type' in input ? input.metric.amount ?? 0 : input.keyMetric.rawValue ?? 0;
  const amountStr = formatRupiah(rawAmount);

  switch (type) {
    case 'financial_profile_incomplete':
      return 'Profil keuangan Anda belum lengkap sehingga batas aman belanja (Safe-to-Spend) belum dapat dihitung secara akurat. Lengkapi profil keuangan seperti penghasilan bulanan dan alokasi komitmen agar Finora dapat memberikan batas belanja harian yang aman.';

    case 'transaction_classification_required':
      return `Terdapat ${count} transaksi yang belum diklasifikasikan ke dalam peran finansial. Mengklasifikasikan transaksi ini penting agar analisis arus kas dan Safe-to-Spend Anda mencerminkan kondisi keuangan sebenarnya.`;

    case 'safe_to_spend_shortfall':
      return `Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda sebesar ${amountStr}. Menyesuaikan pengeluaran diskresioner akan membantu mencegah saldo kas defisit sebelum akhir periode.`;

    case 'recorded_cash_flow_deficit':
      return `Bulan ini pengeluaran yang tercatat lebih besar dari pemasukan dengan selisih defisit ${amountStr}. Meninjau kembali mutasi pengeluaran dapat membantu menyeimbangkan kembali arus kas Anda.`;

    case 'goal_delayed':
      return 'Dengan alokasi bulanan saat ini, pencapaian target ini diproyeksikan melewati batas waktu yang ditentukan. Anda dapat menyesuaikan alokasi bulanan atau memperpanjang tenggat waktu agar target tetap realistis.';

    case 'goal_unprojectable':
      return 'Target ini belum memiliki alokasi bulanan yang cukup untuk menghitung perkiraan tanggal tercapainya target. Tentukan alokasi tabungan rutin agar progres dapat diproyeksikan secara otomatis.';

    case 'goal_target_reached':
      return `Selamat! Progres target keuangan Anda telah mencapai 100% dari target ${amountStr}. Anda dapat menandai target ini selesai atau mengalokasikan kapasitas tabungan ke target berikutnya.`;

    case 'recorded_cash_flow_surplus':
      return `Pemasukan tercatat bulan ini melampaui pengeluaran dengan surplus ${amountStr}. Saldo positif ini memperkuat ketahanan kas Anda untuk periode berjalan.`;
  }
}

export const getDeterministicFallbackExplanation = getDeterministicFallback;

export function validateAssistantResponse(
  payload: any,
  allowedEvidenceIds: string[],
  requestedInsightId?: string
): { isValid: boolean; explanation: string; echoedEvidenceIds: string[]; echoedInsightId?: string } {
  if (!payload || typeof payload !== 'object') {
    return { isValid: false, explanation: '', echoedEvidenceIds: [] };
  }

  const candidate =
    payload.result && typeof payload.result === 'object' ? payload.result : payload;
  const rawText = candidate.natural_explanation;
  const text = typeof rawText === 'string' ? rawText.trim() : '';

  if (text.length < 20) {
    return { isValid: false, explanation: '', echoedEvidenceIds: [] };
  }

  const rawEchoedInsightId = candidate.echoed_insight_id;
  if (typeof rawEchoedInsightId !== 'string' || !rawEchoedInsightId.trim()) {
    return { isValid: false, explanation: '', echoedEvidenceIds: [] };
  }

  const echoedInsightId = rawEchoedInsightId.trim();

  if (requestedInsightId && echoedInsightId !== requestedInsightId) {
    return { isValid: false, explanation: '', echoedEvidenceIds: [] };
  }

  const rawIds: unknown[] = Array.isArray(candidate.echoed_evidence_ids)
    ? candidate.echoed_evidence_ids
    : [];

  const hasUnknown = rawIds.some(
    (id) => typeof id !== 'string' || !allowedEvidenceIds.includes(id)
  );

  if (hasUnknown) {
    return { isValid: false, explanation: '', echoedEvidenceIds: [] };
  }

  return {
    isValid: true,
    explanation: text,
    echoedEvidenceIds: rawIds as string[],
    echoedInsightId,
  };
}

export function generateFallbackResponse(
  input: FinoraInsight | AssistantDataMinContext,
  insightId?: string
): {
  explanation: string;
  echoedEvidenceIds: string[];
  echoedInsightId: string;
  isFallback: boolean;
} {
  const explanation = getDeterministicFallback(input);
  const resolvedInsightId =
    insightId || ('id' in input ? input.id : 'insightId' in input ? input.insightId : '');
  const allowedEvidence =
    'allowedEvidence' in input && Array.isArray(input.allowedEvidence)
      ? input.allowedEvidence.map((e) => e.id)
      : [];

  return {
    explanation,
    echoedEvidenceIds: allowedEvidence,
    echoedInsightId: resolvedInsightId,
    isFallback: true,
  };
}
