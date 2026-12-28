import { buildCharToTokenMap, stripHtml } from '@kashshaf/shared';
import type { SearchResult } from '../types';
import { getNasabParts, normalizeArabic, type NameFormData } from './namePatterns';

/**
 * How well a name-search result fits the name that was searched for.
 *
 * The search finds any page holding one of the form's patterns, and a
 * pattern is a part of the name: `أبو أحمد محمد بن أحمد` is found in the
 * name of a man whose grandfather is someone else's. This reads the words
 * around the match and says two things about it.
 *
 * `elements`: how many of the name's elements the text has there. Each
 * kunya, each name of the nasab, each nisba and the laqab is one element;
 * what the text confirms beyond the matched pattern counts (a nisba after
 * it, a further generation).
 *
 * `contradiction`: the text says something else where the form says
 * something. The name is a link in someone else's nasab when بن or ابن
 * stands directly before it: `عبد الله بن أبي منصور بن أحمد` is a son of
 * Abū Manṣūr, not the man. Then three cases, each only where the form gave
 * the element:
 *   - the nasab goes on with a different father or grandfather;
 *   - a different kunya stands before the name;
 *   - a different name stands between the kunya and the father.
 * A text that says less is not contradicted. A different laqab is never a
 * contradiction: a man has many.
 */
export interface NameMatch {
  elements: number;
  /** How many elements the form gave. */
  total: number;
  contradiction?: { kind: 'descent' | 'nasab' | 'kunya' | 'ism'; text: string };
}

const KUNYA_HEAD = /^[وفبلك]?(ابو|ابا|ابي)$/;
const isConnector = (w: string | undefined) => w === 'بن' || w === 'بنت' || w === 'ابن';
/** Only these carry a nasab on: a new person begins with ابن. */
const continuesNasab = (w: string | undefined) => w === 'بن' || w === 'بنت';
const norm = (w: string) => normalizeArabic(w).replace(/ـ/g, '');
const wordsOf = (text: string) => norm(text).split(/\s+/).filter(Boolean);

/** The words of a result's text by token index, and the matched ones, both from the row. */
export function wordsOfResult(result: SearchResult): { words: string[]; matched: number[] } {
  const plain = stripHtml(result.body || '');
  const map = buildCharToTokenMap(plain);
  const words: string[] = [];
  for (let i = 0; i < plain.length; i++) {
    const t = map[i];
    if (t !== null) words[t] = (words[t] ?? '') + plain[i];
  }
  const start = result.snippet_start_token ?? 0;
  const matched = (result.matched_token_indices ?? []).map((i) => i - start).filter((i) => i >= 0 && i < words.length);
  return { words: Array.from(words, (w) => w ?? ''), matched };
}

