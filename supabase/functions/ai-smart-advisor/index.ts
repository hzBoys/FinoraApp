// Supabase Edge Function: ai-smart-advisor
// Finora Assistant P4 grounded narrative + legacy 60/20/20 fallback
// Runtime: Deno (Supabase Edge Functions)
// Secrets required on Supabase Dashboard: GEMINI_API_KEYS, GEMINI_MODEL

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_API_REVISION = '2026-05-20';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

let advisorRoundRobinCursor = 0;

const LEGACY_ADVISOR_SCHEMA = {
  type: 'object',
  properties: {
    isi_saran: { type: 'string' },
  },
  required: ['isi_saran'],
};

const P4_ADVISOR_SCHEMA = {
  type: 'object',
  properties: {
    echoed_insight_id: { type: 'string' },
    natural_explanation: { type: 'string' },
    echoed_evidence_ids: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['echoed_insight_id', 'natural_explanation', 'echoed_evidence_ids'],
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();

    const keys = (Deno.env.get('GEMINI_API_KEYS') || '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    if (keys.length === 0) {
      return new Response(JSON.stringify({ error: 'GEMINI_API_KEYS secret is not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
    const startIdx = advisorRoundRobinCursor % keys.length;
    advisorRoundRobinCursor = (startIdx + 1) % keys.length;
    const startedAt = Date.now();

    const isP4 = body?.version === 'p4';

    let systemInstruction = '';
    let prompt = '';
    let schema: Record<string, unknown> = LEGACY_ADVISOR_SCHEMA;
    let allowedEvidenceIds: string[] = [];

    if (isP4) {
      const context = body.context || {};
      const insightId = String(body.insight_id || context.insightId || context.insight_id || '').trim();
      allowedEvidenceIds = Array.isArray(context.allowedEvidence)
        ? context.allowedEvidence.map((e: any) => String(e?.id || '')).filter(Boolean)
        : [];

      systemInstruction = [
        'Kamu Finora Assistant: teman yang paham keuangan, bukan robot laporan. Bicara santai, hangat, dan natural seperti ngobrol sama teman sendiri.',
        'ATURAN MUTLAK (tidak boleh dilanggar):',
        '1. HANYA gunakan angka dan fakta yang diberikan dalam prompt. JANGAN mengarang angka, periode, atau fakta baru.',
        '2. JANGAN memberikan rekomendasi investasi, saham, kripto, atau produk keuangan pihak ketiga.',
        '3. JANGAN memberikan instruksi tombol CTA (CTA ditangani sistem).',
        '4. Cantumkan ID bukti yang Anda gunakan dalam field echoed_evidence_ids (hanya dari allowedEvidence yang diberikan).',
        '5. Salin nilai insight_id yang diberikan secara persis ke dalam field echoed_insight_id. JANGAN mengubah atau mengosongkan nilai ini.',
        '6. Kembalikan respons dalam format JSON valid sesuai schema.',
        'ATURAN GAYA:',
        '7. Bahasa Indonesia sehari-hari yang santai dan hangat. Boleh pakai "nih", "yuk", "yaa", "udah", "kayaknya" secukupnya. Jangan kaku, jangan monoton, jangan berlebihan slang.',
        '8. JANGAN memakai pola template. Maksimal sebagian kecil insight boleh DIBUKA dengan ajakan ("Yuk/Coba"); sisanya buka dengan pengamatan personal atas kondisi pengguna, bukan perintah.',
        '9. Variasikan bentuk penutup. Boleh pertanyaan retoris, catatan singkat, atau arahan spesifik. JANGAN semua kalimat terakhir diawali "Coba" atau "Yuk".',
        '10. Sisipkan satu detail spesifik dari data di prompt (persen, jumlah transaksi, sisa rupiah, atau kategori). Hindari kalimat generik yang bisa dipakai untuk siapa saja.',
        '11. Panjang 2-4 kalimat, dan variasikan: sebagian 2 kalimat, sebagian 3, sebagian 4. Jangan seragam.',
        '12. JANGAN menyapa dan JANGAN menyebut nama pengguna. Sapaan sudah ditambahkan sistem di depan. Langsung mulai dari inti kalimat.',
        '13. DILARANG memakai kata "Anda", "kami", atau frasa "sangat penting" dan "kondisi ini". Pakai "kamu" kalau perlu menyebut pengguna.',
        '14. Sebut angka apa adanya seperti di prompt, jangan dibulatkan atau ditambah.',
      ].join('\n');

      const evidenceSummary = Array.isArray(context.allowedEvidence)
        ? context.allowedEvidence
            .map((e: any) => `- [${e.id}] ${e.label}: ${e.formattedValue}`)
            .join('\n')
        : '';

      prompt = [
        `ID Insight (wajib disalin persis ke echoed_insight_id): ${insightId}`,
        `Judul Fakta: ${context.headline || ''}`,
        `Tipe: ${context.insightType || ''} (${context.insightGroup || ''})`,
        `Periode: ${context.periodKey || ''}`,
        `Metrik Utama: ${context.keyMetric?.label || ''} = ${context.keyMetric?.formattedValue || context.keyMetric?.rawValue || context.keyMetric?.count || '-'}`,
        context.supportingFacts?.safeToSpendShortfall != null
          ? `Defisit Safe-to-Spend: Rp${Number(context.supportingFacts.safeToSpendShortfall).toLocaleString('id-ID')}`
          : '',
        context.supportingFacts?.netCashFlow != null
          ? `Arus Kas Bersih: Rp${Number(context.supportingFacts.netCashFlow).toLocaleString('id-ID')} (${context.supportingFacts.cashFlowStatus || ''})`
          : '',
        context.supportingFacts?.unclassifiedCount != null
          ? `Transaksi Belum Terklasifikasi: ${context.supportingFacts.unclassifiedCount}`
          : '',
        context.supportingFacts?.goalInfo
          ? `Target Info: ${context.supportingFacts.goalInfo.categoryGeneric || ''}, Status: ${context.supportingFacts.goalInfo.deadlineStatus || ''}`
          : '',
        'Daftar Bukti yang Diizinkan (allowedEvidence):',
        evidenceSummary,
        `Susun natural_explanation 2-4 kalimat casual dan hangat dalam Bahasa Indonesia sehari-hari yang menjelaskan kondisi ini dan kenapa penting, tutup dengan arahan konkret yang relevan. Jangan menyapa dan jangan menyebut nama pengguna. Gunakan hanya angka dari prompt di atas, sebutkan id bukti di echoed_evidence_ids, dan sertakan echoed_insight_id persis "${insightId}".`,
      ]
        .filter(Boolean)
        .join('\n');

      schema = P4_ADVISOR_SCHEMA;
    } else {
      const {
        periode = '',
        total_income = 0,
        total_expense = 0,
        pct_kebutuhan = 0,
        pct_gaya_hidup = 0,
        pct_tabungan = 0,
        lifestyle_reduction_needed = 0,
        top_categories = '',
      } = body || {};

      systemInstruction =
        'Anda adalah Finora Smart Advisor berbasis rasio 60/20/20. Susun saran keuangan personal 2-3 kalimat dalam Bahasa Indonesia menggunakan angka deterministik yang diberikan.';

      prompt = [
        `Periode: ${periode}`,
        `Pemasukan: Rp${Number(total_income).toLocaleString('id-ID')}, Pengeluaran: Rp${Number(total_expense).toLocaleString('id-ID')}`,
        `Rasio 60/20/20 -> Kebutuhan: ${pct_kebutuhan}%, Gaya Hidup: ${pct_gaya_hidup}%, Tabungan: ${pct_tabungan}%`,
        `Pengurangan Gaya Hidup Diperlukan: Rp${Number(lifestyle_reduction_needed).toLocaleString('id-ID')}`,
        `Kategori Terbesar: ${top_categories}`,
        'Berikan isi_saran keuangan personal 2-3 kalimat ringkas dalam Bahasa Indonesia tanpa mengubah angka Rupiah di atas.',
      ].join('\n');

      schema = LEGACY_ADVISOR_SCHEMA;
    }

    let lastStatus = 500;
    let lastErr = 'All Gemini keys failed';

    for (let offset = 0; offset < keys.length; offset++) {
      const idx = (startIdx + offset) % keys.length;
      const res = await fetch(GEMINI_INTERACTIONS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Api-Revision': GEMINI_API_REVISION,
          'x-goog-api-key': keys[idx],
        },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: systemInstruction,
          input: [{ type: 'text', text: prompt }],
          generation_config: {
            thinking_level: 'minimal',
            temperature: 0.25,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
        }),
      });

      if (!res.ok) {
        lastStatus = res.status;
        lastErr = await res.text().catch(() => 'Upstream error');
        if (res.status === 429 || res.status === 503 || res.status === 500) {
          continue;
        }
        break;
      }

      const data = await res.json();
      const modelStep = Array.isArray(data?.steps)
        ? [...data.steps].reverse().find((s: any) => s?.type === 'model_output')
        : null;
      const text =
        modelStep?.content
          ?.filter((c: any) => c?.type === 'text')
          .map((c: any) => c.text)
          .join('') || '';

      const parsed = JSON.parse(text);

      let sanitizedResult: any = parsed;
      if (isP4) {
        const echoedIds: string[] = Array.isArray(parsed?.echoed_evidence_ids)
          ? parsed.echoed_evidence_ids.filter((id: string) => allowedEvidenceIds.includes(id))
          : [];

        sanitizedResult = {
          echoed_insight_id: String(parsed?.echoed_insight_id || '').trim(),
          natural_explanation: String(parsed?.natural_explanation || '').trim(),
          echoed_evidence_ids: echoedIds,
        };
      }

      return new Response(
        JSON.stringify({
          result: sanitizedResult,
          processing_time_ms: Date.now() - startedAt,
          key_index_used: idx + 1,
          model,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(JSON.stringify({ error: lastErr }), {
      status: lastStatus,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
