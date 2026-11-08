import {
  FinoraInsight,
  FinancialInsightFacts,
} from '../models/financialInsights';
import {
  AssistantDataMinContext,
  AssistantPresentation,
} from '../models/financialAssistant';

function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

function resolveGenericGoalCategory(goalName: string): string {
  const lower = goalName.toLowerCase();
  if (lower.includes('darurat')) return 'Dana Darurat';
  if (lower.includes('investasi') || lower.includes('saham') || lower.includes('reksa')) return 'Investasi';
  if (lower.includes('pendidikan') || lower.includes('sekolah') || lower.includes('kuliah')) return 'Pendidikan';
  if (lower.includes('kendaraan') || lower.includes('motor') || lower.includes('mobil')) return 'Kendaraan';
  if (lower.includes('rumah') || lower.includes('properti') || lower.includes('kpr')) return 'Properti';
  if (lower.includes('elektronik') || lower.includes('gadget') || lower.includes('hp')) return 'Elektronik';
  if (lower.includes('liburan') || lower.includes('wisata') || lower.includes('jalan')) return 'Liburan';
  if (lower.includes('nikah') || lower.includes('pernikahan')) return 'Pernikahan';
  return 'Tabungan Umum';
}

export function resolveAssistantPresentation(
  input: FinoraInsight | { insight: FinoraInsight; facts?: FinancialInsightFacts | null },
  maybeFacts?: FinancialInsightFacts | null
): AssistantPresentation {
  const insight: FinoraInsight = 'type' in input ? input : input.insight;
  const facts: FinancialInsightFacts | null | undefined =
    'type' in input ? maybeFacts : input.facts;

  const periodValue = facts?.periodKey ?? 'Bulan Ini';

  switch (insight.type) {
    case 'financial_profile_incomplete':
      return {
        headline: 'Lengkapi Profil Keuangan',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Status Profil',
        metricValue: 'Belum Lengkap',
        statusBadge: 'Perlu Tindakan',
        cta: { action: 'NAVIGATE_PROFILE', label: 'Lengkapi Profil' },
        caveats: ['Batas aman belanja belum dapat dihitung tanpa data profil lengkap.'],
        allowedEvidence: [
          { id: 'profile_status', label: 'Status Profil', formattedValue: 'Belum Lengkap' },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };

    case 'transaction_classification_required': {
      const count = insight.metric.count ?? 0;
      return {
        headline: 'Klasifikasikan Transaksi',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Transaksi Belum Diklasifikasikan',
        metricValue: `${count} Transaksi`,
        statusBadge: 'Perlu Tindakan',
        cta: { action: 'NAVIGATE_CLASSIFY', label: 'Klasifikasikan' },
        caveats: [
          'Perhitungan arus kas bersifat parsial hingga seluruh transaksi diklasifikasikan.',
        ],
        allowedEvidence: [
          {
            id: 'unclassified_count',
            label: 'Transaksi Belum Diklasifikasikan',
            formattedValue: `${count} transaksi`,
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'safe_to_spend_shortfall': {
      const amount = insight.metric.amount ?? 0;
      return {
        headline: 'Komitmen Melebihi Kapasitas',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Defisit Kapasitas',
        metricValue: formatRupiah(amount),
        statusBadge: 'Peringatan',
        cta: { action: 'VIEW_STS_BREAKDOWN', label: 'Lihat Rincian' },
        caveats: [
          'Pengeluaran tetap dan komitmen melebihi pemasukan yang dialokasikan.',
        ],
        allowedEvidence: [
          {
            id: 'shortfall_amount',
            label: 'Kelebihan Komitmen',
            formattedValue: formatRupiah(amount),
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'recorded_cash_flow_deficit': {
      const amount = insight.metric.amount ?? 0;
      return {
        headline: 'Defisit Arus Kas Tercatat',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Defisit Kas',
        metricValue: formatRupiah(amount),
        statusBadge: 'Peringatan',
        cta: { action: 'VIEW_TRANSACTIONS', label: 'Lihat Transaksi' },
        caveats: [
          'Berdasarkan mutasi pengeluaran dan pemasukan aktual yang tercatat bulan ini.',
        ],
        allowedEvidence: [
          {
            id: 'deficit_amount',
            label: 'Defisit Tercatat',
            formattedValue: formatRupiah(amount),
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'goal_delayed':
      return {
        headline: 'Target Berpotensi Terlambat',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Tenggat Waktu',
        metricValue: 'Perlu Penyesuaian',
        statusBadge: 'Perhatian',
        cta: { action: 'NAVIGATE_GOALS', label: 'Atur Target' },
        caveats: ['Proyeksi dihitung berdasarkan alokasi tabungan bulanan saat ini.'],
        allowedEvidence: [
          {
            id: 'target_date',
            label: 'Status Tenggat',
            formattedValue: 'Berpotensi Terlambat',
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };

    case 'goal_unprojectable':
      return {
        headline: 'Target Belum Dapat Diproyeksikan',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Alokasi Bulanan',
        metricValue: 'Rp0 / Belum Cukup',
        statusBadge: 'Perhatian',
        cta: { action: 'NAVIGATE_GOALS', label: 'Kelola Target' },
        caveats: [
          'Tentukan alokasi bulanan agar estimasi waktu penyelesaian dapat dihitung.',
        ],
        allowedEvidence: [
          {
            id: 'monthly_allocation',
            label: 'Alokasi Bulanan',
            formattedValue: 'Rp0 / belum cukup',
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };

    case 'goal_target_reached': {
      const amount = insight.metric.amount ?? 0;
      return {
        headline: 'Target Keuangan Tercapai',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Target Tercapai',
        metricValue: formatRupiah(amount),
        statusBadge: 'Sukses',
        cta: { action: 'NAVIGATE_GOALS', label: 'Lihat Target' },
        caveats: ['Target keuangan telah terpenuhi 100%.'],
        allowedEvidence: [
          {
            id: 'target_amount',
            label: 'Nominal Target',
            formattedValue: formatRupiah(amount),
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'recorded_cash_flow_surplus': {
      const amount = insight.metric.amount ?? 0;
      return {
        headline: 'Surplus Arus Kas Tercatat',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Surplus Kas',
        metricValue: formatRupiah(amount),
        statusBadge: 'Peluang',
        cta: { action: 'VIEW_TRANSACTIONS', label: 'Lihat Transaksi' },
        caveats: [
          'Berdasarkan mutasi pemasukan melebihi pengeluaran yang tercatat bulan ini.',
        ],
        allowedEvidence: [
          {
            id: 'surplus_amount',
            label: 'Surplus Tercatat',
            formattedValue: formatRupiah(amount),
          },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }
  }
}

export const buildAssistantPresentation = resolveAssistantPresentation;

export function buildAssistantContext(
  input:
    | FinoraInsight
    | {
        insight: FinoraInsight;
        facts: FinancialInsightFacts;
        presentation?: AssistantPresentation;
      },
  maybeFacts?: FinancialInsightFacts,
  maybePresentation?: AssistantPresentation
): AssistantDataMinContext {
  const insight: FinoraInsight = 'type' in input ? input : input.insight;
  const facts: FinancialInsightFacts = 'type' in input ? maybeFacts! : input.facts;
  const presentation: AssistantPresentation =
    ('type' in input ? maybePresentation : input.presentation) ??
    resolveAssistantPresentation(insight, facts);

  const matchedGoal =
    insight.subject.kind === 'goal'
      ? facts.goals.find((g) => g.id === insight.subject.id)
      : undefined;

  const goalInfo = matchedGoal
    ? {
        categoryGeneric: resolveGenericGoalCategory(matchedGoal.name),
        isTargetMet: matchedGoal.is_target_met,
        deadlineStatus: matchedGoal.deadline_status,
        projectedMonths: matchedGoal.projected_months,
      }
    : undefined;

  return {
    version: 'p4',
    insightId: insight.id,
    insightType: insight.type,
    insightGroup: insight.group,
    headline: presentation.headline,
    periodKey: facts.periodKey,
    keyMetric: {
      label: presentation.metricLabel,
      formattedValue: presentation.metricValue,
      rawValue: insight.metric.amount,
      count: insight.metric.count,
    },
    supportingFacts: {
      safeToSpendShortfall:
        facts.safeToSpend.shortfall > 0 ? facts.safeToSpend.shortfall : undefined,
      netCashFlow:
        facts.financialPosition.netCashFlow != null
          ? facts.financialPosition.netCashFlow
          : undefined,
      cashFlowStatus: facts.financialPosition.status,
      unclassifiedCount:
        facts.unclassifiedCount > 0 ? facts.unclassifiedCount : undefined,
      goalInfo,
    },
    allowedEvidence: presentation.allowedEvidence,
  };
}

export const buildAssistantDataMinContext = buildAssistantContext;
