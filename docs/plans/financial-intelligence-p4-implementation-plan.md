# Finora Financial Intelligence P4 — Finora Assistant Implementation Plan

**Target Branch:** `feature/financial-intelligence-p1`  
**Scope:** Grounded Proactive Finora Assistant (P3 highest-priority insight explanation, deterministic presentation, zero-client Gemini secrets, graceful fallback, deterministic app CTA, legacy 60/20/20 advisor decommission on Home).  
**Pre-requisites:** Human Gate `P4_ASSISTANT_ARCHITECTURE_AND_SAFETY` APPROVED WITH AMENDMENTS. Zero new database tables/schema in P4. Zero Gemini secrets in mobile runtime.

---

## 1. Resolved Invariants & Architecture Decisions

| # | Topic | Resolution / Invariant |
|---|---|---|
| 1 | **P4 V1 Scope** | Proactive natural explanation of highest-priority P3 insight, natural why-it-matters explanation, deterministic evidence, deterministic app CTA routing, and graceful fallback. No chatbot, no conversational free-text prompt input, no financial product or investment advice. |
| 2 | **Proactive UX** | Upgrades active `AdvisorCard` slot on `HomeScreen` with contextual `FinoraAssistantCard`. No new tab, no dedicated chat screen. Keeps one-handed thumb ergonomics and standard 16px card radius. |
| 3 | **Decoupled Presentation Contract** | 100% deterministic presentation truth: headline, metric values, Rupiah formatting, status badge, allowed evidence chips, caveats, and CTA action are derived directly from P0–P3 facts. AI responsibility is strictly natural narrative explanation (2–3 sentences) + echoing allowed evidence IDs. AI NEVER sets numbers, CTA, or financial status. |
| 4 | **Data Minimization Context Contract** | Server-side payload contains only curated facts for the single selected P3 insight. Zero PII (no name, email, user_id), zero raw transactions, zero merchant names, zero raw Supabase rows. Generic entity references for goals (generic category, no user notes). |
| 5 | **Server-Side AI Boundary** | Mobile client interacts with Gemini solely via Supabase Edge Function `ai-smart-advisor` through `supabase.functions.invoke('ai-smart-advisor', ...)`. Mobile bundle has ZERO dependency on `EXPO_PUBLIC_GEMINI_*` or `process.env.GEMINI_*`. Edge Function validates JSON schema and ensures echoed evidence IDs are a subset of allowed evidence IDs. |
| 6 | **Next Action Boundary (Deterministic CTA)** | CTA routing is 100% deterministic from app routing mapping: `NAVIGATE_PROFILE`, `NAVIGATE_CLASSIFY`, `NAVIGATE_GOALS`, `VIEW_STS_BREAKDOWN`, `VIEW_TRANSACTIONS`. Gemini does not generate or modify CTA targets or labels. |
| 7 | **Graceful Deterministic Fallback Engine** | Pure template engine based on P3 insight type + canonical P0–P2 facts. Triggered on network failure, timeout (8s), 503, invalid JSON, or missing backend AI setup. Special rule: if `financial_profile_incomplete` or `transaction_classification_required`, bypass AI call completely and render deterministic fallback immediately. |
| 8 | **Decommission Legacy 60/20/20 Advisor** | Retire legacy 60/20/20 `smartAdvisorService` from the active Home screen path. Replace Home slot completely with P0–P3 grounded Finora Assistant. |

---

## 2. Exact TypeScript Contracts

Create `src/models/financialAssistant.ts`:

