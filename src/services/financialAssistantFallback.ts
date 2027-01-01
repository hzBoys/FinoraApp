import { FinoraInsight, InsightType } from '../models/financialInsights';
import { AssistantDataMinContext } from '../models/financialAssistant';

/**
 * Shared month formatting so narrative, metric, evidence and caveat can never
 * disagree: max 2 decimals, trailing zeros trimmed, Indonesian decimal comma.
 * A real but tiny value reads "kurang dari 0,1" rather than a misleading "0".
 */
export function formatMonths(value: number): string {
  const safe = Number.isFinite(value) ? Math.abs(value) : 0;
  if (safe === 0) return '0';
  if (safe < 0.1) return 'kurang dari 0,1';
  const rounded = Math.round(safe * 100) / 100;
  return String(rounded).replace('.', ',');
}

function formatRupiah(amount: number): string {
  // Narration always states the magnitude; the sentence already says which
  // direction it points ("lebih besar", "surplus", "defisit").
  return `Rp${Math.abs(amount).toLocaleString('id-ID')}`;
}

export function shouldBypassAi(insightType: InsightType): boolean {
  // Invariant 7: Data readiness blockers do not require generative synthesis.
  return (
    insightType === 'financial_profile_incomplete' ||
    insightType === 'transaction_classification_required'
  );
}

