/**
 * Format string or number into Indonesian thousand-separated string (e.g. "50000" -> "50.000")
 */
export function formatRupiahInput(value: string | number): string {
  if (value === null || value === undefined) return '';
  const str = String(value).trim();
  const isNegative = str.startsWith('-') || (typeof value === 'number' && value < 0);
  const cleanStr = str.replace(/[^0-9]/g, '');
  if (!cleanStr) return isNegative ? '-' : '';
  const num = parseInt(cleanStr, 10);
  if (isNaN(num)) return '';
  return `${isNegative ? '-' : ''}${num.toLocaleString('id-ID')}`;
}

/**
 * Parse a formatted rupiah string into an integer number (e.g. "50.000" -> 50000, "-50.000" -> -50000)
 */
export function parseRupiahInput(value: string): number {
  if (!value) return 0;
  const str = String(value).trim();
  const isNegative = str.startsWith('-');
  const cleanStr = str.replace(/[^0-9]/g, '');
  const num = parseInt(cleanStr, 10);
  if (isNaN(num)) return 0;
  return isNegative ? -num : num;
}