```ts
import { FinoraInsight, InsightGroup, InsightPriorityFamily, InsightType } from './financialInsights';

export type AssistantCtaAction =
  | 'NAVIGATE_PROFILE'
  | 'NAVIGATE_CLASSIFY'
  | 'NAVIGATE_GOALS'
  | 'VIEW_STS_BREAKDOWN'
  | 'VIEW_TRANSACTIONS';

export type AssistantCta = {
  action: AssistantCtaAction;
  label: string;
};

export type AssistantEvidenceItem = {
  id: string;
  label: string;
  formattedValue: string;
};

export type AssistantPresentation = {
  headline: string;
  group: InsightGroup;
  priorityFamily: InsightPriorityFamily;
  metricLabel: string;
  metricValue?: string;
  statusBadge: string;
  cta: AssistantCta;
  caveats: string[];
  allowedEvidence: AssistantEvidenceItem[];
};

export type AssistantDataMinContext = {
  version: 'p4';
  insightType: InsightType;
  insightGroup: InsightGroup;
  headline: string;
  periodKey: string;
  keyMetric: {
    label: string;
    formattedValue?: string;
    rawValue?: number;
    count?: number;
  };
  supportingFacts: {
    safeToSpendShortfall?: number;
    netCashFlow?: number;
    cashFlowStatus?: string;
    unclassifiedCount?: number;
    goalInfo?: {
      categoryGeneric: string;
      isTargetMet: boolean;
      deadlineStatus?: string;
      projectedMonths?: number | null;
    };
  };
  allowedEvidence: AssistantEvidenceItem[];
};

export type AssistantAiRequest = {
  version: 'p4';
  context: AssistantDataMinContext;
};

export type AssistantAiResponse = {
  natural_explanation: string;
  echoed_evidence_ids: string[];
};

export type FinoraAssistantState = {
  insight: FinoraInsight | null;
  presentation: AssistantPresentation | null;
  explanation: string;
  echoedEvidenceIds: string[];
  isLoading: boolean;
  isFallback: boolean;
  error: string | null;
  refresh: () => void;
};
```

---

## 3. Data Minimization & Presentation Builder Specification

Create `src/services/financialAssistantContext.ts`:

### 3.1 Deterministic Presentation Mapping

For each `InsightType`, define exact deterministic presentation fields:

| InsightType | Headline | StatusBadge | CTA Action & Label | Primary Evidence Item | Caveat |
|---|---|---|---|---|---|
| `financial_profile_incomplete` | Lengkapi Profil Keuangan | Perlu Tindakan | `NAVIGATE_PROFILE` ("Lengkapi Profil") | `id: 'profile_status'`, "Belum Lengkap" | Batas aman belanja belum dapat dihitung tanpa data profil lengkap. |
| `transaction_classification_required` | Klasifikasikan Transaksi | Perlu Tindakan | `NAVIGATE_CLASSIFY` ("Klasifikasikan") | `id: 'unclassified_count'`, `${count} transaksi` | Perhitungan arus kas bersifat parsial hingga seluruh transaksi diklasifikasikan. |
| `safe_to_spend_shortfall` | Komitmen Melebihi Kapasitas | Peringatan | `VIEW_STS_BREAKDOWN` ("Lihat Rincian") | `id: 'shortfall_amount'`, `RpX` | Pengeluaran tetap dan komitmen melebihi pemasukan yang dialokasikan. |
| `recorded_cash_flow_deficit` | Defisit Arus Kas Tercatat | Peringatan | `VIEW_TRANSACTIONS` ("Lihat Transaksi") | `id: 'deficit_amount'`, `RpX` | Berdasarkan mutasi pengeluaran dan pemasukan aktual yang tercatat bulan ini. |
| `goal_delayed` | Target Berpotensi Terlambat | Perhatian | `NAVIGATE_GOALS` ("Atur Target") | `id: 'target_date'`, target date | Proyeksi dihitung berdasarkan alokasi tabungan bulanan saat ini. |
| `goal_unprojectable` | Target Belum Dapat Diproyeksikan | Perhatian | `NAVIGATE_GOALS` ("Kelola Target") | `id: 'monthly_allocation'`, "Rp0 / belum cukup" | Tentukan alokasi bulanan agar estimasi waktu penyelesaian dapat dihitung. |
| `goal_target_reached` | Target Keuangan Tercapai | Sukses | `NAVIGATE_GOALS` ("Lihat Target") | `id: 'target_amount'`, `RpX` | Target keuangan telah terpenuhi 100%. |
| `recorded_cash_flow_surplus` | Surplus Arus Kas Tercatat | Peluang | `VIEW_TRANSACTIONS` ("Lihat Transaksi") | `id: 'surplus_amount'`, `RpX` | Berdasarkan mutasi pemasukan melebihi pengeluaran yang tercatat bulan ini. |

