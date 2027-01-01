/** Run: npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-assistant-p4.ts */
declare const require: any;
declare const __dirname: string;
const fs = require('fs');
const path = require('path');

const assert = {
  strictEqual(actual: unknown, expected: unknown, message = '') {
    if (actual !== expected) {
      throw new Error(`Assertion failed: ${actual} !== ${expected}. ${message}`);
    }
  },
  deepStrictEqual(actual: unknown, expected: unknown, message = '') {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`Assertion failed: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}. ${message}`);
    }
  },
  notStrictEqual(actual: unknown, expected: unknown, message = '') {
    if (actual === expected) {
      throw new Error(`Assertion failed: ${actual} === ${expected}. ${message}`);
    }
  },
  ok(value: unknown, message = '') {
    if (!value) {
      throw new Error(`Assertion failed: truthy expected. ${message}`);
    }
  },
};

import { FinoraInsight, FinancialInsightFacts, InsightType } from '../src/models/financialInsights';
import {
  AssistantCtaAction,
  AssistantDataMinContext,
} from '../src/models/financialAssistant';
import {
  buildAssistantContext,
  resolveAssistantPresentation,
} from '../src/services/financialAssistantContext';
import {
  buildAssistantGreeting,
  stripLeadingGreeting,
  getDeterministicFallback,
  shouldBypassAi,
  validateAssistantResponse,
} from '../src/services/financialAssistantFallback';
import {
  nextRotationInsight,
  shouldBypassForInsight,
  classifyNarrationError,
  rotationCandidates,
  narrationRequestKey,
  shouldApplyNarration,
  rotationSignature,
} from '../src/controllers/useFinancialAssistant';
import { formatPeriodKeyToLabel } from '../src/utils/date';
import { computeFinancialInsights, detectFinancialInsights } from '../src/services/financialInsightEngine';

const ALL_INSIGHT_TYPES: InsightType[] = [
  'financial_profile_incomplete',
  'transaction_classification_required',
  'safe_to_spend_shortfall',
  'recorded_cash_flow_deficit',
  'goal_delayed',
  'goal_unprojectable',
  'goal_target_reached',
  'recorded_cash_flow_surplus',
  'emergency_fund_thin',
  'budget_pressure',
  'financial_state_recap',
];

const mockInsight = (type: InsightType, overrides: Partial<FinoraInsight> = {}): FinoraInsight => ({
  id: `${type}:current_period`,
  type,
  group: 'needs_attention',
  priorityFamily: 'data_readiness',
  subject: { kind: 'global', id: 'current_period' },
  title: 'Mock Title',
  body: 'Mock Body',
  metric: { label: 'Metric', amount: 500_000, count: 3 },
  ...overrides,
});

// Full metrics shape (the facts builder receives all of it).
const FULL_METRICS = {
  netCashFlow: -300_000,
  savingsCapacity: 500_000,
  savingsRate: 10,
  expenseToIncomeRatio: 40,
  debtToIncomeRatio: 5,
  emergencyFundCoverage: 5,
  budgetUtilization: 40,
  discretionarySpending: 300_000,
  availableLiquidity: 2_000_000,
  unallocatedCash: 0,
  observedMonthlySpending: 2_300_000,
  netWorth: 2_500_000,
  observedMonthlyInflow: 2_000_000,
};
const FACTS_METRICS = {
  emergencyFundCoverage: 5,
  savingsCapacity: 500_000,
  availableLiquidity: 2_000_000,
  discretionarySpending: 300_000,
  observedMonthlySpending: 2_300_000,
};

const mockFacts: FinancialInsightFacts = {
  periodKey: '2026-11',
  safeToSpend: { status: 'ready', shortfall: 250_000, missingProfileFields: [] },
  financialPosition: {
    status: 'recorded_cash_flow_deficit',
    netCashFlow: -300_000,
    observedInflow: 2_000_000,
    observedOutflow: 2_300_000,
  },
  unclassifiedCount: 4,
  metrics: FACTS_METRICS,
  budget: { totalBudget: 3_000_000, totalUsed: 1_200_000 },
  goals: [
    {
      id: 'goal-1',
      name: 'Tabungan Nikah Pribadi Teddy & Rachel 2027',
      status: 'in_progress',
      is_target_met: false,
      deadline_status: 'DELAYED',
      projected_months: 18,
      target_date: '2027-06-01',
      current_progress: 5_000_000,
      target_amount: 50_000_000,
    },
  ],
};

console.log('Running P4 Finora Assistant self-checks...');

// 1. Presentation Decoupling
for (const type of ALL_INSIGHT_TYPES) {
  const insight = mockInsight(type);
  const pres = resolveAssistantPresentation(insight, mockFacts);
  assert.ok(pres.headline.length > 0, `Presentation must have headline for ${type}`);
  assert.ok(pres.statusBadge.length > 0, `Presentation must have statusBadge for ${type}`);
  assert.ok(pres.cta.label.length > 0, `Presentation must have cta.label for ${type}`);
  assert.ok(pres.allowedEvidence.length > 0, `Presentation must have allowedEvidence for ${type}`);
  assert.ok(pres.caveats.length > 0, `Presentation must have caveats for ${type}`);
}

