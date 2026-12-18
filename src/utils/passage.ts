import type { TFunction } from 'i18next';
import type {
  FormRow,
  PassageHit,
  PassageQuery,
  PassageSource,
  PassageSpan,
  PassageWord,
  VariantTerm,
  VariantsForm,
  WordField,
  WordForm,
} from '../types/passage';
import { WORD_FIELDS } from '../types/passage';

export const MIN_TERMS = 2;
export const MAX_TERMS = 12;
export const MAX_SYNONYMS = 2;
export const MAX_PHRASE_WORDS = 10;
/** The longest passage laid out in the form. */
export const MAX_PASSAGE_WORDS = 400;
/** How many words a result may stretch over: what a new form starts with at least, and the limits. */
const START_DISTANCE = 50;
export const MIN_DISTANCE = 2;
export const MAX_DISTANCE = 400;

export const clampDistance = (n: number) => Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, Math.round(n)));

let termIds = 0;

export function newForm(source: PassageSource): VariantsForm {
  return {
    id: `${Date.now()}-${++termIds}`,
    source,
    terms: [],
    minTerms: null,
    distance: 'words',
    // Room for a version twice as long as the passage.
    words: clampDistance(Math.max(START_DISTANCE, 2 * source.words.length)),
    ordered: false,
    sort: 'earliest',
  };
}

// ----------------------------------------------------------------- terms

/** A root as the form shows it, its letters together. The engine puts the periods in (`خرج` is looked up as `خ.ر.ج`). */
export const bareRoot = (root: string) => root.replace(/\./g, '');

/** The passage's own value for a row; null where a word of it has none (a root, as a rule). */
function stored(words: readonly PassageWord[], field: WordField): string | null {
  const values = words.map((w) => w[field]);
  if (!values.every((v): v is string => !!v)) return null;
  return field === 'root' ? bareRoot(values.join(' ')) : values.join(' ');
}

export function wordsOf(term: Pick<VariantTerm, 'from' | 'to'>, source: PassageSource): PassageWord[] {
  return source.words.slice(term.from, term.to);
}

/** The base's root cannot be used where a word of the passage has none. */
export function hasRoot(term: VariantTerm, source: PassageSource): boolean {
  return stored(wordsOf(term, source), 'root') !== null;
}

export function emptyForm(): WordForm {
  return { surface: { value: '', on: true }, lemma: { value: '', on: true }, root: { value: '', on: false } };
}

function termOf(source: PassageSource, from: number, to: number): VariantTerm {
  const words = source.words.slice(from, to);
  const row = (field: WordField, on: boolean): FormRow => {
    const value = stored(words, field);
    return { value: value ?? '', on: on && value !== null };
  };
  return {
    id: ++termIds,
    from,
    to,
    base: { surface: row('surface', true), lemma: row('lemma', true), root: row('root', false) },
    synonyms: [],
    required: false,
  };
}

export const isPhrase = (term: Pick<VariantTerm, 'from' | 'to'>) => term.to - term.from > 1;

/** A base input no longer says what the passage does. */
export function isEdited(term: VariantTerm, source: PassageSource): boolean {
  const words = wordsOf(term, source);
  return WORD_FIELDS.some((f) => term.base[f].value.trim() !== (stored(words, f) ?? ''));
}

/** The user has put nothing into this term beyond choosing its words. */
function untouched(term: VariantTerm, source: PassageSource): boolean {
  return !isEdited(term, source) && term.synonyms.length === 0 && !term.required;
}

export type AddOutcome = { form: VariantsForm } | { refused: 'tooMany' | 'tooLong' | 'inUse' };

/**
 * Make a term of words `[from, to)`. Terms stand in the order of the passage,
 * which is the order "in this order" means. A phrase takes the place of
 * terms on its own words, unless one has been worked on: that is refused, as
 * no word of the passage can answer to two terms.
 */
export function addTerm(form: VariantsForm, from: number, to: number): AddOutcome {
  if (to - from > MAX_PHRASE_WORDS) return { refused: 'tooLong' };
  const overlapping = form.terms.filter((t) => t.from < to && from < t.to);
  if (overlapping.some((t) => !untouched(t, form.source))) return { refused: 'inUse' };
  const rest = form.terms.filter((t) => !overlapping.includes(t));
  if (rest.length >= MAX_TERMS) return { refused: 'tooMany' };
  return { form: withTerms(form, [...rest, termOf(form.source, from, to)].sort((a, b) => a.from - b.from)) };
}