/** Recap id carries its state (`financial_state_recap:healthy`). */
function insightIdForRecap(input: FinoraInsight | AssistantDataMinContext): string {
  const id = 'id' in input ? input.id : input.insightId;
  return String(id || '').split(':')[1] || 'neutral';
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
  // Coverage (months) shares the rawValue channel with money, so read it the
  // same way. Reading it only from `metric.amount` made the context path say 0.
  const coverage = 'type' in input ? input.metric.amount ?? 0 : input.keyMetric.rawValue ?? 0;

  switch (type) {
    // Tone: at most a few insights may OPEN with a call to action. The rest open
    // with a personal observation, and closings vary (question, note, directive).
    // Each names one concrete detail from the data, and lengths differ by design.
    case 'financial_profile_incomplete':
      return 'Profil keuanganmu masih kosong di bagian penghasilan dan komitmen, jadi batas aman belanja belum bisa dihitung. Padahal angka itulah yang bikin kamu tahu seberapa bebas bisa jajan tanpa boncos. Isi dua hal itu dulu, sisa penilaiannya menyusul otomatis.';

    case 'transaction_classification_required':
      return `Ada ${count} transaksi yang perannya belum ditandai, dan selama itu arus kas kamu masih setengah jadi. Bukan salahmu kalau lupa — biasanya memang numpuk. Rapikan satu per satu dari daftar transaksi, mulai dari yang nominalnya paling besar.`;

    case 'safe_to_spend_shortfall':
      return `Batas aman belanja bulan ini kelewat sekitar ${amountStr}, jadi ruang gerakmu menyempit sampai akhir bulan. Yang bikin berat biasanya bukan pengeluaran besar, tapi yang kecil-kecil dan sering. Mana pos yang paling gampang kamu tunda minggu ini?`;

    case 'recorded_cash_flow_deficit':
      return `Pengeluaran tercatat bulan ini lebih besar ${amountStr} daripada pemasukan. Angkanya belum tentu buruk — bisa jadi ada satu pengeluaran besar yang memang jarang terjadi. Buka mutasi dan cek apakah defisitnya datang dari satu pos atau menumpuk dari banyak tempat.`;

    case 'goal_delayed':
      return 'Target ini kelihatannya bakal lewat tenggat yang kamu pasang. Bukan berarti mustahil, cuma butuh penyesuaian alokasi atau tanggal yang lebih realistis.';

    case 'goal_unprojectable':
      return 'Target ini belum punya alokasi bulanan, jadi tanggal tercapainya belum bisa diproyeksikan sama sekali. Progres tanpa alokasi cuma jadi wacana. Tentukan alokasi tabungan rutin dulu, sekecil apa pun, dan proyeksinya langsung muncul.';

    case 'goal_target_reached':
      return `Target ini sudah 100% dari ${amountStr}. Yang lebih menarik: alokasi bulanannya sekarang bebas. Mau dipakai buat target baru, atau ditambah ke dana darurat?`;

    case 'emergency_fund_thin':
      return `Dana daruratmu baru menutup ${formatMonths(coverage)} bulan biaya hidup, dan itu tipis banget. Satu kejadian tak terduga saja bisa langsung menguras kas. Sisihkan sedikit tiap bulan khusus buat dana darurat, mulai dari nominal yang ringan dulu.`;

    case 'budget_pressure':
      return `Anggaran bulan ini sudah kepakai ${count}% — ${amountStr} dari total yang kamu set. Sisanya tipis, jadi satu pengeluaran besar lagi bisa membuatnya lewat batas. Kategori mana yang paling cepat naik bulan ini?`;

    case 'recorded_cash_flow_surplus':
      return `Pemasukan bulan ini lebih besar ${amountStr} dari pengeluaran. Surplus kecil pun tetap berarti, asal tidak langsung habis buat hal yang tidak direncanakan. Sebagian bisa kamu sisihkan sebelum kepakai hal lain.`;

    case 'financial_state_recap': {
      const state = insightIdForRecap(input);
      switch (state) {
        case 'healthy':
          return 'Bulan ini arus kasmu surplus, anggaran masih longgar, dan dana darurat cukup. Kombinasi yang jarang lho. Waktu yang tepat buat menambah alokasi tabungan sebelum kebiasaan belanja ikut naik.';
        case 'no_transactions':
          return 'Belum ada transaksi tercatat di periode ini, jadi arus kas belum bisa dibaca. Bukan masalah besar — datanya saja yang belum ada. Catat transaksi pertamamu supaya polanya mulai terbaca.';
        case 'insufficient_data':
          return 'Profil keuanganmu belum lengkap, jadi penilaian bulan ini belum bisa dibuat dengan jujur. Tanpa data itu, semua angka cuma tebakan. Lengkapi penghasilan, biaya pokok, dan komitmenmu, nanti rangkumannya muncul sendiri.';
        case 'neutral':
        default:
          return 'Belum ada yang urgent bulan ini, semuanya masih wajar. Tapi belum ada sinyal yang cukup kuat buat bilang aman total. Pantau beberapa bulan lagi biar polanya lebih jelas.';
      }
    }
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

/**
 * Frontend-only greeting. The name is never sent to the AI (data-minimization);
 * it is prepended to whatever narrative comes back. Deterministic per insight
 * type so re-renders never shuffle the greeting.
 */
export function buildAssistantGreeting(
  userName: string | undefined,
  insightType: InsightType
): string {
  const firstName = String(userName || '').trim().split(/\s+/)[0];
  if (!firstName) return '';

  const GREETINGS: Record<InsightType, string> = {
    financial_profile_incomplete: `Haloo ${firstName}!`,
    transaction_classification_required: `Hai ${firstName}, ada yang perlu dirapikan nih.`,
    safe_to_spend_shortfall: `Hai ${firstName}, coba cek ini yaa.`,
    recorded_cash_flow_deficit: `Hmm, ${firstName}, ada yang perlu kita lihat.`,
    goal_delayed: `${firstName}, kabar soal targetmu nih.`,
    goal_unprojectable: `Hai ${firstName}, targetmu butuh sedikit perhatian.`,
    goal_target_reached: `Selamat ya, ${firstName}!`,
    recorded_cash_flow_surplus: `Kabar baik, ${firstName}!`,
    emergency_fund_thin: `${firstName}, dana daruratmu perlu sedikit perhatian.`,
    budget_pressure: `Hai ${firstName}, anggaranmu mepet nih.`,
    financial_state_recap: `Ini rangkuman bulan ini, ${firstName}.`,
  };

  return GREETINGS[insightType];
}

/**
 * Defensive: the deployed edge function (older prompt) sometimes opens with
 * "Halo, ...", and the frontend prepends its own greeting — which would show two.
 * Strips ONLY a leading greeting; when anything is ambiguous the text is left
 * untouched rather than risk eating a real word.
 */
export function stripLeadingGreeting(text: string): string {
  const source = typeof text === 'string' ? text : '';
  const trimmed = source.trim();
  if (!trimmed) return '';

  // "Halo-halo" and friends are words, not greetings.
  if (/^(?:halo{1,2}|hai{1,2}|hello|hi)\s*-/iu.test(trimmed)) return trimmed;

  const GREETING = /^(?:halo{1,2}|hai{1,2}|hello|hi)\b/iu;
  if (!GREETING.test(trimmed)) return trimmed;

  let rest = trimmed.replace(GREETING, '');

  // Order matters: drop the separator, THEN an optional capitalised first name
  // that is itself followed by a separator. A lowercase word like "kami" never
  // matches, and a capitalised word without a separator is a real sentence
  // start, so neither is eaten.
  rest = rest.replace(/^\s*[,!.]+\s*/, '').trim();
  rest = rest.replace(/^[A-Z][\p{L}]*\s*[,!.]+\s*/u, '');

  return rest;
}