// 2. Data Minimization Context Contract
const goalInsight = mockInsight('goal_delayed', {
  subject: { kind: 'goal', id: 'goal-1', name: 'Private Goal Note' },
});
const context: AssistantDataMinContext = buildAssistantContext(goalInsight, mockFacts);
assert.strictEqual(context.version, 'p4');
assert.strictEqual(context.insightId, goalInsight.id, 'insightId must be bound to context');
assert.strictEqual((context as any).user_id, undefined, 'Zero user_id');
assert.strictEqual((context as any).name, undefined, 'Zero user name');
assert.strictEqual((context as any).email, undefined, 'Zero email');
assert.strictEqual((context as any).transactions, undefined, 'Zero transactions array');
assert.strictEqual((context as any).merchant, undefined, 'Zero merchant');

// Check generic goal categorization (no personal names / notes leaked)
assert.ok(context.supportingFacts.goalInfo, 'Goal info present');
assert.strictEqual(
  context.supportingFacts.goalInfo?.categoryGeneric,
  'Pernikahan',
  'Goal name should be mapped to generic category'
);
assert.ok(
  !JSON.stringify(context).includes('Teddy & Rachel'),
  'Context must NOT contain user private personal notes'
);

// 3. CTA Mapping Completeness
const VALID_CTA_ACTIONS: AssistantCtaAction[] = [
  'NAVIGATE_PROFILE',
  'NAVIGATE_CLASSIFY',
  'NAVIGATE_GOALS',
  'VIEW_STS_BREAKDOWN',
  'NAVIGATE_BUDGET',
  'VIEW_TRANSACTIONS',
];
for (const type of ALL_INSIGHT_TYPES) {
  const pres = resolveAssistantPresentation(mockInsight(type), mockFacts);
  assert.ok(
    VALID_CTA_ACTIONS.includes(pres.cta.action),
    `CTA action ${pres.cta.action} must be in valid union for ${type}`
  );
}

// 4. AI Bypass Invariant
assert.strictEqual(shouldBypassAi('financial_profile_incomplete'), true);
assert.strictEqual(shouldBypassAi('transaction_classification_required'), true);
assert.strictEqual(shouldBypassAi('safe_to_spend_shortfall'), false);
assert.strictEqual(shouldBypassAi('recorded_cash_flow_deficit'), false);
assert.strictEqual(shouldBypassAi('goal_delayed'), false);
assert.strictEqual(shouldBypassAi('goal_unprojectable'), false);
assert.strictEqual(shouldBypassAi('goal_target_reached'), false);
assert.strictEqual(shouldBypassAi('recorded_cash_flow_surplus'), false);

// 5. Fallback Integrity for all 8 insight types
for (const type of ALL_INSIGHT_TYPES) {
  const insight = mockInsight(type);
  const fallback = getDeterministicFallback(insight);
  assert.ok(typeof fallback === 'string', `Fallback must be string for ${type}`);
  assert.ok(fallback.length >= 40, `Fallback must be substantial for ${type}`);
  assert.ok(
    !fallback.includes('undefined') && !fallback.includes('NaN'),
    `Fallback must not contain undefined or NaN for ${type}`
  );
}

// 6. Insight ID Response Binding Invariant Tests (P4-INV-003)
const allowedEvidenceIds = ['profile_status', 'period_key'];
const targetInsightId = 'safe_to_spend_shortfall:current_period';

// 6a. exact insightId match -> ACCEPT
const matchPayload = {
  echoed_insight_id: targetInsightId,
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status'],
};
const matchRes = validateAssistantResponse(matchPayload, allowedEvidenceIds, targetInsightId);
assert.strictEqual(matchRes.isValid, true, 'exact insightId match -> ACCEPT');
assert.strictEqual(matchRes.explanation, matchPayload.natural_explanation);
assert.strictEqual(matchRes.echoedInsightId, targetInsightId);

// 6b. insightId mismatch -> REJECT -> fallback
const mismatchPayload = {
  echoed_insight_id: 'different_insight_id:current_period',
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status'],
};
const mismatchRes = validateAssistantResponse(mismatchPayload, allowedEvidenceIds, targetInsightId);
assert.strictEqual(mismatchRes.isValid, false, 'insightId mismatch -> REJECT');

// 6c. missing echoed_insight_id -> REJECT -> fallback
const missingPayload = {
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status'],
};
const missingRes = validateAssistantResponse(missingPayload, allowedEvidenceIds, targetInsightId);
assert.strictEqual(missingRes.isValid, false, 'missing echoed_insight_id -> REJECT');

// 6d. malformed echoed_insight_id -> REJECT -> fallback
const malformedPayload1 = {
  echoed_insight_id: 12345,
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status'],
};
const malformedRes1 = validateAssistantResponse(malformedPayload1, allowedEvidenceIds, targetInsightId);
assert.strictEqual(malformedRes1.isValid, false, 'malformed (numeric) echoed_insight_id -> REJECT');

const malformedPayload2 = {
  echoed_insight_id: '   ',
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status'],
};
const malformedRes2 = validateAssistantResponse(malformedPayload2, allowedEvidenceIds, targetInsightId);
assert.strictEqual(malformedRes2.isValid, false, 'malformed (blank) echoed_insight_id -> REJECT');