### 3.2 Context Sanitization (Data Minimization)

- Function: `buildAssistantDataMinContext(insight: FinoraInsight, facts: FinancialInsightFacts, presentation: AssistantPresentation): AssistantDataMinContext`
- Strict exclusion:
  - DO NOT pass `user_id`, `name`, `email`.
  - DO NOT pass transaction lists, dates, descriptions, or merchant names.
  - DO NOT pass raw account balances or banking institution names.
  - For goals: pass generic category name (e.g. `Dana Darurat`, `Investasi`, `Tabungan Umum`) or anonymized label, never user-written private notes.
- Allowed evidence IDs must be strictly registered (e.g., `['shortfall_amount', 'period_key']`).

---

## 4. Deterministic Fallback Engine Specification

Create `src/services/financialAssistantFallback.ts`:

### 4.1 AI Bypass Logic

```ts
export function shouldBypassAi(insightType: InsightType): boolean {
  // Invariant 7: Data readiness blockers do not require generative synthesis.
  return (
    insightType === 'financial_profile_incomplete' ||
    insightType === 'transaction_classification_required'
  );
}
```

### 4.2 Fallback Narrative Templates

Every template is in Bahasa Indonesia, 2–3 sentences, completely deterministic, grammatically natural, explains *why it matters*, and cites allowed evidence items:

1. `financial_profile_incomplete`:
   "Profil keuangan Anda belum lengkap sehingga batas aman belanja (Safe-to-Spend) belum dapat dihitung secara akurat. Lengkapi profil keuangan seperti penghasilan bulanan dan alokasi komitmen agar Finora dapat memberikan batas belanja harian yang aman."
2. `transaction_classification_required`:
   `Terdapat ${count} transaksi yang belum diklasifikasikan ke dalam peran finansial. Mengklasifikasikan transaksi ini penting agar analisis arus kas dan Safe-to-Spend Anda mencerminkan kondisi keuangan sebenarnya.`
3. `safe_to_spend_shortfall`:
   `Komitmen dan rencana pengeluaran bulan ini melebihi kapasitas aman Anda sebesar ${amount}. Menyesuaikan pengeluaran diskresioner akan membantu mencegah saldo kas defisit sebelum akhir periode.`
4. `recorded_cash_flow_deficit`:
   `Bulan ini pengeluaran yang tercatat lebih besar dari pemasukan dengan selisih defisit ${amount}. Meninjau kembali mutasi pengeluaran dapat membantu menyeimbangkan kembali arus kas Anda.`
5. `goal_delayed`:
   `Dengan alokasi bulanan saat ini, pencapaian target ini diproyeksikan melewati batas waktu yang ditentukan. Anda dapat menyesuaikan alokasi bulanan atau memperpanjang tenggat waktu agar target tetap realistis.`
6. `goal_unprojectable`:
   `Target ini belum memiliki alokasi bulanan yang cukup untuk menghitung perkiraan tanggal tercapainya target. Tentukan alokasi tabungan rutin agar progres dapat diproyeksikan secara otomatis.`
7. `goal_target_reached`:
   `Selamat! Progres target keuangan Anda telah mencapai 100% dari target ${amount}. Anda dapat menandai target ini selesai atau mengalokasikan kapasitas tabungan ke target berikutnya.`