/** The same form with other terms; "at least N" never asks for more than there are. */
export function withTerms(form: VariantsForm, terms: VariantTerm[]): VariantsForm {
  const n = form.minTerms;
  return { ...form, terms, minTerms: n === null || n >= terms.length ? null : n };
}

export function neededTerms(form: VariantsForm): number {
  return form.minTerms ?? form.terms.length;
}

/** The mark beside a matched word: `1` for Term 1, `P1` for Phrase 1. */
export function termMarks(form: Pick<VariantsForm, 'terms'>): string[] {
  let words = 0;
  let phrases = 0;
  return form.terms.map((x) => (isPhrase(x) ? `P${++phrases}` : String(++words)));
}

/** "Term 1", "Phrase 1": each kind numbered on its own, in the order of the passage. */
export function termLabels(form: Pick<VariantsForm, 'terms'>, t: TFunction<'variants'>): string[] {
  let words = 0;
  let phrases = 0;
  return form.terms.map((x) => (isPhrase(x) ? t('term.phrase', { n: ++phrases }) : t('term.term', { n: ++words })));
}

// ------------------------------------------------------------- the query

/** The rows of a form that are searched: ticked and not blank. */
function searchedRows(form: WordForm): [WordField, string][] {
  return WORD_FIELDS.filter((f) => form[f].on && form[f].value.trim() !== '').map((f) => [f, form[f].value.trim()]);
}

/** Why Search cannot be pressed yet, or null. */
export function whyNotReady(form: VariantsForm): { reason: 'twoTerms' } | { reason: 'emptyTerm'; index: number } | null {
  if (form.terms.length < MIN_TERMS) return { reason: 'twoTerms' };
  const index = form.terms.findIndex((t) => [t.base, ...t.synonyms].every((f) => searchedRows(f).length === 0));
  return index >= 0 ? { reason: 'emptyTerm', index } : null;
}

/** The passage page by page, as token ranges. */
export function spansOf(source: PassageSource): PassageSpan[] {
  const out: PassageSpan[] = [];
  for (const w of source.words) {
    const last = out[out.length - 1];
    if (last && last.part_index === w.part_index && last.page_id === w.page_id) last.to = w.token + 1;
    else out.push({ id: source.bookId, part_index: w.part_index, page_id: w.page_id, from: w.token, to: w.token + 1 });
  }
  return out;
}

export function toQuery(form: VariantsForm): PassageQuery {
  return {
    terms: form.terms.map((t) => ({
      forms: [t.base, ...t.synonyms].map(searchedRows).filter((rows) => rows.length > 0).map((rows) => Object.fromEntries(rows)),
      required: t.required,
    })),
    min_terms: neededTerms(form),
    distance: form.distance,
    window: form.words,
    ordered: form.ordered,
    sort: form.sort,
    source: spansOf(form.source),
  };
}

/** Two forms with the same signature give the same results: what "out of date" compares. */
export function signature(form: VariantsForm, bookIds: Iterable<number>): string {
  return JSON.stringify([toQuery(form), [...bookIds].sort((a, b) => a - b)]);
}

/** Arabic values among words of another direction: each set apart, so the line keeps its order on screen. */
const isolate = (v: string) => `\u2068${v}\u2069`;
/** A described query without those marks: what is copied. */
export const plainText = (s: string) => s.replace(/[\u2068\u2069]/g, '');

/** One form as it reads: `surface علم OR lemma علم`. */
function describeForm(form: WordForm, t: TFunction<'variants'>): string {
  return searchedRows(form).map(([f, v]) => `${t(`fields.${f}`)} ${isolate(v)}`).join(` ${t('logic.or')} `);
}

