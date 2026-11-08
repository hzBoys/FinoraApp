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
  getDeterministicFallback,
  shouldBypassAi,
  validateAssistantResponse,
} from '../src/services/financialAssistantFallback';
import { isAsyncResponseCurrent } from '../src/controllers/useFinancialAssistant';

const ALL_INSIGHT_TYPES: InsightType[] = [
  'financial_profile_incomplete',
  'transaction_classification_required',
  'safe_to_spend_shortfall',
  'recorded_cash_flow_deficit',
  'goal_delayed',
  'goal_unprojectable',
  'goal_target_reached',
  'recorded_cash_flow_surplus',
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

// 7. Stale Async Response Protection in Controller
assert.strictEqual(
  isAsyncResponseCurrent(1, 1, 'insight-1', 'insight-1'),
  true,
  'matching generation and insightId -> CURRENT'
);
assert.strictEqual(
  isAsyncResponseCurrent(2, 1, 'insight-1', 'insight-1'),
  false,
  'stale generation -> STALE'
);
assert.strictEqual(
  isAsyncResponseCurrent(1, 1, 'insight-2', 'insight-1'),
  false,
  'stale insightId -> STALE'
);
assert.strictEqual(
  isAsyncResponseCurrent(3, 1, 'insight-2', 'insight-1'),
  false,
  'stale generation + stale insightId -> STALE'
);

// 8. ZERO GEMINI or gemini across src/ directory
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

// 9. ZERO active 60/20/20 execution in src/views/screens/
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

// 10. Home Screen Decommission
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

console.log('All P4 Finora Assistant self-checks passed successfully.');
