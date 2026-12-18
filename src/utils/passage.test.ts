import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import type { PassageWord, VariantsForm } from '../types/passage';
import {
  addTerm,
  describeForReading,
  emptyForm,
  hasRoot,
  isEdited,
  neededTerms,
  newForm,
  plainText,
  restoreForm,
  signature,
  spansOf,
  storedForm,
  termLabels,
  termMarks,
  toQuery,
  whyNotReady,
  withTerms,
} from './passage';

const word = (surface: string, lemma: string | null, root: string | null, page_id: number, token: number): PassageWord => ({
  surface,
  lemma,
  root,
  part_index: 0,
  page_id,
  token,
});

/** Five words over a page break: the last two open page 2. */
const source = {
  bookId: 7,
  words: [
    word('خرج', 'خرج', 'خ.ر.ج', 1, 98),
    word('رسول', 'رسول', 'ر.س.ل', 1, 99),
    word('الله', 'الله', 'أ.ل.ه', 1, 100),
    word('الي', 'إلى', null, 2, 0),
    word('السوق', 'سوق', 'س.و.ق', 2, 1),
  ],
};

const t = i18n.getFixedT('en', 'variants');

/** A form with these words or runs of words chosen. */
function choose(...ranges: [number, number][]): VariantsForm {
  return ranges.reduce<VariantsForm>((form, [from, to]) => {
    const r = addTerm(form, from, to);
    if (!('form' in r)) throw new Error(r.refused);
    return r.form;
  }, newForm(source));
}

describe('building the query', () => {
  it('starts with nothing chosen and cannot be searched', () => {
    const form = newForm(source);
    expect(form.terms).toEqual([]);
    expect(whyNotReady(form)).toEqual({ reason: 'twoTerms' });
    expect(whyNotReady(choose([0, 1]))).toEqual({ reason: 'twoTerms' });
    expect(whyNotReady(choose([0, 1], [4, 5]))).toBeNull();
    expect(form.words).toBe(50);
    expect(newForm({ ...source, words: Array(40).fill(source.words[0]) }).words).toBe(80);
  });

  it('fills a term from the stored word: surface and lemma ticked, root not', () => {
    const [term] = choose([0, 1]).terms;
    expect(term.base).toEqual({ surface: { value: 'خرج', on: true }, lemma: { value: 'خرج', on: true }, root: { value: 'خرج', on: false } });
    expect(isEdited(term, source)).toBe(false);
  });

  it('has no root where the word has none, nor for a phrase with such a word', () => {
    const form = choose([2, 4]);
    expect(hasRoot(form.terms[0], source)).toBe(false);
    expect(hasRoot(choose([1, 3]).terms[0], source)).toBe(true);
    expect(choose([1, 3]).terms[0].base.root.value).toBe('رسل أله');
  });

  it('keeps terms in the order of the passage, words and phrases numbered apart', () => {
    const form = choose([4, 5], [1, 3], [0, 1]);
    expect(form.terms.map((x) => x.from)).toEqual([0, 1, 4]);
    expect(termLabels(form, t)).toEqual(['Term 1', 'Phrase 1', 'Term 2']);
    expect(termMarks(form)).toEqual(['1', 'P1', '2']);
  });

  it('a phrase takes the place of a term on its words, but not of one worked on', () => {
    const form = choose([1, 2], [1, 3]);
    expect(form.terms.map((x) => [x.from, x.to])).toEqual([[1, 3]]);
    const edited = choose([1, 2]);
    edited.terms[0] = { ...edited.terms[0], base: { ...edited.terms[0].base, lemma: { value: 'نبي', on: true } } };
    expect(isEdited(edited.terms[0], source)).toBe(true);
    expect(addTerm(edited, 1, 3)).toEqual({ refused: 'inUse' });
  });

  it('"at least N" is all by default and never more than there are', () => {
    const three = choose([0, 1], [1, 3], [4, 5]);
    expect(neededTerms(three)).toBe(3);
    const two = { ...three, minTerms: 2 };
    expect(neededTerms(two)).toBe(2);
    expect(neededTerms(withTerms(two, two.terms.slice(0, 2)))).toBe(2);
    expect(withTerms(two, two.terms.slice(0, 2)).minTerms).toBeNull();
  });
});