/** A term in the little room of its closed box: the surface needs no name. */
export function summarizeTerm(term: VariantTerm, t: TFunction<'variants'>): string {
  const form = (x: WordForm) => searchedRows(x).map(([f, v]) => (f === 'surface' ? isolate(v) : `${t(`fields.${f}`)} ${isolate(v)}`)).join(' / ');
  const [base, ...synonyms] = [term.base, ...term.synonyms].map(form);
  return [base, ...synonyms.filter((s) => s !== '').map((s) => `[${s}]`)].filter((s) => s !== '').join(' / ') || t('term.nothing');
}

/** One term as it reads, its synonyms in brackets after it. */
export function describeTerm(term: VariantTerm, t: TFunction<'variants'>): string {
  const or = ` ${t('logic.or')} `;
  const base = describeForm(term.base, t);
  const synonyms = term.synonyms.map((s) => describeForm(s, t)).filter((s) => s !== '');
  const parts = [...(base ? [base] : []), ...synonyms.map((s) => `[${s}]`)];
  return parts.length > 0 ? parts.join(or) : t('term.nothing');
}

/** The whole query as one line. */
export function describeForReading(form: VariantsForm, t: TFunction<'variants'>): string {
  const labels = termLabels(form, t);
  const all = neededTerms(form) >= form.terms.length;
  const terms = form.terms
    .map((x, i) => `${all ? '' : `${labels[i]} `}(${describeTerm(x, t)})${x.required && !all ? ` ${t('logic.required')}` : ''}`)
    .join(all ? ` ${t('logic.and')} ` : ', ');
  const how = [form.distance === 'page' ? t('logic.page') : t('logic.words', { n: form.words }), ...(form.ordered ? [t('logic.ordered')] : [])].join(', ');
  return all ? `${terms}; ${how}` : `${t('logic.atLeast', { n: neededTerms(form), total: form.terms.length })}: ${terms}; ${how}`;
}

/** What a search is called in a tab and in the history: its terms' own words. */
export function shortLabel(form: VariantsForm): string {
  return form.terms.map((t) => t.base.surface.value || t.base.lemma.value || t.base.root.value).filter(Boolean).join(' · ');
}

// ------------------------------------------------------------- the store

/** A form as the history keeps it: without its id, so the same search saved twice is the same. */
export function storedForm(form: VariantsForm): object {
  const { id: _id, terms, ...rest } = form;
  return { type: 'variants', ...rest, terms: terms.map(({ id: _termId, ...term }) => term) };
}

const withBareRoot = (f: WordForm): WordForm => ({ ...f, root: { ...f.root, value: bareRoot(f.root.value) } });

/** A form from the history, or null when it is not one. */
export function restoreForm(data: unknown): VariantsForm | null {
  const d = data as (Partial<VariantsForm> & { type?: string }) | null;
  if (!d || d.type !== 'variants' || !d.source?.words?.length || !Array.isArray(d.terms)) return null;
  const fresh = newForm(d.source);
  return {
    ...fresh,
    terms: d.terms.map((t) => ({ ...t, base: withBareRoot(t.base), synonyms: (t.synonyms ?? []).map(withBareRoot), id: ++termIds })),
    minTerms: d.minTerms ?? null,
    distance: d.distance === 'page' ? 'page' : 'words',
    words: clampDistance(Number(d.words) || fresh.words),
    ordered: d.ordered ?? false,
    sort: d.sort ?? 'earliest',
  };
}

// ------------------------------------------------------------- results

/** A hit's identity: the first word it matched, on its page. */
export function hitKey(h: PassageHit): string {
  return `${h.id}:${h.part_index}:${h.page_id}:${h.matched_token_indices[0]}`;
}

/** A soft colour a term, for its words in a snippet. They repeat after eight; the number beside the word does not. */
const TERM_COLOURS = [
  ['#FBE3E0', '#9C2B1E'],
  ['#DDEBD3', '#2F5E2A'],
  ['#DEE6F5', '#27508F'],
  ['#FBEFC4', '#7A5A05'],
  ['#EBDFF3', '#693390'],
  ['#D6EEEC', '#1B625D'],
  ['#FAE2CC', '#8A4A10'],
  ['#E7E4DC', '#4F4A40'],
] as const;

export function termColour(index: number): { backgroundColor: string; color: string } {
  const [backgroundColor, color] = TERM_COLOURS[index % TERM_COLOURS.length];
  return { backgroundColor, color };
}