8. `recorded_cash_flow_surplus`:
   `Pemasukan tercatat bulan ini melampaui pengeluaran dengan surplus ${amount}. Saldo positif ini memperkuat ketahanan kas Anda untuk periode berjalan.`

---

## 5. Server-Side AI Edge Function Adaptation

Adapt `supabase/functions/ai-smart-advisor/index.ts`:

1. **Protocol Detection:**
   - Check if `body.version === 'p4'`.
   - If not `p4`, retain backward compatibility for legacy callers.
2. **System Instruction for P4:**
   ```
   Anda adalah Finora Assistant, asisten kecerdasan finansial personal dalam aplikasi Finora.
   Tugas Anda memberikan penjelasan ringkas 2-3 kalimat dalam Bahasa Indonesia yang ramah, profesional, dan empatik mengapa fakta finansial pengguna ini penting.
   ATURAN MUTLAK:
   1. HANYA gunakan angka dan fakta yang diberikan dalam prompt. JANGAN mengarang angka baru.
   2. JANGAN memberikan rekomendasi investasi, saham, kripto, atau produk keuangan pihak ketiga.
   3. JANGAN memberikan instruksi tombol CTA (CTA ditangani sistem).
   4. Cantumkan ID bukti yang Anda gunakan dalam field echoed_evidence_ids (hanya dari allowedEvidence yang diberikan).
   5. Kembalikan respons dalam format JSON valid sesuai schema.
   ```
3. **Structured Schema:**
   ```json
   {
     "type": "object",
     "properties": {
       "natural_explanation": { "type": "string" },
       "echoed_evidence_ids": {
         "type": "array",
         "items": { "type": "string" }
       }
     },
     "required": ["natural_explanation", "echoed_evidence_ids"]
   }
   ```
4. **Validation Filter:**
   - Filter `data.echoed_evidence_ids` against `context.allowedEvidence.map(e => e.id)`. Any hallucinatory ID is discarded.
   - Return `{ result: { natural_explanation, echoed_evidence_ids }, processing_time_ms, model }`.

---

## 6. Client Assistant Service Specification

Create `src/services/financialAssistantService.ts`:

- Signature:
  ```ts
  export async function fetchAssistantExplanation(
    context: AssistantDataMinContext,
    presentation: AssistantPresentation
  ): Promise<{
    explanation: string;
    echoedEvidenceIds: string[];
    isFallback: boolean;
  }>
  ```
- Steps:
  1. If `shouldBypassAi(context.insightType)` is true: return `{ explanation: fallbackText, echoedEvidenceIds: allAllowedIds, isFallback: true }` immediately (0ms network).
  2. If `!isSupabaseConfigured()`: return fallback immediately.
  3. Prepare `AbortController` with 8000ms timeout.
  4. Call `supabase.functions.invoke('ai-smart-advisor', { body: { version: 'p4', context } })`.
  5. Validate returned `natural_explanation` (length $\ge 20$). If invalid or thrown, return fallback.
  6. Return generative explanation with `isFallback: false`.
  7. Client code contains ZERO references to `EXPO_PUBLIC_GEMINI_*` or `process.env.GEMINI_*`.

---

## 7. Controller Hook Specification

Create `src/controllers/useFinancialAssistant.ts`:

```ts
export type UseFinancialAssistantParams = {
  insights: readonly FinoraInsight[];
  facts: FinancialInsightFacts | null;
};

export function useFinancialAssistant(
  params: UseFinancialAssistantParams
): FinoraAssistantState;
```

- Selects highest-priority insight `topInsight = params.insights[0] ?? null`.
- If `!topInsight || !params.facts`: returns idle empty state.
- Derives `presentation = useMemo(() => buildAssistantPresentation(topInsight, facts), [topInsight, facts])`.
- Effect triggers `fetchAssistantExplanation` with stateful caching keyed on `${topInsight.id}:${topInsight.metric.amount ?? topInsight.metric.count ?? ''}`.
- Exposes `refresh()` to re-fetch without changing insight.

