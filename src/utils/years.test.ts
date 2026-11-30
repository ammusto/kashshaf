import { describe, it, expect } from 'vitest';
import {
  centuryOf,
  compareYears,
  formatCentury,
  formatDeath,
  formatYear,
  formatYearArabic,
  knownYear,
  parseYearInput,
  yearInRange,
} from './years';

/**
 * Corpus 5.0.0's years are signed: negative is before the Hijra. Null,
 * undefined and 0 are all "not known", and none of them is ever printed.
 */

describe('knownYear', () => {
  it('is the year, and nothing for null, undefined, 0 and what is not a number', () => {
    expect(knownYear(450)).toBe(450);
    expect(knownYear(-972)).toBe(-972);
    expect(knownYear(0)).toBeUndefined();
    expect(knownYear(null)).toBeUndefined();
    expect(knownYear(undefined)).toBeUndefined();
    expect(knownYear(NaN)).toBeUndefined();
  });
});

describe('formatYear', () => {
  it('says AH after the Hijra and BH before it', () => {
    expect(formatYear(450)).toBe('450 AH');
    expect(formatYear(-972)).toBe('972 BH');
  });

  it('marks an estimate or a floruit as approximate', () => {
    expect(formatYear(275, true)).toBe('c. 275 AH');
    expect(formatYear(-322, true)).toBe('c. 322 BH');
  });

  it('never prints a year that is not known', () => {
    for (const none of [null, undefined, 0]) {
      expect(formatYear(none)).toBe('');
      expect(formatYear(none, true)).toBe('');
      expect(formatYear(none, false, '—')).toBe('—');
      expect(formatDeath(none)).toBe('');
      expect(formatYearArabic(none)).toBe('');
    }
  });

  it('has a form for a death line and one to stand beside Arabic', () => {
    expect(formatDeath(450)).toBe('d. 450 AH');
    expect(formatDeath(275, true)).toBe('d. c. 275 AH');
    expect(formatDeath(-972)).toBe('d. 972 BH');
    expect(formatYearArabic(450)).toBe('450');
    expect(formatYearArabic(-972)).toBe('972 ق.هـ');
    expect(formatYearArabic(275, true)).toBe('نحو 275');
  });
});

describe('compareYears', () => {
  it('puts years before the Hijra first and the unknown last', () => {
    // null and 0 stand for the unknown here: Array.sort moves undefined to the end by itself.
    const years = [450, null, -972, 0, 1, -50, 1300];
    const sorted = [...years].sort((a, b) => compareYears(a, b));
    expect(sorted.slice(0, 5)).toEqual([-972, -50, 1, 450, 1300]);
    expect(new Set(sorted.slice(5))).toEqual(new Set([0, null]));
    expect(compareYears(undefined, 5)).toBeGreaterThan(0);
    expect(compareYears(5, undefined)).toBeLessThan(0);
    expect(compareYears(null, 0)).toBe(0);
  });

  it('keeps the unknown last when the order is turned round', () => {
    const years = [450, null, -972, 0, 1300];
    expect([...years].sort((a, b) => compareYears(a, b, 'desc')).slice(0, 3)).toEqual([1300, 450, -972]);
    expect(compareYears(null, 5, 'desc')).toBeGreaterThan(0);
  });
});

describe('centuryOf', () => {
  it('is the ceiling of the year over 100', () => {
    expect(centuryOf(1)).toBe(1);
    expect(centuryOf(100)).toBe(1);
    expect(centuryOf(101)).toBe(2);
    expect(centuryOf(450)).toBe(5);
    expect(centuryOf(500)).toBe(5);
    expect(centuryOf(501)).toBe(6);
  });

  it('counts back the same way before the Hijra', () => {
    expect(centuryOf(-1)).toBe(-1);
    expect(centuryOf(-100)).toBe(-1);
    expect(centuryOf(-101)).toBe(-2);
    expect(centuryOf(-972)).toBe(-10);
  });

  it('is nothing for a year that is not known', () => {
    expect(centuryOf(0)).toBeUndefined();
    expect(centuryOf(null)).toBeUndefined();
    expect(centuryOf(undefined)).toBeUndefined();
  });

  it('has a label', () => {
    expect(formatCentury(5)).toBe('5th c. AH');
    expect(formatCentury(1)).toBe('1st c. AH');
    expect(formatCentury(2)).toBe('2nd c. AH');
    expect(formatCentury(3)).toBe('3rd c. AH');
    expect(formatCentury(11)).toBe('11th c. AH');
    expect(formatCentury(-10)).toBe('10th c. BH');
    expect(formatCentury(0)).toBe('');
  });
});

describe('the year filter', () => {
  it('reads a whole number, negative for before the Hijra', () => {
    expect(parseYearInput('450')).toBe(450);
    expect(parseYearInput(' -972 ')).toBe(-972);
    expect(parseYearInput('0')).toBe(0);
    expect(parseYearInput('')).toBeUndefined();
    expect(parseYearInput('4.5')).toBeUndefined();
    expect(parseYearInput('abc')).toBeUndefined();
  });

  it('passes a year within the bounds, either of which may be absent or negative', () => {
    expect(yearInRange(450, 400, 500)).toBe(true);
    expect(yearInRange(450, 451, undefined)).toBe(false);
    expect(yearInRange(-972, -1000, 0)).toBe(true);
    expect(yearInRange(-972, undefined, -1)).toBe(true);
    expect(yearInRange(-972, 1, undefined)).toBe(false);
    expect(yearInRange(5, undefined, -1)).toBe(false);
  });

  it('passes a book with no year only when no bound is set', () => {
    expect(yearInRange(undefined, undefined, undefined)).toBe(true);
    expect(yearInRange(0, undefined, undefined)).toBe(true);
    expect(yearInRange(undefined, 1, undefined)).toBe(false);
    expect(yearInRange(null, undefined, 500)).toBe(false);
    // A year of 0 is unknown: it is not "between -10 and 10".
    expect(yearInRange(0, -10, 10)).toBe(false);
  });
});
