import {
  FinancialInsightFacts,
  FinancialInsightResult,
  FinoraInsight,
  InsightPriorityFamily,
  InsightType,
} from '../models/financialInsights';

const globalSubject = { kind: 'global', id: 'current_period' } as const;

const familyRank: Record<InsightPriorityFamily, number> = {
  data_readiness: 1,
  commitment_capacity: 2,
  recorded_financial_flow: 3,
  goal_viability: 4,
  progress_positive_current_state: 5,
};

const typeRank: Record<InsightType, number> = {
  financial_profile_incomplete: 1,
  transaction_classification_required: 2,
  safe_to_spend_shortfall: 1,
  recorded_cash_flow_deficit: 1,
  goal_delayed: 1,
  goal_unprojectable: 2,
  goal_target_reached: 1,
  recorded_cash_flow_surplus: 2,
};

function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

function globalInsight(
  type: InsightType,
  priorityFamily: InsightPriorityFamily,
  title: string,
  body: string,
  metric: FinoraInsight['metric']
): FinoraInsight {
  return {
    id: `${type}:current_period`,
    type,
    group:
      type === 'recorded_cash_flow_surplus' ? 'opportunity' : 'needs_attention',
    priorityFamily,
    subject: globalSubject,
    title,
    body,
    metric,
  };
}

export function detectFinancialInsights(facts: FinancialInsightFacts): FinoraInsight[] {
  const candidates: FinoraInsight[] = [];
  const push = (insight: FinoraInsight) => {
    if (!candidates.some((candidate) => candidate.id === insight.id)) candidates.push(insight);
  };

  if (facts.safeToSpend.status === 'incomplete_profile') {
    push(globalInsight(
      'financial_profile_incomplete',
      'data_readiness',
      'Lengkapi profil keuangan',
      'Lengkapi data profil keuangan untuk menghitung batas aman belanja.',
      { label: 'Profil keuangan', periodKey: facts.periodKey }
    ));
  }

  if (facts.unclassifiedCount > 0) {
    push(globalInsight(
      'transaction_classification_required',
      'data_readiness',
      'Klasifikasikan transaksi',
      `${facts.unclassifiedCount} transaksi pengeluaran perlu diklasifikasikan agar perhitungan finansial lebih lengkap.`,
      { label: 'Transaksi perlu diklasifikasikan', count: facts.unclassifiedCount, periodKey: facts.periodKey }
    ));
  }

  if (facts.safeToSpend.status === 'ready' && facts.safeToSpend.shortfall > 0) {
    push(globalInsight(
      'safe_to_spend_shortfall',
      'commitment_capacity',
      'Komitmen melebihi kapasitas',
      `Komitmen dan pengeluaran bulan ini melampaui batas aman sebesar ${formatRupiah(facts.safeToSpend.shortfall)}.`,
      { label: 'Kelebihan komitmen', amount: facts.safeToSpend.shortfall, periodKey: facts.periodKey }
    ));
  }

  if (
    facts.financialPosition.status === 'recorded_cash_flow_deficit' &&
    facts.financialPosition.netCashFlow !== null &&
    facts.financialPosition.netCashFlow < 0
  ) {
    const amount = Math.abs(facts.financialPosition.netCashFlow);
    push(globalInsight(
      'recorded_cash_flow_deficit',
      'recorded_financial_flow',
      'Defisit arus kas tercatat',
      `Pengeluaran tercatat bulan ini melebihi pemasukan sebesar ${formatRupiah(amount)}.`,
      { label: 'Defisit arus kas', amount, periodKey: facts.periodKey }
    ));
  }

  if (
    facts.financialPosition.status === 'recorded_cash_flow_surplus' &&
    facts.financialPosition.netCashFlow !== null &&
    facts.financialPosition.netCashFlow > 0
  ) {
    const amount = facts.financialPosition.netCashFlow;
    push(globalInsight(
      'recorded_cash_flow_surplus',
      'progress_positive_current_state',
      'Surplus arus kas tercatat',
      `Pemasukan tercatat bulan ini melebihi pengeluaran sebesar ${formatRupiah(amount)}.`,
      { label: 'Surplus arus kas', amount, periodKey: facts.periodKey }
    ));
  }

  facts.goals.forEach((goal) => {
    if (goal.status !== 'in_progress') return;
    const subject = { kind: 'goal' as const, id: goal.id, name: goal.name };

    if (goal.is_target_met) {
      push({
        id: `goal_target_reached:${goal.id}`,
        type: 'goal_target_reached',
        group: 'progress',
        priorityFamily: 'progress_positive_current_state',
        subject,
        title: `Target ${goal.name} tercapai`,
        body: `Progres target telah mencapai ${formatRupiah(goal.target_amount)}.`,
        metric: { label: 'Target tercapai', amount: goal.target_amount, periodKey: facts.periodKey },
      });
      return;
    }

    if (goal.projected_months !== null && goal.deadline_status === 'DELAYED') {
      push({
        id: `goal_delayed:${goal.id}`,
        type: 'goal_delayed',
        group: 'needs_attention',
        priorityFamily: 'goal_viability',
        subject,
        title: `Target ${goal.name} berpotensi terlambat`,
        body: `Proyeksi penyelesaian saat ini melewati target ${goal.target_date}.`,
        metric: { label: 'Target terlambat', periodKey: facts.periodKey },
      });
    }

    if (goal.projected_months === null) {
      push({
        id: `goal_unprojectable:${goal.id}`,
        type: 'goal_unprojectable',
        group: 'needs_attention',
        priorityFamily: 'goal_viability',
        subject,
        title: `Target ${goal.name} belum dapat diproyeksikan`,
        body: 'Alokasi bulanan saat ini belum cukup untuk menghitung waktu pencapaian target.',
        metric: { label: 'Target belum dapat diproyeksikan', periodKey: facts.periodKey },
      });
    }
  });

  return candidates;
}

