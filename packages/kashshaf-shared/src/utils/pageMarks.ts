/**
 * The editors' marks in a page: what a printed edition put into the text
 * that is not the text. The corpus keeps them but almost never what they
 * point at, so the reader can draw them small or leave them out. This only
 * finds them, as character ranges in the display text; the string itself,
 * and so every token index, is untouched.
 *
 * A `note` is:
 *  - a number of one to three digits, or one to three asterisks, in round or
 *    square brackets or guillemets: (1), [12], «3», (*), (**);
 *  - one or two digits on the end of a word: مجاهد١;
 *  - a manuscript folio in square brackets: [49 و], [12/ب];
 *  - a bare number of one or two digits between a word and what follows it
 *    (كلمة 1 كلمة), but only where the page's bare numbers count up from 1:
 *    the first to be 1, the next 2, and so on. On its own a bare number is
 *    a page reference, a hadith number, a count or a year far more often
 *    than a marker, so one that is out of that sequence, or that follows a
 *    word a number belongs with (ص، ج، سنة، في، من …), is left alone.
 *
 * A `rule` is:
 *  - a line of nothing but tatweel, dashes or underscores (four or more), or
 *    of dots (six or more): the rule above the notes, a filler line;
 *  - the characters | and ^, left over from OpenITI's markup.
 *
 * What is deliberately not a mark:
 *  - a bare number that is not in the page's sequence from 1 (see above);
 *  - a bracketed number at the start of a line: the number of an item, a
 *    verse or a note, not a pointer to one;
 *  - a number after Qur'anic text, which is a verse number: after ﴾, or
 *    after a word carrying two or more vowel marks or a Qur'anic sign
 *    (guillemets excepted: no edition numbers verses in them);
 *  - a round-bracketed number inside square brackets: [سورة البقرة (2): آية 8];
 *  - anything inside a heading.
 *
 * No lookbehind is used: older macOS webviews do not parse it.
 */

import type { HeadingRange } from './bodyText';

export type PageMarkKind = 'note' | 'rule';

export interface PageMark {
  start: number;
  /** Exclusive. */
  end: number;
  kind: PageMarkKind;
}

