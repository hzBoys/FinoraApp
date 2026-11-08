export const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
export const SHORT_DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'] as const;

export const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;

export const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
] as const;

export type SelectedDateResult = {
  day: number;
  monthIndex: number; // 0 - 11
  year: number;
  dayName: string;
  monthName: string;
  shortMonth: string;
  displayDate: string; // "27 Okt 2026"
  fullDisplay: string; // "Selasa, 27 Okt 2026"
  isoDate: string; // "2026-10-27"
  isToday: boolean;
};

export function getDeviceNow(): SelectedDateResult {
  const now = new Date();
  const day = now.getDate();
  const monthIndex = now.getMonth();
  const year = now.getFullYear();
  const dayOfWeek = now.getDay();

  const dayName = DAY_NAMES[dayOfWeek];
  const shortMonth = SHORT_MONTHS[monthIndex];
  const monthName = MONTH_NAMES[monthIndex];
  const displayDate = `${day} ${shortMonth} ${year}`;
  const fullDisplay = `${dayName}, ${day} ${shortMonth} ${year}`;
  const isoDate = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    day,
    monthIndex,
    year,
    dayName,
    monthName,
    shortMonth,
    displayDate,
    fullDisplay,
    isoDate,
    isToday: true,
  };
}

export function buildDateResult(year: number, monthIndex: number, day: number): SelectedDateResult {
  const dateObj = new Date(year, monthIndex, day);
  const safeDay = dateObj.getDate();
  const safeMonthIndex = dateObj.getMonth();
  const safeYear = dateObj.getFullYear();
  const dayOfWeek = dateObj.getDay();

  const now = new Date();
  const isToday =
    safeDay === now.getDate() &&
    safeMonthIndex === now.getMonth() &&
    safeYear === now.getFullYear();

  const dayName = DAY_NAMES[dayOfWeek];
  const shortMonth = SHORT_MONTHS[safeMonthIndex];
  const monthName = MONTH_NAMES[safeMonthIndex];
  const displayDate = `${safeDay} ${shortMonth} ${safeYear}`;
  const fullDisplay = `${dayName}, ${safeDay} ${shortMonth} ${safeYear}`;
  const isoDate = `${safeYear}-${String(safeMonthIndex + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;

  return {
    day,
    monthIndex,
    year,
    dayName,
    monthName,
    shortMonth,
    displayDate,
    fullDisplay,
    isoDate,
    isToday,
  };
}

export function getCurrentPeriodKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getCurrentPeriodLabel(): string {
  const now = new Date();
  return `${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;
}

export function formatPeriodKeyToLabel(periodKeyOrLabel?: string): string {
  if (!periodKeyOrLabel) return getCurrentPeriodLabel();
  const match = periodKeyOrLabel.trim().match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const year = parseInt(match[1], 10);
    const monthIdx = parseInt(match[2], 10) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${MONTH_NAMES[monthIdx]} ${year}`;
    }
  }
  return periodKeyOrLabel;
}
const MONTH_TOKEN_MAP: Record<string, number> = {
  jan: 0, januari: 0, january: 0,
  feb: 1, februari: 1, february: 1,
  mar: 2, maret: 2, march: 2,
  apr: 3, april: 3,
  mei: 4, may: 4,
  jun: 5, juni: 5, june: 5,
  jul: 6, juli: 6, july: 6,
  agu: 7, agustus: 7, aug: 7, august: 7,
  sep: 8, september: 8,
  okt: 9, oktober: 9, oct: 9, october: 9,
  nov: 10, november: 10,
  des: 11, desember: 11, dec: 11, december: 11,
};

function resolveMonthToken(token?: string | null): number | null {
  if (!token) return null;
  const clean = token.toLowerCase().trim();
  return MONTH_TOKEN_MAP[clean] !== undefined ? MONTH_TOKEN_MAP[clean] : null;
}

export function parseIsoOrDisplayDate(input: string): SelectedDateResult {
  if (!input) return getDeviceNow();

  // 1. Try ISO YYYY-MM-DD (or ISO timestamp prefix)
  const isoMatch = input.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    return buildDateResult(y, m, d);
  }

  // 1b. Try Indonesian receipt format DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = input.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10) - 1;
    const y = parseInt(dmyMatch[3], 10);
    return buildDateResult(y, m, d);
  }

  // 2. Structured "DD Month YYYY" or "DD Month" (e.g. "05 Okt 2026", "15 Jan")
  const clean = input.trim();
  const dmyWords = clean.matchAll(/\b(0?[1-9]|[12][0-9]|3[01])\s+([a-zA-Z]+)(?:\s+(20\d\d))?\b/g);
  for (const match of dmyWords) {
    const mResolved = resolveMonthToken(match[2]);
    if (mResolved !== null) {
      const d = parseInt(match[1], 10);
      const y = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();
      return buildDateResult(y, mResolved, d);
    }
  }

  // 2b. Structured "Month DD, YYYY" (e.g. "Okt 05, 2026")
  const mdyWords = clean.matchAll(/\b([a-zA-Z]+)\s+(0?[1-9]|[12][0-9]|3[01])(?:,?\s+(20\d\d))?\b/g);
  for (const match of mdyWords) {
    const mResolved = resolveMonthToken(match[1]);
    if (mResolved !== null) {
      const d = parseInt(match[2], 10);
      const y = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();
      return buildDateResult(y, mResolved, d);
    }
  }

  // Fallback: word-boundary search without substring contamination
  const dayMatch = clean.match(/\b(0?[1-9]|[12][0-9]|3[01])\b/);
  const day = dayMatch ? parseInt(dayMatch[1], 10) : new Date().getDate();

  let monthIndex = new Date().getMonth();
  for (const [name, idx] of Object.entries(MONTH_TOKEN_MAP)) {
    const re = new RegExp(`\\b${name}\\b`, 'i');
    if (re.test(clean)) {
      monthIndex = idx;
      break;
    }
  }

  const yearMatch = clean.match(/\b(20\d\d)\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();

  return buildDateResult(year, monthIndex, day);
}

export function getPeriodKeyFromDate(isoOrStringDate: string): string {
  const parsed = parseIsoOrDisplayDate(isoOrStringDate);
  return `${parsed.year}-${String(parsed.monthIndex + 1).padStart(2, '0')}`;
}

export function formatToDisplay(isoOrStringDate: string): string {
  const parsed = parseIsoOrDisplayDate(isoOrStringDate);
  return `${parsed.day} ${parsed.shortMonth} ${parsed.year}`;
}