export function classifyNameMatch(form: NameFormData, rawWords: readonly string[], matched: readonly number[]): NameMatch | null {
  const kunyas = form.kunyas.map(wordsOf).filter((k) => k.length > 0);
  const parts = getNasabParts(form.nasab).parts.map(wordsOf).filter((p) => p.length > 0);
  const nisbas = form.nisbas.map(wordsOf).filter((n) => n.length > 0);
  const laqab = wordsOf(form.laqab ?? '');
  const total = kunyas.length + parts.length + nisbas.length + (laqab.length > 0 ? 1 : 0);
  if (total === 0 || matched.length === 0) return null;

  const W = rawWords.map(norm);
  const s = Math.min(...matched);
  let e = s;
  const hit = new Set(matched);
  while (hit.has(e + 1)) e++;
  const lo = Math.max(0, s - 6);
  const hi = Math.min(W.length, e + 14);

  /** `seq` stands at `i`; its first word may carry a proclitic when `loose`. */
  const at = (i: number, seq: readonly string[], loose = false): boolean => {
    if (i < 0 || i + seq.length > W.length) return false;
    for (let k = 0; k < seq.length; k++) {
      const w = W[i + k];
      if (w === seq[k]) continue;
      if (k === 0 && loose && w.length === seq[0].length + 1 && 'وفبلك'.includes(w[0]) && w.slice(1) === seq[0]) continue;
      return false;
    }
    return true;
  };
  const raw = (from: number, to: number) => rawWords.slice(from, Math.min(to, rawWords.length)).join(' ');

  // The kunyas. One written with أبو is found in any of its three forms.
  const kunyaBase = (k: string[]) => (/^(ابو|ابا|ابي)$/.test(k[0]) && k.length > 1 ? k.slice(1) : null);
  let kunyaCount = 0;
  let kunyaEnd = -1; // just past a kunya of the form, when one stands in the text
  for (const k of kunyas) {
    const base = kunyaBase(k);
    for (let i = lo; i < hi; i++) {
      const found = base ? KUNYA_HEAD.test(W[i]) && at(i + 1, base) : at(i, k, true);
      if (found) {
        kunyaCount++;
        kunyaEnd = i + k.length;
        break;
      }
    }
  }

  // The nasab: the longest run of its names, from the ism or, after a kunya
  // with the ism left out, from the father.
  let chain: { start: number; end: number; first: number; next: number } | null = null;
  const consider = (start: number, first: number, from: number) => {
    let end = from + parts[first].length;
    let next = first + 1;
    while (next < parts.length && isConnector(W[end]) && at(end + 1, parts[next])) {
      end += 1 + parts[next].length;
      next++;
    }
    const better =
      chain === null || next - first > chain.next - chain.first || (next - first === chain.next - chain.first && Math.abs(start - s) < Math.abs(chain.start - s));
    if (better) chain = { start, end, first, next };
  };
  if (parts.length > 0) {
    for (let i = Math.max(lo, s - 4); i <= Math.min(e + 1, W.length - 1); i++) {
      if (at(i, parts[0], true)) consider(i, 0, i);
    }
    if (chain === null && parts.length > 1) {
      for (let i = Math.max(lo, s - 4); i <= Math.min(e + 1, W.length - 1); i++) {
        if (isConnector(W[i]) && at(i + 1, parts[1])) consider(i, 1, i + 1);
      }
    }
  }
  const found = chain as { start: number; end: number; first: number; next: number } | null;
  const nasabCount = found ? found.next - found.first : 0;

  // The nisbas, after the match began; the laqab, on either side.
  let nisbaCount = 0;
  for (const n of nisbas) {
    for (let i = s; i < hi; i++) {
      if (at(i, n)) {
        nisbaCount++;
        break;
      }
    }
  }
  let laqabCount = 0;
  if (laqab.length > 0) {
    for (let i = lo; i < hi; i++) {
      if (at(i, laqab, true)) {
        laqabCount = 1;
        break;
      }
    }
  }

  const out: NameMatch = { elements: kunyaCount + nasabCount + nisbaCount + laqabCount, total };

  // The name is someone's father or forefather: بن or ابن directly before it.
  if (s > 0 && (isConnector(W[s - 1]) || W[s - 1] === 'ابنة')) {
    out.contradiction = { kind: 'descent', text: raw(s - 1, s + 2) };
    return out;
  }
  // The nasab goes on, and not as the form has it.
  if (found && found.next < parts.length && continuesNasab(W[found.end]) && found.end + 1 < W.length) {
    const more = W[found.end + 1] === 'عبد' || W[found.end + 1] === 'ابي' || W[found.end + 1] === 'ابو' ? 3 : 2;
    out.contradiction = { kind: 'nasab', text: raw(found.end, found.end + more) };
    return out;
  }
  // Another kunya directly before the ism.
  if (found && found.first === 0 && kunyas.some((k) => kunyaBase(k) !== null)) {
    for (let j = found.start - 2; j >= Math.max(0, found.start - 4); j--) {
      if (!KUNYA_HEAD.test(W[j])) continue;
      const other = W.slice(j + 1, found.start);
      const known = kunyas.some((k) => {
        const base = kunyaBase(k);
        return base !== null && base.length === other.length && base.every((w, i) => w === other[i]);
      });
      if (!known) {
        out.contradiction = { kind: 'kunya', text: raw(j, found.start) };
        return out;
      }
      break;
    }
  }
  // Another name between the kunya and the father.
  if (kunyaEnd >= 0 && parts.length > 1 && !(found && found.start === kunyaEnd) && !(found && found.first === 1 && found.start === kunyaEnd)) {
    for (const n of [1, 2]) {
      if (isConnector(W[kunyaEnd + n]) && at(kunyaEnd + n + 1, parts[1]) && !at(kunyaEnd, parts[0])) {
        out.contradiction = { kind: 'ism', text: raw(kunyaEnd, kunyaEnd + n) };
        return out;
      }
    }
  }
  return out;
}

/** A result's fit to the first form of its search. */
export function nameMatchOf(form: NameFormData, result: SearchResult): NameMatch | null {
  const { words, matched } = wordsOfResult(result);
  return classifyNameMatch(form, words, matched);
}