// 6e. correct insightId + unknown evidence ID -> REJECT -> fallback
const badEvidencePayload = {
  echoed_insight_id: targetInsightId,
  natural_explanation: 'Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda.',
  echoed_evidence_ids: ['profile_status', 'hallucinated_unknown_evidence'],
};
const badEvidenceRes = validateAssistantResponse(badEvidencePayload, allowedEvidenceIds, targetInsightId);
assert.strictEqual(badEvidenceRes.isValid, false, 'correct insightId + unknown evidence ID -> REJECT');

// 6f. short or empty natural_explanation -> REJECT
const shortPayload = {
  echoed_insight_id: targetInsightId,
  natural_explanation: 'Singkat',
  echoed_evidence_ids: ['profile_status'],
};
const shortRes = validateAssistantResponse(shortPayload, allowedEvidenceIds, targetInsightId);
assert.strictEqual(shortRes.isValid, false, 'short natural_explanation -> REJECT');

// 7. ZERO GEMINI or gemini across src/ directory
function getAllSourceFiles(dir: string, result: string[] = []): string[] {
  const entries = fs.readdirSync(dir);
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      getAllSourceFiles(fullPath, result);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry)) {
      result.push(fullPath);
    }
  }
  return result;
}

const allSrcFiles = getAllSourceFiles(path.join(__dirname, '../src'));
for (const filePath of allSrcFiles) {
  const content = fs.readFileSync(filePath, 'utf8');
  assert.ok(
    !content.toLowerCase().includes('gemini'),
    `ZERO GEMINI/gemini invariant violated in: ${filePath}`
  );
}

// 8. ZERO active 60/20/20 execution in src/views/screens/
const screenFiles = getAllSourceFiles(path.join(__dirname, '../src/views/screens'));
for (const filePath of screenFiles) {
  const content = fs.readFileSync(filePath, 'utf8');
  assert.ok(
    !content.includes('analyzeSmartAdvisor') &&
      !content.includes('smartAdvisorService') &&
      !content.includes('generateSmartAdvisorNarrative'),
    `ZERO active 60/20/20 execution violated in screen file: ${filePath}`
  );
}

// 9. Home Screen Decommission
const homeScreenPath = path.join(__dirname, '../src/views/screens/HomeScreen.tsx');
const homeScreenContent = fs.readFileSync(homeScreenPath, 'utf8');
assert.ok(
  homeScreenContent.includes('FinoraAssistantCard'),
  'HomeScreen must include FinoraAssistantCard'
);
assert.ok(
  !homeScreenContent.includes('AdvisorCard'),
  'HomeScreen must not import or render legacy AdvisorCard'
);

// 10. Casual narrative tone + frontend-only greeting
// The AI never receives the name, so personalisation lives here.
assert.ok(
  buildAssistantGreeting('Lades Aviv', 'recorded_cash_flow_deficit').includes('Lades'),
  'Greeting must use the first name'
);
assert.ok(
  !buildAssistantGreeting('Lades Aviv', 'recorded_cash_flow_deficit').includes('Aviv'),
  'Greeting must not include the rest of the name'
);
assert.strictEqual(
  buildAssistantGreeting(undefined, 'safe_to_spend_shortfall'),
  '',
  'Empty user name must yield an empty greeting'
);
assert.strictEqual(buildAssistantGreeting('   ', 'goal_delayed'), '', 'Whitespace name yields empty greeting');

// Deterministic per type, and stable across repeated calls (no randomness).
for (const type of ALL_INSIGHT_TYPES) {
  const first = buildAssistantGreeting('Lades', type);
  assert.strictEqual(buildAssistantGreeting('Lades', type), first, `Greeting for ${type} must be deterministic`);
  assert.ok(first.length > 0 && first.length <= 80, `Greeting for ${type} must be one short sentence`);
}

// Fallbacks stay substantial, free of undefined/NaN, and never carry a user name.
for (const type of ALL_INSIGHT_TYPES) {
  const text = getDeterministicFallback(mockInsight(type));
  assert.ok(text.length >= 40, `Fallback for ${type} must be at least 40 characters`);
  assert.ok(!text.includes('undefined') && !text.includes('NaN'), `Fallback for ${type} must not leak undefined/NaN`);
  for (const name of ['Lades', 'Aviv', 'Teddy', 'Rachel', 'Pengguna']) {
    assert.ok(!text.includes(name), `Fallback for ${type} must not contain any user name`);
  }
  // Casual tone: must not start with a formal greeting.
  assert.ok(!/^(Halo|Hai|Haloo|Selamat pagi|Selamat siang)/i.test(text), `Fallback for ${type} must not greet`);
}

// Numbers still interpolate exactly as before.
const deficitText = getDeterministicFallback(mockInsight('recorded_cash_flow_deficit'));
assert.ok(deficitText.includes('Rp500.000'), 'Deficit fallback must keep the exact amount');
const classifyText = getDeterministicFallback(mockInsight('transaction_classification_required'));
assert.ok(classifyText.includes('3'), 'Classification fallback must keep the exact count');

// Data minimisation still holds with a name available.
const namedContext = buildAssistantContext(mockInsight('safe_to_spend_shortfall'), mockFacts);
assert.ok(
  !JSON.stringify(namedContext).includes('Lades'),
  'AI context must never include the user name'
);

