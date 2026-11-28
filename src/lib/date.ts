/** Current time as an ISO-8601 string — the only format written to Firestore. */
export const nowISO = () => new Date().toISOString();

/**
 * Formats a stored date for display in the Persian calendar.
 * Accepts ISO strings and `YYYY-MM-DD` input values; anything else (e.g. legacy
 * pre-formatted Persian strings) is returned unchanged.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('fa-IR');
}

const toLatinDigits = (s: string) =>
  s.replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** Converts a Jalali (Persian calendar) date to a Gregorian [year, month, day]. */
export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const monthDays = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  for (; gm <= 12 && gd > monthDays[gm]; gm++) gd -= monthDays[gm];
  return [gy, gm, gd];
}

/**
 * Parses any stored date: ISO strings, `YYYY-MM-DD`, and hand-typed Persian dates such as
 * `1404/06/01` or `۱۴۰۴/۰۶/۰۱` (years below 1700 are treated as Jalali). Returns null when unparseable.
 */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const v = toLatinDigits(value.trim());
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = v.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (!m) return null;
  let [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (y < 1700) [y, mo, d] = jalaliToGregorian(y, mo, d);
  return new Date(Date.UTC(y, mo - 1, d));
}

/** Whole days between two dates (rounded down, never negative). */
export const daysBetween = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000));
