/**
 * Shared invoke wrapper for every Supabase edge function (OCR struk, OCR saldo,
 * smart advisor). One place owns the timeout, the single retry, and the
 * human-readable error — callers only pass the invoke closure.
 */

const RETRY_DELAY_MS = 800;

export type EdgeInvoke = () => Promise<{ data: any; error: any }>;

export type EdgeFunctionError = Error & { status: number; raw: string };

export type InvokeOptions = {
  /** Hard ceiling per attempt. */
  timeoutMs: number;
  /** Extra attempts after the first (default 1). */
  retries?: number;
  /** Retry when an attempt times out (default true). A timeout retry doubles the wait. */
  retryOnTimeout?: boolean;
};

export type FunctionErrorInfo = { status: number; raw: string };

/** Pull the real status + upstream message out of a supabase-js functions error. */
export async function describeFunctionError(error: any): Promise<FunctionErrorInfo> {
  const status = typeof error?.context?.status === 'number' ? error.context.status : 0;
  const raw = typeof error?.message === 'string' ? error.message : '';

  if (error?.context && typeof error.context.json === 'function') {
    try {
      const body = await error.context.json();
      const bodyError =
        typeof body?.error === 'string'
          ? body.error
          : typeof body?.message === 'string'
          ? body.message
          : '';
      if (bodyError) return { status, raw: bodyError };
    } catch {
      // Body already consumed or not JSON — fall through to the message.
    }
  }

  return { status, raw };
}

export function humanizeFunctionFailure(status: number, raw: string): string {
  if (status === 408) {
    return 'Layanan AI tidak merespons tepat waktu. Coba lagi.';
  }
  if (status === 503 || /high demand|unavailable|overloaded/i.test(raw)) {
    return 'Layanan AI sedang sibuk. Coba lagi beberapa saat lagi.';
  }
  if (status === 429 || /quota|rate limit/i.test(raw)) {
    return 'Kuota pemanggilan AI sedang penuh. Coba lagi nanti.';
  }
  if (status === 401 || status === 403) {
    return 'Sesi login tidak valid untuk memanggil AI. Keluar lalu masuk kembali.';
  }
  if (!status) {
    return 'Koneksi ke layanan AI terputus. Periksa internet lalu coba lagi.';
  }
  return `Layanan AI menolak permintaan (kode ${status}). Coba lagi beberapa saat lagi.`;
}

function toEdgeError(status: number, raw: string): EdgeFunctionError {
  const err = new Error(humanizeFunctionFailure(status, raw)) as EdgeFunctionError;
  err.status = status;
  err.raw = raw;
  return err;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(toEdgeError(408, 'timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        // Late rejection from an abandoned attempt — already surfaced as a timeout.
        reject(err);
      }
    );
  });
}

/**
 * Invoke one edge function with an explicit timeout, one retry for transient
 * failures (network / 503 / 429 / timeout), and a readable Indonesian error.
 * Throws `EdgeFunctionError` when every attempt fails.
 */
export async function invokeEdgeFunction(
  invoke: EdgeInvoke,
  opts: InvokeOptions
): Promise<any> {
  const retries = opts.retries ?? 1;
  const retryOnTimeout = opts.retryOnTimeout ?? true;
  let status = 0;
  let raw = '';

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    }

    let response: { data: any; error: any };
    try {
      response = await withTimeout(invoke(), opts.timeoutMs);
    } catch (err: any) {
      // withTimeout rejects with status 408 on its own timer; anything else is a
      // transport failure from invoke() itself (offline, DNS, aborted).
      const timedOut = err?.status === 408;
      status = timedOut ? 408 : 0;
      raw = timedOut ? 'timeout' : err?.message || '';
      const retriable = timedOut ? retryOnTimeout : true;
      if (attempt < retries && retriable) continue;
      throw toEdgeError(status, raw);
    }

    if (!response?.error && response?.data) {
      return response.data;
    }

    const described = await describeFunctionError(response?.error);
    status = described.status;
    raw = described.raw;

    const transient = status === 0 || status === 429 || status === 503;
    if (attempt < retries && transient) continue;
    throw toEdgeError(status, raw);
  }

  throw toEdgeError(status, raw);
}