// 11. Leading-greeting guard (the deployed prompt still says "Halo, ...")
assert.strictEqual(stripLeadingGreeting('Halo, kami melihat bahwa...'), 'kami melihat bahwa...');
assert.strictEqual(stripLeadingGreeting('Halo, Ladesh! Kayaknya...'), 'Kayaknya...');
assert.strictEqual(stripLeadingGreeting('Hai Aditya, target kamu...'), 'target kamu...');
assert.strictEqual(stripLeadingGreeting('Bulan ini pengeluaran...'), 'Bulan ini pengeluaran...');
assert.strictEqual(stripLeadingGreeting('Halo'), '');
// Must not eat real words that merely start like a greeting.
assert.strictEqual(stripLeadingGreeting('Halo-halo di toko'), 'Halo-halo di toko');

// Greeting + AI text that already greets => exactly one greeting in the result.
const aiSaid = 'Halo, kami melihat bahwa arus kas minus.';
const ourGreeting = 'Hmm, Aditya, ada yang perlu kita lihat.';
const combined = `${ourGreeting} ${stripLeadingGreeting(aiSaid)}`.trim();
assert.strictEqual(combined, 'Hmm, Aditya, ada yang perlu kita lihat. kami melihat bahwa arus kas minus.');
assert.strictEqual((combined.match(/halo/gi) || []).length, 0, 'Result must contain no leftover greeting');
assert.ok(!combined.startsWith('Halo'), 'Result must not start with the model greeting');

// 12. No leftover formal language in any narrative surface
// Banned words plus the stiff phrasings the old copy leaned on.
const FORMAL: RegExp[] = [
  /\bAnda\b/,
  /\bkami\b/i,
  /sangat penting/i,
  /kondisi ini/i,
  /berdasarkan mutasi/i,
  /dihitung berdasarkan/i,
  /bersifat/i,
  /dapat dihitung/i,
  /dapat membantu/i,
  /telah terpenuhi/i,
  /yang dialokasikan/i,
];
for (const type of ALL_INSIGHT_TYPES) {
  const fallback = getDeterministicFallback(mockInsight(type));
  const caveats = resolveAssistantPresentation(mockInsight(type), mockFacts).caveats;
  assert.ok(caveats.length > 0, `Caveat for ${type} must exist`);
  for (const phrase of [fallback, ...caveats]) {
    for (const pattern of FORMAL) {
      assert.ok(!pattern.test(phrase), `Formal language ${pattern} found in ${type}: ${phrase}`);
    }
    assert.ok(!phrase.includes('undefined') && !phrase.includes('NaN'), `Placeholder leak in ${type}`);
  }
}

// 13. New insight types: detection thresholds
const factsWith = (over: Partial<FinancialInsightFacts>): FinancialInsightFacts => ({ ...mockFacts, ...over });
const typesOf = (f: FinancialInsightFacts) =>
  detectFinancialInsights(f).map((c) => c.type);

// emergency_fund_thin: < 3 months fires, >= 3 or null does not.
assert.ok(typesOf(factsWith({ metrics: { ...FACTS_METRICS, emergencyFundCoverage: 2.5 } })).includes('emergency_fund_thin'));
assert.ok(!typesOf(factsWith({ metrics: { ...FACTS_METRICS, emergencyFundCoverage: 5 } })).includes('emergency_fund_thin'));
assert.ok(!typesOf(factsWith({ metrics: { ...FACTS_METRICS, emergencyFundCoverage: null } })).includes('emergency_fund_thin'));

// budget_pressure: >= 90% fires, 50% and zero budget do not.
assert.ok(typesOf(factsWith({ budget: { totalBudget: 1_000_000, totalUsed: 950_000 } })).includes('budget_pressure'));
assert.ok(!typesOf(factsWith({ budget: { totalBudget: 1_000_000, totalUsed: 500_000 } })).includes('budget_pressure'));
assert.ok(!typesOf(factsWith({ budget: { totalBudget: 0, totalUsed: 0 } })).includes('budget_pressure'));

// 14. Recap state selection, exactly one state per fixture.
// Read through computeFinancialInsights/homeInsights: that is the path the card
// renders. Reading raw detection here once hid a dead `healthy` state for an
// entire round, because suppression always dropped it.
const recapState = (f: FinancialInsightFacts): string | undefined => {
  const recap = computeFinancialInsights(f).homeInsights.find((c) => c.type === 'financial_state_recap');
  return recap ? recap.id.split(':')[1] : undefined;
};
const healthyFacts = factsWith({
  safeToSpend: { status: 'ready', shortfall: 0, missingProfileFields: [] },
  financialPosition: { status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2_300_000, observedOutflow: 2_000_000 },
  metrics: { ...FACTS_METRICS, emergencyFundCoverage: 5 },
  budget: { totalBudget: 3_000_000, totalUsed: 1_200_000 },
  // "Healthy" only holds when nothing else needs attention. The shared fixture
  // carries a delayed goal and 4 unclassified transactions — both real insights,
  // so both would (correctly) suppress the recap.
  goals: [],
  unclassifiedCount: 0,
});
assert.strictEqual(recapState(healthyFacts), 'healthy');
// Each state needs a fixture with no competing real insight, otherwise the recap
// is (correctly) suppressed and there is no state to read.
// Neutral = judged but neither clearly healthy nor a problem. A surplus would
// make it healthy, and >=90% budget would raise budget_pressure, so this
// fixture is "balanced flow, budget still comfortable, emergency fund fine".
const neutralFacts = factsWith({
  safeToSpend: { status: 'ready', shortfall: 0, missingProfileFields: [] },
  financialPosition: { status: 'recorded_cash_flow_balanced', netCashFlow: 0, observedInflow: 2_000_000, observedOutflow: 2_000_000 },
  metrics: { ...FACTS_METRICS, emergencyFundCoverage: 5 },
  budget: { totalBudget: 3_000_000, totalUsed: 1_200_000 },
  goals: [],
  unclassifiedCount: 0,
});
assert.strictEqual(recapState(neutralFacts), 'neutral');