---

## 8. UI Component Specification

Create `src/views/components/cards/FinoraAssistantCard.tsx`:

- Follows `design-tokens.md` and `component-standards.md`.
- Layout:
  1. **Card Container:** Background `colors.card`, border `1px solid colors.border`, radius `16px`, padding `16px`.
  2. **Top Header Row:**
     - Left: Category icon badge with sparkle icon + Title "Finora Assistant" (`PlusJakartaSans_700Bold`, 14px, `colors.primary`).
     - Right: Status badge (pill, `radius-pill`, text 11px semi-bold) + Refresh icon touchable (44x44px minimum hit area).
  3. **Content Body:**
     - Headline: `presentation.headline` (`PlusJakartaSans_600SemiBold`, 15px, `colors.textPrimary`).
     - Narrative: `explanation` (`PlusJakartaSans_400Regular`, 13px, line height 19px, `colors.textSecondary`). If loading, show shimmer / `ActivityIndicator`.
     - Key Metric Row: If `presentation.metricValue`, highlight in a crisp rounded box (`#F4F6F4` / dark `#1C4032`).
     - Evidence Chips Row: Horizontal flex wrap of active evidence pills.
     - Caveat Text: `presentation.caveats[0]` (`PlusJakartaSans_400Regular`, 11px, `colors.textMuted`, italicized).
  4. **Action Footer (CTA):**
     - Button: `btnPrimary` (height 46px, radius 14px, background `colors.primary`, active opacity 0.85).
     - Text: `presentation.cta.label` (`PlusJakartaSans_700Bold`, 14px, `#FFFFFF`).
     - `onPress={() => onPressCta(presentation.cta.action)}`.

---

## 9. Screen & App Wiring (Legacy Decommissioning)

### 9.1 `src/views/screens/HomeScreen.tsx`
- Replace `AdvisorCard` slot with `FinoraAssistantCard`.
- Props additions: `assistantState: FinoraAssistantState`, `onPressAssistantCta: (action: AssistantCtaAction) => void`.
- Remove legacy 60/20/20 fallback rendering from `HomeScreen`.

### 9.2 `App.tsx`
- Call `useFinancialAssistant({ insights: financialInsights.homeInsights, facts: financialInsightFacts })`.
- Wire `handleAssistantCta(action: AssistantCtaAction)`:
  - `NAVIGATE_PROFILE` $\rightarrow$ `setIsFinancialProfileOpen(true)`
  - `NAVIGATE_CLASSIFY` $\rightarrow$ `setActiveCat('Perlu Klasifikasi'); handleSelectTab('transactions')`
  - `VIEW_STS_BREAKDOWN` $\rightarrow$ `setIsOverviewModalOpen(true)`
  - `VIEW_TRANSACTIONS` $\rightarrow$ `handleSelectTab('transactions')`
  - `NAVIGATE_GOALS` $\rightarrow$ `setIsGoalsModalOpen(true)`
- Pass `assistantState` and `handleAssistantCta` to `HomeScreen`.
- Disconnect legacy `advisorRecommendationText` and `refreshAiAdvisor` from `HomeScreen` (leave BudgetScreen intact if needed).

---

## 10. Builder Implementation Steps (DAG)

```
[Phase 1: Types & Models]
  └── src/models/financialAssistant.ts

[Phase 2: Context Builder & Presentation Adapter]
  └── src/services/financialAssistantContext.ts

[Phase 3: Fallback Engine]
  └── src/services/financialAssistantFallback.ts

[Phase 4: Server-Side Edge Function Adaptation]
  └── supabase/functions/ai-smart-advisor/index.ts

[Phase 5: Client Assistant Service]
  └── src/services/financialAssistantService.ts

[Phase 6: Controller Hook]
  └── src/controllers/useFinancialAssistant.ts

[Phase 7: UI Component]
  └── src/views/components/cards/FinoraAssistantCard.tsx

[Phase 8: Screen & App Wiring + Legacy Decommission]
  ├── src/views/screens/HomeScreen.tsx
  └── App.tsx

[Phase 9: QA Regression Suite & Verification]
  └── scripts/test-financial-assistant-p4.ts
```

