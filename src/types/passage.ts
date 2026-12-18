import type { SearchResult } from './index';

/**
 * The Variants search: a passage marked in the reader, terms made of some of
 * its words, and the places elsewhere that hold them close together. The
 * engine calls it a passage search (`engine/src/search/passages.rs`).
 */

export type WordField = 'surface' | 'lemma' | 'root';
export const WORD_FIELDS: readonly WordField[] = ['surface', 'lemma', 'root'];

// ------------------------------------------------------------- the form

/** A word of the highlighted passage, as the corpus stores it. */
export interface PassageWord {
  surface: string;
  lemma: string | null;
  root: string | null;
  part_index: number;
  page_id: number;
  /** Its index on that page. */
  token: number;
}

/** The highlighted passage: consecutive words of one text, over as many pages as it covers. */
export interface PassageSource {
  bookId: number;
  words: PassageWord[];
}

export interface FormRow {
  value: string;
  on: boolean;
}

/** One way a term may be written: its ticked rows joined with OR. */
export type WordForm = Record<WordField, FormRow>;

export interface VariantTerm {
  id: number;
  /** The words of the passage it was made of, `[from, to)`; more than one is a phrase. */
  from: number;
  to: number;
  base: WordForm;
  /** At most `MAX_SYNONYMS`. */
  synonyms: WordForm[];
  required: boolean;
}

export type PassageDistance = 'words' | 'page';
export type PassageSort = 'best' | 'earliest';

export interface VariantsForm {
  /** One per highlighted passage: searches of the same one share a tab. */
  id: string;
  source: PassageSource;
  /** In the order of the passage. */
  terms: VariantTerm[];
  /** How many terms a place needs; null for all of them. */
  minTerms: number | null;
  distance: PassageDistance;
  /** All the matched words must be within this many. */
  words: number;
  ordered: boolean;
  sort: PassageSort;
}

// -------------------------------------------------------------- requests

export interface PassageSpan {
  id: number;
  part_index: number;
  page_id: number;
  from: number;
  to: number;
}

export interface PassageQuery {
  terms: { forms: Partial<Record<WordField, string>>[]; required: boolean }[];
  min_terms: number;
  distance: PassageDistance;
  window: number;
  ordered: boolean;
  sort: PassageSort;
  source: PassageSpan[];
}

// --------------------------------------------------------------- answers

/** A piece of a hit's text, with the matched words in it and the term each answers to. */
export interface PassageFragment {
  part_index: number;
  page_id: number;
  start_token: number;
  text: string;
  words: number[];
  terms: number[];
}

export interface PassageHit extends SearchResult {
  terms_matched: number;
  /** Places in this book, this one included. */
  places_in_book: number;
  fragments: PassageFragment[];
}

export interface PassageResults {
  results: PassageHit[];
  /** Rows there are to page through: one a book. */
  total_rows: number;
  total_places: number;
  total_books: number;
  terms_total: number;
  window: number;
  was_capped: boolean;
  elapsed_ms: number;
}

export interface PassagePageMatches {
  indices: number[];
  terms: number[];
  continues_prev: boolean;
  continues_next: boolean;
}

export interface FormCheck {
  cleaned: string;
  words: { value: string; pages: number; exact: boolean }[];
  completions: { value: string; pages: number }[];
  elapsed_us: number;
}

export interface FilledForm {
  surface: string | null;
  lemma: string | null;
  root: string | null;
}

// -------------------------------------------------------------- in a tab

/** A variants search as a tab keeps it. */
export interface PassageTab {
  /** The form as it was when Search was pressed. */
  form: VariantsForm;
  query: PassageQuery;
  bookIds: number[];
  results: PassageResults | null;
  /** The places of books whose rows are opened out, by book. */
  places: Record<number, PassageHit[]>;
  /** The result the reader was last given (`hitKey`). */
  openedKey: string | null;
}