const noTxFacts = factsWith({
  financialPosition: { status: 'incomplete', netCashFlow: null, observedInflow: 0, observedOutflow: 0 },
  safeToSpend: { status: 'ready', shortfall: 0, missingProfileFields: [] },
  goals: [],
  unclassifiedCount: 0,
});
assert.strictEqual(recapState(noTxFacts), 'no_transactions');

// Profile-incomplete surfaces `financial_profile_incomplete`, not a recap.
assert.strictEqual(recapState(factsWith({
  safeToSpend: { status: 'incomplete_profile', shortfall: 0, missingProfileFields: ['monthly_income'] },
})), undefined);
assert.ok(
  computeFinancialInsights(factsWith({
    safeToSpend: { status: 'incomplete_profile', shortfall: 0, missingProfileFields: ['monthly_income'] },
  })).homeInsights.some((i) => i.type === 'financial_profile_incomplete'),
  'profile-incomplete insight must win over any recap'
);

// The insufficient_data recap is still a real fallback: methodology pending with
// no other insight must produce it.
const methodologyFacts = factsWith({
  safeToSpend: { status: 'methodology_pending', shortfall: 0, missingProfileFields: [] },
  financialPosition: { status: 'incomplete', netCashFlow: null, observedInflow: 0, observedOutflow: 0 },
  goals: [],
  unclassifiedCount: 0,
});
assert.strictEqual(recapState(methodologyFacts), 'insufficient_data');

// 15b. A healthy recap must actually reach the user (it used to be impossible:
// the surplus insight it requires always outranked it).
const healthyHome = computeFinancialInsights(healthyFacts).homeInsights;
assert.strictEqual(healthyHome[0].type, 'financial_state_recap', 'healthy recap must be the top insight');
assert.ok(healthyHome[0].id.endsWith(':healthy'), 'healthy recap id must end with :healthy');
assert.ok(
  !healthyHome.some((i) => i.type === 'recorded_cash_flow_surplus'),
  'surplus must be absorbed by the healthy recap, not shown beside it'
);

// Healthy recap must NOT outrank a real problem.
const thinFundHome = computeFinancialInsights(
  factsWith({
    safeToSpend: { status: 'ready', shortfall: 0, missingProfileFields: [] },
    financialPosition: { status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2_300_000, observedOutflow: 2_000_000 },
    metrics: { ...FACTS_METRICS, emergencyFundCoverage: 2.5 },
    goals: [],
    unclassifiedCount: 0,
  })
).homeInsights;
assert.strictEqual(thinFundHome[0].type, 'emergency_fund_thin', 'thin emergency fund beats the healthy recap');

const tightBudgetHome = computeFinancialInsights(
  factsWith({
    safeToSpend: { status: 'ready', shortfall: 0, missingProfileFields: [] },
    financialPosition: { status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2_300_000, observedOutflow: 2_000_000 },
    budget: { totalBudget: 1_000_000, totalUsed: 950_000 },
    goals: [],
    unclassifiedCount: 0,
  })
).homeInsights;
assert.strictEqual(tightBudgetHome[0].type, 'budget_pressure', 'budget pressure beats the healthy recap');

// Without a healthy recap, surplus must still appear exactly as before.
const noHealthyRecapHome = computeFinancialInsights(
  factsWith({
    safeToSpend: { status: 'incomplete_profile', shortfall: 0, missingProfileFields: ['monthly_income'] },
    // Explicit surplus: the shared fixture is a deficit, which has no surplus to keep.
    financialPosition: { status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2_300_000, observedOutflow: 2_000_000 },
    goals: [],
    unclassifiedCount: 0,
  })
).homeInsights;
assert.ok(
  noHealthyRecapHome.some((i) => i.type === 'recorded_cash_flow_surplus'),
  'surplus must survive whenever there is no healthy recap'
);
assert.ok(
  !noHealthyRecapHome.some((i) => i.type === 'financial_state_recap'),
  'recap must stay suppressed when a real insight exists'
);

// 15. Recap never crowds out a real insight
const withShortfall = factsWith({
  safeToSpend: { status: 'ready', shortfall: 250_000, missingProfileFields: [] },
  unclassifiedCount: 0,
});
const shortfallResult = computeFinancialInsights(withShortfall);
assert.ok(!shortfallResult.homeInsights.some((i) => i.type === 'financial_state_recap'), 'Recap must be suppressed when real insights exist');
assert.strictEqual(shortfallResult.homeInsights[0].type, 'safe_to_spend_shortfall');