const DIGIT = '0-9٠-٩';
const BRACKETED = new RegExp(`[(\\[«]\\s*(?:[${DIGIT}]{1,3}|\\*{1,3})\\s*[)\\]»]`, 'g');
const FOLIO = new RegExp(`\\[\\s*[${DIGIT}]{1,4}\\s*/?\\s*[وظأب]\\s*\\]`, 'g');
/** A letter or vowel mark, then the digits, then what may follow a word. */
const GLUED = new RegExp(`([\\u0621-\\u064A\\u064B-\\u0652\\u0670-\\u06D3])([${DIGIT}]{1,2})(?=[\\s،؛.:!؟)»\\]]|$)`, 'g');
const RESIDUE = /[|^]/g;
const NUMBER = new RegExp(`[${DIGIT}]+`, 'g');
/** Words a number after them belongs with: a reference, a date, a count. */
const TAKES_A_NUMBER = new Set([
  'ص', 'ج', 'ح', 'ق', 'م', 'ط', 'س', 'ع', 'هـ', 'صفحة', 'الصفحة', 'جزء', 'الجزء', 'مجلد', 'المجلد', 'عدد', 'العدد',
  'رقم', 'برقم', 'حديث', 'الحديث', 'آية', 'الآية', 'سنة', 'عام', 'في', 'من', 'إلى', 'الى', 'بعد', 'قبل', 'نحو', 'حوالي',
  'يوم', 'باب', 'فصل', 'الطبعة', 'طبعة',
]);
const valueOf = (digits: string) => Number(digits.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
const isArabicWordChar = (c: string | undefined) => c !== undefined && ((c >= '\u0621' && c <= '\u0652') || c === '\u0670' || (c >= '\u0671' && c <= '\u06D3'));
const RULE_LINE = /^(?:[ـ_\-–—=]{4,}|(?:[.…·]\s*){6,})$/;

const CLOSER: Record<string, string> = { '(': ')', '[': ']', '«': '»' };
const isVowelMark = (c: string) => (c >= '\u064B' && c <= '\u0652') || c === '\u0670';
const isQuranicSign = (c: string) => c >= '\u06D6' && c <= '\u06ED';

/** The text before `at` ends in Qur'anic text: a closing ﴾, or a vocalized word. */
function followsVerse(plain: string, at: number): boolean {
  let i = at - 1;
  while (i >= 0 && (plain[i] === ' ' || plain[i] === '\u00A0')) i--;
  if (i < 0) return false;
  if (plain[i] === '﴾') return true;
  let vowels = 0;
  for (; i >= 0 && !/\s/.test(plain[i]); i--) {
    if (isQuranicSign(plain[i])) return true;
    if (isVowelMark(plain[i])) vowels++;
  }
  return vowels >= 2;
}

/** Only white space stands between the start of the line and `at`. */
function atLineStart(plain: string, at: number): boolean {
  for (let i = at - 1; i >= 0 && plain[i] !== '\n'; i--) {
    if (plain[i] !== ' ' && plain[i] !== '\t' && plain[i] !== '\u00A0') return false;
  }
  return true;
}

/** `at` is inside square brackets opened on its own line and not yet closed. */
function insideSquare(plain: string, at: number): boolean {
  for (let i = at - 1; i >= 0 && plain[i] !== '\n'; i--) {
    if (plain[i] === ']') return false;
    if (plain[i] === '[') return true;
  }
  return false;
}

export function findPageMarks(plain: string, headings: readonly HeadingRange[] = []): PageMark[] {
  const found: PageMark[] = [];
  const inHeading = (start: number, end: number) => headings.some((h) => start < h.end && end > h.start);
  const add = (start: number, end: number, kind: PageMarkKind) => {
    if (!inHeading(start, end)) found.push({ start, end, kind });
  };

  FOLIO.lastIndex = 0;
  for (let m = FOLIO.exec(plain); m !== null; m = FOLIO.exec(plain)) add(m.index, m.index + m[0].length, 'note');

  BRACKETED.lastIndex = 0;
  for (let m = BRACKETED.exec(plain); m !== null; m = BRACKETED.exec(plain)) {
    const text = m[0];
    const open = text[0];
    if (text[text.length - 1] !== CLOSER[open]) continue;
    if (atLineStart(plain, m.index)) continue;
    if (open !== '«' && !text.includes('*') && followsVerse(plain, m.index)) continue;
    if (open === '(' && insideSquare(plain, m.index)) continue;
    add(m.index, m.index + text.length, 'note');
  }

  GLUED.lastIndex = 0;
  for (let m = GLUED.exec(plain); m !== null; m = GLUED.exec(plain)) {
    const start = m.index + m[1].length;
    if (followsVerse(plain, start)) continue;
    add(start, start + m[2].length, 'note');
  }

  // Bare numbers, counting up from 1 down the page.
  let expected = 1;
  NUMBER.lastIndex = 0;
  for (let m = NUMBER.exec(plain); m !== null; m = NUMBER.exec(plain)) {
    const start = m.index;
    const end = start + m[0].length;
    if (m[0].length > 2 || valueOf(m[0]) !== expected) continue;
    // A space before it, and a word before that.
    let wordEnd = start;
    while (wordEnd > 0 && (plain[wordEnd - 1] === ' ' || plain[wordEnd - 1] === '\u00A0')) wordEnd--;
    if (wordEnd === start || !isArabicWordChar(plain[wordEnd - 1])) continue;
    // Then a space, the end of the line, or the punctuation that closes a clause.
    const next = plain[end];
    if (!(next === undefined || next === ' ' || next === '\u00A0' || next === '\n' || '،؛.!؟'.includes(next))) continue;
    let wordStart = wordEnd;
    while (wordStart > 0 && isArabicWordChar(plain[wordStart - 1])) wordStart--;
    const word = plain.slice(wordStart, wordEnd).replace(/[\u064B-\u0652\u0670]/g, '');
    if (TAKES_A_NUMBER.has(word) || TAKES_A_NUMBER.has(word.replace(/^[وفبل]/, ''))) continue;
    if (followsVerse(plain, start)) continue;
    if (inHeading(start, end)) continue;
    found.push({ start, end, kind: 'note' });
    expected++;
  }

  RESIDUE.lastIndex = 0;
  for (let m = RESIDUE.exec(plain); m !== null; m = RESIDUE.exec(plain)) add(m.index, m.index + 1, 'rule');

  let lineStart = 0;
  for (const line of plain.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '' && RULE_LINE.test(trimmed)) {
      const start = lineStart + line.indexOf(trimmed);
      add(start, start + trimmed.length, 'rule');
    }
    lineStart += line.length + 1;
  }

  // In reading order, the first to claim a character keeping it.
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const marks: PageMark[] = [];
  for (const mark of found) {
    if (marks.length === 0 || mark.start >= marks[marks.length - 1].end) marks.push(mark);
  }
  return marks;
}

/**
 * The white space between a word and the note marker after it. Drawn small,
 * a marker is raised onto its word, so that space is left out:
 * `الشيخ (1)` is drawn as the word with its marker on it.
 */
export function attachRanges(plain: string, marks: readonly PageMark[]): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (const mark of marks) {
    if (mark.kind !== 'note') continue;
    let before = mark.start;
    while (before > 0 && (plain[before - 1] === ' ' || plain[before - 1] === '\u00A0')) before--;
    if (before < mark.start && before > 0 && plain[before - 1] !== '\n') out.push({ start: before, end: mark.start });
  }
  return out;
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\u00A0';
const closesUp = (c: string | undefined) => c === undefined || c === '\n' || isSpace(c) || '،؛.:!؟,;)»]'.includes(c);

/**
 * The ranges to leave out when the marks are hidden: each mark, and the
 * white space that stood there only for it. A marker between two spaces
 * takes the one before it, so no doubled space is left and none before
 * punctuation; a line that was all rule takes its line break with it, so no
 * empty line is left. Only white space is ever added.
 */
export function hiddenRanges(plain: string, marks: readonly PageMark[]): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (const mark of marks) {
    let { start, end } = mark;
    // The white space on either side, within the line.
    let before = start;
    while (before > 0 && isSpace(plain[before - 1])) before--;
    let after = end;
    while (after < plain.length && isSpace(plain[after])) after++;
    const opensLine = before === 0 || plain[before - 1] === '\n';
    const endsLine = after === plain.length || plain[after] === '\n';
    if (opensLine && endsLine) {
      // The whole line: with one of its line breaks.
      start = before;
      end = after;
      if (end < plain.length) end++;
      else if (start > 0) start--;
    } else if (opensLine) {
      end = after;
    } else if (before < start && closesUp(plain[end])) {
      start = before;
    }
    const last = out[out.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  return out;
}
