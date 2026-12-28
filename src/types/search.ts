import type { SearchFilters, SearchResults } from './index';
import type { NameFormData } from '../utils/namePatterns';
import type { PassageQuery, PassageTab } from './passage';

// Search context stored per tab for load-more and export
export interface SearchContext {
  type: 'combined' | 'proximity' | 'name' | 'wildcard' | 'passage';
  combinedQuery?: CombinedSearchQuery;
  proximityQuery?: ProximitySearchQuery;
  namePatterns?: string[][];
  /** The name forms the patterns came from: what a result is read against. */
  nameForms?: NameFormData[];
  /** The texts a name search with a death year was limited to: its own filters, for every later page of it. */
  nameFilters?: SearchFilters;
  displayPatterns?: string[][];
  wildcardQuery?: string;
  /** A variants search, with the texts it was limited to (none for all). */
  passageQuery?: PassageQuery;
  passageBookIds?: number[];
}

/** Highlights a search returned for one page, with that page's coordinates. */
export interface ClickedMatches {
  part_index: number;
  page_id: number;
  indices: number[];
}

/**
 * Where the reader is in this tab: the page in view, as the header and the
 * citation describe it. The page's text and tokens are not here — the reader
 * holds a window of pages of its own (`usePageStack`), and a tab that keeps
 * bodies would hold a copy of every page its user ever scrolled past.
 */
export interface PageData {
  bookId: number;
  /** `part_label:page_number` of the page in view. */
  meta: string;
}

// Complete state for a single search tab
export interface SearchTab {
  id: string;
  label: string;
  fullQuery: string;
  tabType: AppSearchMode;

  // Results state
  searchResults: SearchResults | null;
  loading: boolean;
  loadingMore: boolean;
  errorMessage: string;

  // Reader state
  currentPage: PageData | null;
  /** The clicked result's own highlights, and the page they belong to. The
   *  reader looks every other page up as it scrolls into view. */
  clickedMatches: ClickedMatches | null;
  currentBookId: number | null;
  currentPartIndex: number;
  currentPageId: number;

  // Search context for load-more/export
  searchContext: SearchContext;

  /** Set on a tab opened to read a text (Browse Texts → Open Text): the book it was opened for. It has no search. */
  textBookId?: number;

  /** Set on a variants search's tab: its form, its results and which is open. */
  passage?: PassageTab;
}

// App-level search mode
export type AppSearchMode = 'terms' | 'names' | 'variants';

// Re-export types used by SearchContext
export interface CombinedSearchQuery {
  andInputs: SearchInput[];
  orInputs: SearchInput[];
}

export type SearchInputMode = 'surface' | 'lemma' | 'root';

export interface SearchInput {
  id: number;
  query: string;
  mode: SearchInputMode;
  cliticToggle: boolean;
  /** Lemma and root mode: how far into tied readings the term reaches. Absent = the stored reading. */
  readings?: 'stored' | 'likely' | 'every';
}

export type ProximityTermMode = 'surface' | 'lemma' | 'root';

export interface ProximityTerm {
  query: string;
  mode: ProximityTermMode;
  /** Lemma and root: how far into tied readings the term reaches. Absent = the stored reading. */
  readings?: 'stored' | 'likely' | 'every';
}

/**
 * The level a term sends: only for a lemma or root term that asks for more
 * than the stored reading, so the default request is the one it always was.
 */
export function readingsToSend(mode: string, readings: ProximityTerm['readings']): { readings?: 'likely' | 'every' } {
  return mode !== 'surface' && (readings === 'likely' || readings === 'every') ? { readings } : {};
}

/** A chain of up to three terms may be searched for, and up to two page terms asked of every hit. */
export const PROXIMITY_MAX_TERMS = 3;
export const PROXIMITY_MAX_PAGE_TERMS = 2;

/**
 * A proximity search: a chain of two or three terms, each within
 * `distances[i]` tokens of the next, in the written order when `ordered`,
 * on a page that also carries every one of `pageTerms`, anywhere.
 * Stored queries from before 0.7.0 are the two-term form; see
 * `normalizeProximityQuery`.
 */
export interface ProximitySearchQuery {
  terms: ProximityTerm[];
  distances: number[];
  ordered: boolean;
  pageTerms: ProximityTerm[];
}