### Detailed Task Specifications for Builder

#### Task 1: Models & Contracts
- File: `src/models/financialAssistant.ts`
- Implement all types specified in Section 2.
- Verify with `npx tsc --noEmit`.

#### Task 2: Context Builder
- File: `src/services/financialAssistantContext.ts`
- Functions: `buildAssistantPresentation`, `buildAssistantDataMinContext`.
- Ensure zero PII, zero merchant names, zero transaction arrays.

#### Task 3: Deterministic Fallback Engine
- File: `src/services/financialAssistantFallback.ts`
- Functions: `shouldBypassAi`, `getDeterministicFallbackExplanation`.
- Implement all 8 templates in natural Indonesian.

#### Task 4: Supabase Edge Function Source Adaptation
- File: `supabase/functions/ai-smart-advisor/index.ts`
- Add support for `version: 'p4'` payload, structured Gemini schema, and evidence ID filtering.
- Ensure CORS headers and error handling remain solid.

#### Task 5: Client Assistant Service
- File: `src/services/financialAssistantService.ts`
- Implement `fetchAssistantExplanation` with 8s timeout, fallback triggering, and zero `EXPO_PUBLIC_GEMINI_*` keys.

#### Task 6: Composition Hook
- File: `src/controllers/useFinancialAssistant.ts`
- Implement `useFinancialAssistant` with caching, memoization, and refresh capability.

#### Task 7: Finora Assistant Card UI
- File: `src/views/components/cards/FinoraAssistantCard.tsx`
- Follow Finora design tokens, 44px+ touch targets, dark mode compatibility.

#### Task 8: Screen Integration & Legacy Decommission
- Files: `src/views/screens/HomeScreen.tsx`, `App.tsx`
- Wire `FinoraAssistantCard` on `HomeScreen`.
- Implement CTA dispatcher in `App.tsx`.
- Remove legacy 60/20/20 advisor from Home path.

#### Task 9: QA Test Suite
- File: `scripts/test-financial-assistant-p4.ts`
- Implement assert-based tests verifying all 8 invariants.

---

## 11. QA Regression Test Suite Specification

Create `scripts/test-financial-assistant-p4.ts` with assertions verifying:

1. **Presentation Decoupling:** Presentation values (headline, status badge, metric, CTA, caveats, allowed evidence) are 100% deterministic and unaffected by AI response.
2. **Data Minimization:** Sanitized context contains no PII (`user_id`, `name`, `email`), no raw transactions, no merchant names.
3. **CTA Mapping Completeness:** All 8 insight types map to valid `AssistantCtaAction` and non-empty Indonesian CTA label.
4. **AI Bypass Invariant:** `financial_profile_incomplete` and `transaction_classification_required` return `shouldBypassAi === true`.
5. **Fallback Integrity:** All 8 insight types produce valid, non-empty Indonesian fallback explanations with echoed evidence IDs.
6. **Allowed Evidence Filtering:** Simulated edge function rejects or strips any unapproved evidence ID.
7. **Zero Client Secrets:** Client service does not reference `EXPO_PUBLIC_GEMINI_API_KEYS` or `process.env.GEMINI_API_KEYS`.
8. **Home Screen Decommission:** `HomeScreen` renders `FinoraAssistantCard` and no longer invokes legacy `smartAdvisorService` on Home.

Run command:
```sh
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-assistant-p4.ts
```

---

## 12. Verification Commands

```sh
npx tsc --noEmit
npx expo lint
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-assistant-p4.ts
```