// 16. New types still keep facts name-free
for (const type of ['emergency_fund_thin', 'budget_pressure', 'financial_state_recap'] as InsightType[]) {
  const ctx = buildAssistantContext(mockInsight(type), mockFacts);
  const serialized = JSON.stringify(ctx);
  for (const leak of ['Lades', 'Aviv', 'user_id', '@']) {
    assert.ok(!serialized.includes(leak), `Context for ${type} must not leak ${leak}`);
  }
}

// 17. One shared month formatter: narrative, metric, evidence and caveat agree
for (const [coverage, expected] of [[0.4, '0,4'], [2.5, '2,5'], [0.04, 'kurang dari 0,1']] as const) {
  const insight = mockInsight('emergency_fund_thin', { metric: { label: 'Dana darurat', amount: coverage, periodKey: '2026-11' } });
  const presentation = resolveAssistantPresentation(insight, mockFacts);
  const context = buildAssistantContext(insight, mockFacts, presentation);

  const narrative = getDeterministicFallback(context);
  assert.ok(narrative.includes(expected), `narrative must show "${expected}" for ${coverage}`);
  assert.ok(!narrative.includes('0 bulan'), `narrative must not claim 0 months for ${coverage}`);
  assert.ok(String(presentation.metricValue).includes(expected), `metricValue must show "${expected}"`);
  assert.strictEqual(presentation.allowedEvidence[0].formattedValue, presentation.metricValue, 'evidence must match metricValue');
  assert.ok(String(presentation.caveats[0]).includes(expected), `caveat must show "${expected}"`);
}

// budget_pressure must name the same numbers in narrative, metric and evidence
const budgetInsight = mockInsight('budget_pressure', {
  metric: { label: 'Pemakaian anggaran', amount: 2_700_000, count: 90, periodKey: '2026-11' },
});
const budgetPres = resolveAssistantPresentation(budgetInsight, mockFacts);
const budgetNarrative = getDeterministicFallback(buildAssistantContext(budgetInsight, mockFacts, budgetPres));
assert.ok(budgetNarrative.includes('90%'), 'narrative must state the same percentage as metricValue');
assert.ok(budgetNarrative.includes('Rp2.700.000'), 'narrative must state the same rupiah as evidence');
assert.strictEqual(budgetPres.metricValue, '90%');
assert.ok(budgetPres.allowedEvidence.some((e) => e.id === 'budget_total'), 'total budget evidence keeps the rupiah unambiguous');
assert.strictEqual(budgetPres.cta.action, 'NAVIGATE_BUDGET');
assert.strictEqual(budgetPres.cta.label, 'Atur Anggaran');

// 18. Tone: no template opening/closing, and openings are not all calls to action
const fallbackTexts = ALL_INSIGHT_TYPES.map((t) => getDeterministicFallback(mockInsight(t)));
const actionOpenings = fallbackTexts.filter((t) =>
  /^(Yuk|Coba|Ayo|Mari)\b/i.test(t.trim())
);
assert.ok(actionOpenings.length <= 4, `at most 4 narratives may open with a call to action, got ${actionOpenings.length}`);
const cobaClosings = fallbackTexts.filter((t) => /\b(Coba|Yuk)\b[^.]*\.?\s*$/i.test(t.trim()));
assert.ok(cobaClosings.length <= 4, 'closings must vary, not all end with Coba/Yuk');

// 19. CTA: every presentation action is reachable and labelled
for (const type of ALL_INSIGHT_TYPES) {
  const pres = resolveAssistantPresentation(mockInsight(type), mockFacts);
  assert.ok(VALID_CTA_ACTIONS.includes(pres.cta.action), `CTA ${pres.cta.action} for ${type} must be in the union`);
  assert.ok(pres.cta.label.trim().length > 0, `CTA label for ${type} must not be empty`);
}
// emergency_fund_thin must not claim the profile is incomplete — it can't be, by definition.
assert.strictEqual(resolveAssistantPresentation(mockInsight('emergency_fund_thin'), mockFacts).cta.label, 'Perbarui Profil');

// 20. Rotation: refresh moves only within the same priority family
const goalA = mockInsight('goal_delayed', { id: 'goal_delayed:goal-a', priorityFamily: 'goal_viability' });
const goalB = mockInsight('goal_delayed', { id: 'goal_delayed:goal-b', priorityFamily: 'goal_viability' });
const readiness = mockInsight('financial_profile_incomplete', { id: 'financial_profile_incomplete:x', priorityFamily: 'data_readiness' });

const twoGoals = [goalA, goalB];
const seen = new Set<string>();
for (let i = 0; i < 3; i += 1) {
  const picked = nextRotationInsight(twoGoals, goalA, i);
  seen.add(picked!.id);
}
assert.ok(seen.size > 1, 'refresh must alternate between same-family candidates');

// A data-readiness blocker is never rotated away, and lower priority never wins.
const guarded = nextRotationInsight([readiness, goalA], readiness, 1);
assert.strictEqual(guarded!.id, readiness.id, 'data-readiness insight must never be rotated out');
assert.strictEqual(nextRotationInsight([goalA], goalA, 5)!.id, goalA.id, 'single candidate must not fabricate rotation');

