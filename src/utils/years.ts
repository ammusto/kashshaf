/**
 * Hijri years as corpus 5.0.0 carries them: signed, negative before the
 * Hijra (Aristotle, -972). `null`, `undefined` and 0 all mean "not known":
 * the desktop sends `null`, the sources wrote 0. Nothing here ever prints
 * "0 AH" or "null AH".
 */
import i18n from '../i18n';

export type Year = number | null | undefined;

/** The year, or `undefined` when it is not known. */
export function knownYear(year: Year): number | undefined {
  return typeof year === 'number' && Number.isFinite(year) && year !== 0 ? year : undefined;
}

/**
 * "450 AH", "972 BH" for a year before the Hijra, "c. 275 AH" for an
 * estimate or a floruit, and `unknown` (nothing, by default) when there is no year.
 */
export function formatYear(year: Year, uncertain = false, unknown = ''): string {
  const y = knownYear(year);
  if (y === undefined) return unknown;
  const dated = i18n.t(y < 0 ? 'years.bh' : 'years.ah', { ns: 'catalog', year: Math.abs(y) });
  return uncertain ? i18n.t('years.approximate', { ns: 'catalog', year: dated }) : dated;
}

/**
 * As `formatYear`, but a year after the Hijra without its era: "450",
 * "c. 275"; a year before it keeps its "BH". For a place that already says
 * the years are Hijri.
 */
export function formatYearShort(year: Year, uncertain = false): string {
  const y = knownYear(year);
  if (y === undefined) return '';
  const dated = y < 0 ? i18n.t('years.bh', { ns: 'catalog', year: Math.abs(y) }) : String(y);
  return uncertain ? i18n.t('years.approximate', { ns: 'catalog', year: dated }) : dated;
}

/** The same beside Arabic text: "450", "972 ق.هـ", "نحو 275". Empty when not known. */
export function formatYearArabic(year: Year, uncertain = false): string {
  const y = knownYear(year);
  if (y === undefined) return '';
  return `${uncertain ? 'نحو ' : ''}${Math.abs(y)}${y < 0 ? ' ق.هـ' : ''}`;
}

/** The death date set beside an Arabic name, in Arabic-Indic numerals: "ت ٤٥٠", "ت نحو ٢٧٥". Empty when not known. */
export function formatDeathArabic(year: Year, uncertain = false): string {
  const text = formatYearArabic(year, uncertain);
  return text ? `ت ${text.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)))}` : '';
}

/** "d. 450 AH", "d. c. 275 AH" for an estimate or a floruit. Empty when not known. */
export function formatDeath(year: Year, uncertain = false): string {
  const text = formatYear(year, uncertain);
  return text ? i18n.t('years.death', { ns: 'catalog', date: text }) : '';
}

/** Earliest first, years before the Hijra before year 1, the unknown last whichever way the column is sorted. */
export function compareYears(a: Year, b: Year, dir: 'asc' | 'desc' = 'asc'): number {
  const x = knownYear(a);
  const y = knownYear(b);
  if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
  return dir === 'asc' ? x - y : y - x;
}

/**
 * The hijri century of a year: 1 to 100 is century 1, 101 to 200 century 2.
 * Before the Hijra the centuries count back the same way: -1 to -100 is
 * century -1, and -972 is century -10. `undefined` when the year is not known.
 */
export function centuryOf(year: Year): number | undefined {
  const y = knownYear(year);
  if (y === undefined) return undefined;
  return y > 0 ? Math.ceil(y / 100) : -Math.ceil(-y / 100);
}

/** "5th c. AH", "10th c. BH". Empty when not known. */
export function formatCentury(century: Year): string {
  const c = knownYear(century);
  if (c === undefined) return '';
  const n = Math.abs(c);
  const nth = i18n.t('years.ordinal', { ns: 'catalog', count: n, ordinal: true });
  return i18n.t(c < 0 ? 'years.century.bh' : 'years.century.ah', { ns: 'catalog', nth });
}

/** A year typed into a filter box: a whole number, negative for before the Hijra; `undefined` for anything else. */
export function parseYearInput(text: string): number | undefined {
  const t = text.trim();
  if (!/^-?\d+$/.test(t)) return undefined;
  return parseInt(t, 10);
}

/** Whether a book's year passes a from/to filter. A book with no year passes only when no bound is set. */
export function yearInRange(year: Year, min: number | undefined, max: number | undefined): boolean {
  if (min === undefined && max === undefined) return true;
  const y = knownYear(year);
  if (y === undefined) return false;
  return (min === undefined || y >= min) && (max === undefined || y <= max);
}