describe('the request', () => {
  it('sends ticked rows only, leaves out blank ones, and says where the passage is, page by page', () => {
    const form = choose([0, 1], [4, 5]);
    const synonym = emptyForm();
    synonym.lemma.value = ' ذهب ';
    form.terms[0] = { ...form.terms[0], synonyms: [synonym, emptyForm()], required: true };
    expect(toQuery(form)).toEqual({
      terms: [
        { forms: [{ surface: 'خرج', lemma: 'خرج' }, { lemma: 'ذهب' }], required: true },
        { forms: [{ surface: 'السوق', lemma: 'سوق' }], required: false },
      ],
      min_terms: 2,
      distance: 'words',
      window: 50,
      ordered: false,
      sort: 'earliest',
      source: [
        { id: 7, part_index: 0, page_id: 1, from: 98, to: 101 },
        { id: 7, part_index: 0, page_id: 2, from: 0, to: 2 },
      ],
    });
    expect(spansOf(source)).toHaveLength(2);
  });

  it('names a term with nothing ticked', () => {
    const form = choose([0, 1], [4, 5]);
    const off = (v: { value: string }) => ({ ...v, on: false });
    const { surface, lemma, root } = form.terms[1].base;
    form.terms[1] = { ...form.terms[1], base: { surface: off(surface), lemma: off(lemma), root: off(root) } };
    expect(whyNotReady(form)).toEqual({ reason: 'emptyTerm', index: 1 });
  });

  it('is out of date when what is searched changes, and not when nothing of it does', () => {
    const form = choose([0, 1], [4, 5]);
    const before = signature(form, [3, 1]);
    expect(signature({ ...form, ordered: true }, [3, 1])).not.toBe(before);
    expect(signature(form, [1])).not.toBe(before);
    expect(signature({ ...form }, [1, 3])).toBe(before);
    // An unticked row is not searched, whatever is in it.
    const base = { ...form.terms[0].base, root: { value: 'ذ.ه.ب', on: false } };
    expect(signature({ ...form, terms: [{ ...form.terms[0], base }, form.terms[1]] }, [3, 1])).toBe(before);
  });
});

describe('the line that reads the query out', () => {
  it('joins all the terms with AND', () => {
    expect(plainText(describeForReading(choose([0, 1], [4, 5]), t))).toBe('(surface خرج OR lemma خرج) AND (surface السوق OR lemma سوق); within 50 words');
  });

  it('says how many are needed, which are required, synonyms and order', () => {
    const form = { ...choose([0, 1], [1, 3], [4, 5]), minTerms: 2, ordered: true, words: 30 };
    const synonym = emptyForm();
    synonym.surface.value = 'ذهب';
    form.terms[0] = { ...form.terms[0], synonyms: [synonym], required: true };
    expect(plainText(describeForReading(form, t))).toBe(
      'at least 2 of 3: Term 1 (surface خرج OR lemma خرج OR [surface ذهب]) (required), ' +
        'Phrase 1 (surface رسول الله OR lemma رسول الله), Term 2 (surface السوق OR lemma سوق); within 30 words, in this order'
    );
  });
});

describe('the history', () => {
  it('brings a form back as it was, and knows the same search twice', () => {
    const form = { ...choose([0, 1], [4, 5]), distance: 'page' as const };
    const data = JSON.parse(JSON.stringify(storedForm(form)));
    const back = restoreForm(data)!;
    expect(signature(back, [])).toBe(signature(form, []));
    expect(back.id).not.toBe(form.id);
    expect(JSON.stringify(storedForm(back))).toBe(JSON.stringify(storedForm(form)));
    // A root saved with its periods comes back without them.
    data.terms[0].base.root.value = 'خ.ر.ج';
    expect(restoreForm(data)!.terms[0].base.root.value).toBe('خرج');
    expect(restoreForm({ type: 'boolean' })).toBeNull();
    expect(restoreForm(null)).toBeNull();
  });
});