// 21. Bypass must be narrow: only data-readiness insights skip the AI.
// Regression: profileIncomplete/unclassifiedTxCount used to disable AI for EVERY
// insight, which made refresh a no-op on emergency_fund_thin and friends.
assert.strictEqual(
  shouldBypassForInsight(mockInsight('financial_profile_incomplete')),
  true,
  'profile-incomplete must bypass AI'
);
assert.strictEqual(
  shouldBypassForInsight(mockInsight('transaction_classification_required')),
  true,
  'classification-required must bypass AI'
);
for (const type of [
  'emergency_fund_thin',
  'budget_pressure',
  'safe_to_spend_shortfall',
  'recorded_cash_flow_deficit',
  'goal_delayed',
] as InsightType[]) {
  assert.strictEqual(
    shouldBypassForInsight(mockInsight(type)),
    false,
    `${type} must still be allowed to call the AI even when the profile is incomplete or transactions are unclassified`
  );
}
// An insufficient_data recap is NOT a bypass type.
assert.strictEqual(
  shouldBypassForInsight(mockInsight('financial_state_recap', { id: 'financial_state_recap:insufficient_data' })),
  false,
  'insufficient_data recap must be allowed to call the AI'
);
assert.strictEqual(shouldBypassForInsight(null), false);

// 22. Narration error classification surfaces 429s honestly
assert.strictEqual(classifyNarrationError('429 too many requests'), 'rate_limited');
assert.strictEqual(classifyNarrationError('Quota exceeded: rate limit reached'), 'rate_limited');
assert.strictEqual(classifyNarrationError('Too Many Requests'), 'rate_limited');
assert.strictEqual(classifyNarrationError('Koneksi ke layanan AI terputus.'), 'failed');
assert.strictEqual(classifyNarrationError('Layanan AI menolak permintaan (kode 503).'), 'failed');
assert.strictEqual(classifyNarrationError(null), null);
assert.strictEqual(classifyNarrationError(undefined), null);
assert.strictEqual(classifyNarrationError(''), null);

// 23. canRotate is true only with >1 same-priority candidate
assert.strictEqual(rotationCandidates([goalA, goalB], goalA).length > 1, true);
assert.strictEqual(rotationCandidates([goalA], goalA).length > 1, false);
assert.strictEqual(rotationCandidates([readiness, goalA], readiness).length > 1, false, 'readiness never rotates');

// 24. AI request guard: identical content must never re-fetch.
// Regression: an inline `budget` object in App.tsx changed identity every render,
// which cascaded into `facts` -> `context` -> the AI effect and fired one edge
// function request per render, burning the Gemini quota.
const keyCtx = (raw: number | undefined, count: number | undefined) => ({
  insightId: 'emergency_fund_thin:current_period',
  keyMetric: { label: 'Dana darurat', formattedValue: '0,4 bulan', rawValue: raw, count },
});

// Same content, different object identity -> same key (no new request).
assert.strictEqual(
  narrationRequestKey(keyCtx(0.4, undefined), 0),
  narrationRequestKey(keyCtx(0.4, undefined), 0),
  'identical context must produce an identical request key'
);
assert.deepStrictEqual(
  { ...keyCtx(0.4, undefined) },
  { ...keyCtx(0.4, undefined) },
  'sanity: the two contexts are equal in content'
);

// Different content -> different key (a real change must still fetch).
assert.notStrictEqual(narrationRequestKey(keyCtx(0.4, undefined), 0), narrationRequestKey(keyCtx(2.5, undefined), 0), 'coverage change must change the key');
assert.notStrictEqual(narrationRequestKey(keyCtx(undefined, 90), 0), narrationRequestKey(keyCtx(undefined, 95), 0), 'percentage change must change the key');
assert.notStrictEqual(narrationRequestKey(keyCtx(0.4, undefined), 0), narrationRequestKey(keyCtx(0.4, undefined), 1), 'refresh must change the key');

// Different insight -> different key.
assert.notStrictEqual(
  narrationRequestKey({ insightId: 'budget_pressure:current_period', keyMetric: { label: 'x', formattedValue: 'x', rawValue: 0.4 } }, 0),
  narrationRequestKey(keyCtx(0.4, undefined), 0),
  'a different insight must produce a different key'
);

// Simulate the render loop: N identical recomputations, one distinct key.
const keys = Array.from({ length: 20 }, () => narrationRequestKey({ ...keyCtx(0.4, undefined) }, 0));
assert.strictEqual(new Set(keys).size, 1, '20 re-renders with equal content must collapse to ONE request key');

// 25. Response acceptance is decided by the request key, not a generation.
// Regression: a cleanup between request and response (identity churn upstream)
// bumped the generation, so the response was thrown away AND the key guard
// blocked a retry — the card stayed on the deterministic text forever.
assert.strictEqual(shouldApplyNarration('K', 'K', true), true, 'same key + mounted must apply');
assert.strictEqual(shouldApplyNarration('K', 'K', false), false, 'unmounted must not apply');
assert.strictEqual(shouldApplyNarration('K', 'K2', true), false, 'superseded key must not apply');

// Pure replay of the exact reported scenario:
//   run A fires with key K -> cleanup runs -> response for K arrives, current key still K.
let lastRequestRef = '';
let mounted = true;
const acceptance = (responseKey: string) => shouldApplyNarration(responseKey, lastRequestRef, mounted);

