import {
  FinancialInsightFacts,
  FinancialInsightResult,
  FinancialStateRecapState,
  FinoraInsight,
  InsightPriorityFamily,
  InsightType,
} from '../models/financialInsights';

/** ponytail: 3 bulan dana darurat = norma konservatif; ganti kalau metodologi resmi menetapkan 3-6. */
const EMERGENCY_FUND_MIN_MONTHS = 3;
/** ponytail: 0.9 = ambang "me pet" belum tervalidasi; satukan kalau P1 menetapkan. */
const BUDGET_PRESSURE_RATIO = 0.9;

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
  emergency_fund_thin: 1,
  budget_pressure: 2,
  financial_state_recap: 1,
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


function budgetUtilizationRatio(facts: FinancialInsightFacts): number | null {
  if (facts.budget.totalBudget <= 0) return null;
  return facts.budget.totalUsed / facts.budget.totalBudget;
}

/**
 * Recap state, decided in order and stopping at the first match. `null` means
 * "healthy" is not earned yet, so it falls through to neutral.
 */
function resolveRecapState(facts: FinancialInsightFacts): FinancialStateRecapState {
  // Both "can't judge yet" states: incomplete profile and the pending-methodology
  // state. Keeping both here means a recap never rides along beside the
  // profile-incomplete insight.
  if (
    facts.safeToSpend.status === 'incomplete_profile' ||
    facts.safeToSpend.status === 'methodology_pending'
  ) {
    return 'insufficient_data';
  }
  if (facts.financialPosition.status === 'incomplete') return 'no_transactions';

  const ratio = budgetUtilizationRatio(facts);
  const coverage = facts.metrics.emergencyFundCoverage;
  const isHealthy =
    facts.financialPosition.status === 'recorded_cash_flow_surplus' &&
    facts.safeToSpend.status === 'ready' &&
    facts.safeToSpend.shortfall === 0 &&
    ratio !== null &&
    ratio < BUDGET_PRESSURE_RATIO &&
    (coverage === null || coverage >= EMERGENCY_FUND_MIN_MONTHS);

  return isHealthy ? 'healthy' : 'neutral';
}

function recapInsight(facts: FinancialInsightFacts): FinoraInsight {
  const state = resolveRecapState(facts);
  const ratio = budgetUtilizationRatio(facts);
  const coverage = facts.metrics.emergencyFundCoverage;

  const heading: Record<FinancialStateRecapState, { title: string; label: string; body: string; group: FinoraInsight['group'] }> = {
    healthy: {
      title: 'Kondisi keuangan lagi sehat',
      label: 'Kondisi bulan ini',
      body: `Arus kas bulan ini masih surplus, anggaran terpakai ${Math.round((ratio ?? 0) * 100)}%, dan dana darurat kamu cukup. Pertahankan ritmenya, dan pertimbangkan menambah alokasi tabungan selagi longgar.`,
      group: 'progress',
    },
    neutral: {
      title: 'Semua masih wajar bulan ini',
      label: 'Kondisi bulan ini',
      body:
        coverage === null
          ? 'Belum ada sinyal yang perlu ditangani mendesak bulan ini. Lengkapi dana daruratmu biar penilaiannya makin lengkap, lalu cek lagi bulan depan.'
          : `Belum ada sinyal yang perlu ditangani mendesak bulan ini. Dana daruratmu sekitar ${coverage} bulan, jadi masih ada ruang untuk dirapikan.`,
      group: 'progress',
    },
    no_transactions: {
      title: 'Belum ada transaksi periode ini',
      label: 'Data transaksi',
      body: 'Belum ada mutasi tercatat di periode ini, jadi arus kas belum bisa dinilai. Yuk catat transaksi pertamamu supaya Finora bisa mulai membaca polamu.',
      group: 'needs_attention',
    },
    insufficient_data: {
      title: 'Profil keuangan belum lengkap',
      label: 'Kelengkapan profil',
      body: 'Profil keuanganmu belum lengkap, jadi kondisi bulan ini belum bisa dinilai. Lengkapi penghasilan, biaya pokok, dan komitmenmu dulu, nanti Finora rangkum otomatis.',
      group: 'needs_attention',
    },
  };

  const copy = heading[state];
  return {
    id: `financial_state_recap:${state}`,
    type: 'financial_state_recap',
    group: copy.group,
    priorityFamily: 'progress_positive_current_state',
    subject: globalSubject,
    title: copy.title,
    body: copy.body,
    metric: { label: copy.label, periodKey: facts.periodKey },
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

  const coverage = facts.metrics.emergencyFundCoverage;
  if (coverage !== null && coverage < EMERGENCY_FUND_MIN_MONTHS) {
    push(globalInsight(
      'emergency_fund_thin',
      'commitment_capacity',
      'Dana darurat masih tipis',
      `Dana darurat kamu baru menutup sekitar ${coverage} bulan biaya hidup.`,
      // Coverage in months lives in `amount`; the context adapter forwards it as rawValue.
      { label: 'Dana darurat', amount: coverage, periodKey: facts.periodKey }
    ));
  }

  const ratio = budgetUtilizationRatio(facts);
  if (ratio !== null && ratio >= BUDGET_PRESSURE_RATIO) {
    const pct = Math.round(ratio * 100);
    const over = Math.max(0, facts.budget.totalUsed - facts.budget.totalBudget);
    push(globalInsight(
      'budget_pressure',
      'recorded_financial_flow',
      'Anggaran hampir habis',
      over > 0
        ? `Anggaran bulan ini sudah terpakai ${pct}%, lewat ${formatRupiah(over)} dari batas.`
        : `Anggaran bulan ini sudah terpakai ${pct}% dari batas yang kamu tetapkan.`,
      { label: 'Pemakaian anggaran', amount: facts.budget.totalUsed, count: pct, periodKey: facts.periodKey }
    ));
  }

  // Always produced as a candidate; suppressed later if any real insight exists.
  push(recapInsight(facts));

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
  const filtered = candidates.filter((candidate) => {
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

  // A recap must never crowd out a real insight. The one exception is a healthy
  // recap: "cash surplus" is good news, not a problem, and the recap says more
  // (surplus + budget headroom + emergency fund) than the surplus line alone.
  // Only *that* recap outranks the surplus — never a shortfall, thin emergency
  // fund, budget pressure or unclassified transactions.
  const healthyRecap = filtered.find(
    (candidate) =>
      candidate.type === 'financial_state_recap' && candidate.id.endsWith(':healthy')
  );

  const hasRealInsight = filtered.some(
    (candidate) =>
      candidate.type !== 'financial_state_recap' &&
      !(healthyRecap && candidate.type === 'recorded_cash_flow_surplus')
  );

  // The surplus line is redundant once a healthy recap survives: the recap
  // already states the surplus alongside the rest, so drop it unconditionally.
  const withoutSurplus = healthyRecap
    ? filtered.filter((candidate) => candidate.type !== 'recorded_cash_flow_surplus')
    : filtered;

  if (!hasRealInsight) return withoutSurplus;

  return withoutSurplus.filter((candidate) => candidate.type !== 'financial_state_recap');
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
