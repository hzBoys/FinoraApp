import {
  FinoraInsight,
  FinancialInsightFacts,
  FinancialStateRecapState,
} from '../models/financialInsights';
import {
  AssistantDataMinContext,
  AssistantPresentation,
} from '../models/financialAssistant';
import { formatMonths } from './financialAssistantFallback';
import { formatPeriodKeyToLabel } from '../utils/date';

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

  // Display label only: `facts.periodKey` stays the raw key used for identity.
  const periodValue = facts ? formatPeriodKeyToLabel(facts.periodKey) : 'Bulan Ini';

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
        caveats: ['Batas aman belanja baru bisa dihitung setelah profilmu lengkap.'],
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
          'Arus kas masih setengah jadi sampai semua transaksi ditandai.',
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
          'Komitmen tetapmu lebih besar dari pemasukan yang kamu alokasikan.',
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
          'Angkanya dari mutasi pemasukan dan pengeluaran yang tercatat bulan ini.',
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
        caveats: ['Proyeksinya pakai alokasi tabungan bulananmu yang sekarang.'],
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
          'Isi alokasi bulanan dulu biar estimasi waktunya bisa dihitung.',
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
        caveats: ['Target ini sudah 100% tercapai.'],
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
          'Angkanya dari mutasi yang tercatat bulan ini, pemasukan masih di atas pengeluaran.',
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

    case 'emergency_fund_thin': {
      // One shared formatter: metric, evidence, caveat and narrative must agree.
      const months = formatMonths(insight.metric.amount ?? 0);
      const monthsLabel = `${months} bulan`;
      return {
        headline: 'Dana Darurat Masih Tipis',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Ketahanan Dana Darurat',
        metricValue: monthsLabel,
        statusBadge: 'Perhatian',
        // The profile is already complete here, so "Lengkapi" would be a lie.
        cta: { action: 'NAVIGATE_PROFILE', label: 'Perbarui Profil' },
        caveats: [`Dana daruratmu baru menutup ${months} bulan biaya hidup.`],
        allowedEvidence: [
          { id: 'emergency_fund_coverage', label: 'Ketahanan Dana Darurat', formattedValue: monthsLabel },
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'budget_pressure': {
      const pct = insight.metric.count ?? 0;
      const used = insight.metric.amount ?? 0;
      const usedLabel = formatRupiah(used);
      const total = facts?.budget?.totalBudget ?? null;
      return {
        headline: 'Anggaran Hampir Habis',
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: 'Pemakaian Anggaran',
        metricValue: `${pct}%`,
        statusBadge: 'Peringatan',
        // Budget pressure belongs on the budget sheet, not the Safe-to-Spend sheet.
        cta: { action: 'NAVIGATE_BUDGET', label: 'Atur Anggaran' },
        caveats: [
          total === null
            ? `Anggaran bulan ini sudah terpakai ${usedLabel}.`
            : `Anggaran bulan ini sudah terpakai ${usedLabel} dari ${formatRupiah(total)}.`,
        ],
        allowedEvidence: [
          { id: 'budget_utilization', label: 'Pemakaian Anggaran', formattedValue: `${pct}%` },
          { id: 'budget_used', label: 'Anggaran Terpakai', formattedValue: usedLabel },
          ...(total === null
            ? []
            : [{ id: 'budget_total', label: 'Total Anggaran', formattedValue: formatRupiah(total) }]),
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
        ],
      };
    }

    case 'financial_state_recap': {
      const state = (insight.id.split(':')[1] || 'neutral') as FinancialStateRecapState;
      const shape: Record<
        FinancialStateRecapState,
        {
          headline: string;
          metricLabel: string;
          metricValue: string;
          statusBadge: string;
          cta: AssistantPresentation['cta'];
          caveat: string;
        }
      > = {
        healthy: {
          headline: 'Kondisi Keuangan Sehat',
          metricLabel: 'Status Bulan Ini',
          metricValue: 'Sehat',
          statusBadge: 'Aman',
          cta: { action: 'NAVIGATE_GOALS', label: 'Buat Target' },
          caveat: 'Arus kas, anggaran, dan dana daruratmu masih aman bulan ini.',
        },
        neutral: {
          headline: 'Semua Masih Wajar',
          metricLabel: 'Status Bulan Ini',
          metricValue: 'Wajar',
          statusBadge: 'Pantau',
          cta: { action: 'VIEW_TRANSACTIONS', label: 'Lihat Transaksi' },
          caveat: 'Belum ada yang urgent, tapi tetap enak dipantau bulan ini.',
        },
        no_transactions: {
          headline: 'Belum Ada Transaksi',
          metricLabel: 'Data Transaksi',
          metricValue: 'Kosong',
          statusBadge: 'Belum Ada Data',
          cta: { action: 'VIEW_TRANSACTIONS', label: 'Lihat Transaksi' },
          caveat: 'Belum ada mutasi tercatat, jadi arus kas belum bisa dibaca.',
        },
        insufficient_data: {
          headline: 'Profil Belum Lengkap',
          metricLabel: 'Kelengkapan Profil',
          metricValue: 'Belum Lengkap',
          statusBadge: 'Perlu Dilengkapi',
          cta: { action: 'NAVIGATE_PROFILE', label: 'Lengkapi Profil' },
          caveat: 'Kondisi bulan ini baru bisa dinilai setelah profilmu lengkap.',
        },
      };
      const copy = shape[state] ?? shape.neutral;
      return {
        headline: copy.headline,
        group: insight.group,
        priorityFamily: insight.priorityFamily,
        metricLabel: copy.metricLabel,
        metricValue: copy.metricValue,
        statusBadge: copy.statusBadge,
        cta: copy.cta,
        caveats: [copy.caveat],
        allowedEvidence: [
          { id: 'period_key', label: 'Periode', formattedValue: periodValue },
          { id: 'state_recap', label: 'Status Bulan Ini', formattedValue: copy.metricValue },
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