lastRequestRef = 'K';              // run A: key recorded, request in flight
// ...cleanup happens here (no key change)...
assert.strictEqual(acceptance('K'), true, 'response must survive a cleanup that did not change the key');

// A genuinely superseded request must still be dropped.
lastRequestRef = 'K2';             // run B for a different insight
assert.strictEqual(acceptance('K'), false, 'old response must be dropped once the key moved on');

// Unmount must drop everything.
lastRequestRef = 'K';
mounted = false;
assert.strictEqual(acceptance('K'), false, 'response after unmount must be dropped');

// 26. The guard still collapses identity churn to a single request (unchanged).
const churn = Array.from({ length: 20 }, () =>
  narrationRequestKey({ insightId: 'emergency_fund_thin:current_period', keyMetric: { label: 'x', formattedValue: 'x', rawValue: 0.4 } }, 0)
);
assert.strictEqual(new Set(churn).size, 1, '20 renders with equal content must still collapse to ONE key');

// 27. Rotation must work ACROSS priority families (Tabi's "tombol pajangan").
const thinFund = mockInsight('emergency_fund_thin', {
  id: 'emergency_fund_thin:current_period',
  priorityFamily: 'commitment_capacity',
  metric: { label: 'Dana darurat', amount: 0.4, periodKey: '2026-12' },
});
const pressure = mockInsight('budget_pressure', {
  id: 'budget_pressure:current_period',
  priorityFamily: 'recorded_financial_flow',
  metric: { label: 'Pemakaian anggaran', amount: 2_700_000, count: 95, periodKey: '2026-12' },
});
const crossFamily = [thinFund, pressure];

const crossSequence = [0, 1, 2, 3].map((i) => nextRotationInsight(crossFamily, thinFund, i)!.id);
assert.deepStrictEqual(crossSequence, [
  'emergency_fund_thin:current_period',
  'budget_pressure:current_period',
  'emergency_fund_thin:current_period',
  'budget_pressure:current_period',
], 'refresh must alternate across families, wrapping at the end');
assert.notStrictEqual(crossSequence[0], crossSequence[1], 'index 1 must differ from index 0');

// A single candidate never rotates.
const solo = [thinFund];
assert.deepStrictEqual(
  [0, 1, 2, 3].map((i) => nextRotationInsight(solo, thinFund, i)!.id),
  Array(4).fill('emergency_fund_thin:current_period'),
  'a single candidate must never change'
);

// Data readiness is pinned: never rotated out.
assert.deepStrictEqual(
  [0, 1, 2, 3].map((i) => nextRotationInsight([readiness, thinFund, pressure], readiness, i)!.id),
  Array(4).fill(readiness.id),
  'data_readiness must never be rotated away'
);

// A recap is a fallback, never a rotation peer.
const recap = mockInsight('financial_state_recap', { id: 'financial_state_recap:neutral', priorityFamily: 'progress_positive_current_state' });
assert.deepStrictEqual(
  rotationCandidates([thinFund, pressure, recap], thinFund).map((i) => i.id),
  ['emergency_fund_thin:current_period', 'budget_pressure:current_period'],
  'recap must not join a pool that has real insights'
);

// 28. rotationSignature: data changes reset the effective index to 0.
assert.strictEqual(rotationSignature(crossFamily), rotationSignature([...crossFamily]), 'same data must give the same signature');
assert.notStrictEqual(
  rotationSignature(crossFamily),
  rotationSignature([thinFund, { ...pressure, metric: { ...pressure.metric, count: 99 } }]),
  'a changed metric must change the signature'
);
assert.notStrictEqual(
  rotationSignature(crossFamily),
  rotationSignature([pressure, thinFund]),
  'a reordered candidate list must change the signature'
);
// Effective index rule used by the controller: index applies only when the
// signature is unchanged, otherwise the card snaps back to the top insight.
const effectiveIndex = (previousSig: string, currentSig: string, index: number) =>
  previousSig === currentSig ? index : 0;
assert.strictEqual(effectiveIndex(rotationSignature(crossFamily), rotationSignature(crossFamily), 2), 2, 'unchanged data keeps the rotation');
assert.strictEqual(
  effectiveIndex(rotationSignature(crossFamily), rotationSignature([thinFund]), 2),
  0,
  'changed data must snap back to index 0'
);

// 29. periodKey stays a raw key internally, but reads humanly in the UI.
assert.strictEqual(formatPeriodKeyToLabel('2026-12'), 'Desember 2026');
const periodInsight = mockInsight('safe_to_spend_shortfall', {
  metric: { label: 'Kelebihan komitmen', amount: 250_000, periodKey: '2026-12' },
});
const periodFacts = { ...mockFacts, periodKey: '2026-12' };
const periodCtx = buildAssistantContext(periodInsight, periodFacts, resolveAssistantPresentation(periodInsight, periodFacts));
assert.strictEqual(periodCtx.periodKey, '2026-12', 'context keeps the raw key for identity');
const periodEvidence = resolveAssistantPresentation(periodInsight, periodFacts).allowedEvidence.find((e) => e.id === 'period_key');
assert.strictEqual(periodEvidence?.formattedValue, 'Desember 2026', 'evidence must show the human label');

console.log('All P4 Finora Assistant self-checks passed successfully.');