export function suppressFinancialInsights(
  candidates: readonly FinoraInsight[],
  facts: FinancialInsightFacts
): FinoraInsight[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.id)) return false;
    seen.add(candidate.id);
    if (candidate.type === 'safe_to_spend_shortfall') return facts.safeToSpend.status === 'ready';
    if (candidate.type === 'recorded_cash_flow_deficit' || candidate.type === 'recorded_cash_flow_surplus') {
      return facts.financialPosition.status !== 'partial';
    }
    if (candidate.subject.kind === 'goal' && candidate.type !== 'goal_target_reached') {
      const goal = facts.goals.find(({ id }) => id === candidate.subject.id);
      return goal?.status === 'in_progress' && !goal.is_target_met;
    }
    return true;
  });
}

function compareInsights(a: FinoraInsight, b: FinoraInsight): number {
  const family = familyRank[a.priorityFamily] - familyRank[b.priorityFamily];
  if (family) return family;

  const type = typeRank[a.type] - typeRank[b.type];
  if (type) return type;

  if (a.type === 'safe_to_spend_shortfall') {
    const impact = (b.metric.amount ?? 0) - (a.metric.amount ?? 0);
    if (impact) return impact;
  }
  if (a.type === 'recorded_cash_flow_deficit' || a.type === 'recorded_cash_flow_surplus') {
    const impact = Math.abs(b.metric.amount ?? 0) - Math.abs(a.metric.amount ?? 0);
    if (impact) return impact;
  }
  if (a.type === 'transaction_classification_required') {
    const impact = (b.metric.count ?? 0) - (a.metric.count ?? 0);
    if (impact) return impact;
  }
  if (a.type === 'goal_delayed') {
    // The delayed template contains the ISO target date only once.
    const aDate = a.body.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
    const bDate = b.body.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
    if (aDate && bDate && aDate !== bDate) return aDate < bDate ? -1 : 1;
    if (aDate !== bDate) return aDate ? -1 : 1;
  }
  if (a.type === 'goal_unprojectable') {
    const subject = a.subject.kind === 'goal' && b.subject.kind === 'goal'
      ? a.subject.id < b.subject.id ? -1 : a.subject.id > b.subject.id ? 1 : 0
      : 0;
    if (subject) return subject;
  }
  if (a.type === 'goal_target_reached') {
    const impact = (b.metric.amount ?? 0) - (a.metric.amount ?? 0);
    if (impact) return impact;
    const subject = a.subject.kind === 'goal' && b.subject.kind === 'goal'
      ? a.subject.id < b.subject.id ? -1 : a.subject.id > b.subject.id ? 1 : 0
      : 0;
    if (subject) return subject;
  }

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function prioritizeFinancialInsights(
  candidates: readonly FinoraInsight[],
  limit = 3
): FinoraInsight[] {
  if (limit <= 0) return [];
  return [...candidates].sort(compareInsights).slice(0, limit);
}

export function computeFinancialInsights(
  facts: FinancialInsightFacts
): FinancialInsightResult {
  const candidates = detectFinancialInsights(facts);
  const suppressed = suppressFinancialInsights(candidates, facts);
  return { candidates: suppressed, homeInsights: prioritizeFinancialInsights(suppressed, 3) };
}
