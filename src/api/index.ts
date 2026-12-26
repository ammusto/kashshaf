/**
 * API Abstraction Layer
 *
 * This module provides a unified interface for accessing Kashshaf data
 * that works in both online and offline modes.
 */

import type {
  SearchMode,
  SearchFilters,
  SearchResults,
  BookMetadata,
  SearchResult,
  Token,
  EngineCapabilities,
  WalkStatus,

  PageEntry,
  TocNode,
} from '../types';
import type { NameSearchForm } from './tauri';
import type { BookPerson, BookTagDetail, Person, SourcedTag, TagCatalogData } from '@kashshaf/shared';
import type { ProximitySearchQuery } from '../types/search';
import type { FilledForm, FormCheck, PassagePageMatches, PassageQuery, PassageResults, WordField } from '../types/passage';

/**
 * Operating mode for the application
 */
export type OperatingMode = 'online' | 'offline' | 'pending';

/**
 * Search term with query and mode
 */
/** What `getPageBundle` should include besides the page. */
export interface PageBundleRequest {
  tokens: boolean;
  /** The running search's terms, for the highlights; none when no search runs. */
  terms?: SearchTerm[];
  /**
   * A name search's *displayed* patterns instead of terms (`اب* منصور`, no
   * proclitics): the server expands them with the search's own rule, so the
   * request stays short and the highlights are the search's.
   */
  namePatterns?: string[];
  /** A proximity search's page-level terms, highlighted apart from the chain. */
  pageTerms?: SearchTerm[];
  /** A variants search, whose places on the page are highlighted. */
  passage?: { query: PassageQuery; bookIds: number[] };
}

export interface PageBundle {
  page: SearchResult;
  tokens: Token[];
  /** Token indices to highlight, or null when nothing was asked for. */
  matches: number[] | null;
  /** A match runs in from the page before / out onto the page after (corpus 4.3.0). */
  continues_prev: boolean;
  continues_next: boolean;
  /** The page-level terms' positions, when `pageTerms` were asked for. */
  and_matches?: number[] | null;
}

export interface SearchTerm {
  query: string;
  mode: SearchMode;
  /** Surface mode: the first word also matches with a proclitic (و ف ب ل ك); the engine expands it inside this term's slot. */
  clitics?: boolean;
  /**
   * Lemma and root mode: how far into the readings that tied in the tagger
   * the term reaches (corpus 5.0.0). Absent = the stored reading only.
   */
  readings?: 'stored' | 'likely' | 'every';
}

/**
 * Combined search query with AND/OR logic
 */
export interface CombinedSearchInput {
  id: number;
  query: string;
  mode: SearchMode;
  cliticToggle: boolean;
  /** Lemma and root mode: how far into tied readings the term reaches. Absent = the stored reading. */
  readings?: 'stored' | 'likely' | 'every';
}

export interface CombinedSearchQuery {
  andInputs: CombinedSearchInput[];
  orInputs: CombinedSearchInput[];
}

/**
 * Distribution of surface forms that match a lemma or root query.
 * Returned by SearchAPI.getVariants.
 */
export interface Variant {
  surface_tuple: string[];
  freq: number;
}

export interface VariantsResponse {
  variants: Variant[];
  total_hits: number;
  scanned_hits: number;
  was_sampled: boolean;
  elapsed_ms: number;
}

/**
 * Unified Search API interface
 * Both offline (Tauri) and online (HTTP) implementations use this interface
 */
export interface SearchAPI {
  // Search operations
  search(
    query: string,
    mode: SearchMode,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults>;

  combinedSearch(
    combined: CombinedSearchQuery,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults>;

  /** Distribution of surface forms matching a lemma/root query. Errors on surface mode. */
  getVariants(
    query: string,
    mode: SearchMode,
    filters: SearchFilters,
  ): Promise<VariantsResponse>;

  /**
   * Variants search: places that hold several terms close together. One row
   * a book, its best place; or, given `book`, a row for each place in it.
   */
  passageSearch(
    query: PassageQuery,
    filters: SearchFilters,
    book: number | null,
    limit: number,
    offset: number
  ): Promise<PassageResults>;

  /** The matched words of a variants search's places on a page. */
  passagePageMatches(
    query: PassageQuery,
    filters: SearchFilters,
    id: number,
    partIndex: number,
    pageId: number
  ): Promise<PassagePageMatches>;

  /** Whether the corpus has a typed form, on how many pages, and what it may be the start of. Never a search. */
  checkWordForm(field: WordField, value: string, complete: boolean): Promise<FormCheck>;

  /** The other rows of a typed form: the word's commonest reading. */
  fillWordForm(field: WordField, value: string): Promise<FilledForm>;

  proximitySearch(
    query: ProximitySearchQuery,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults>;

  nameSearch(
    forms: NameSearchForm[],
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults>;

  wildcardSearch(
    query: string,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults>;

  // Page operations
  getPage(
    id: number,
    partIndex: number,
    pageId: number
  ): Promise<SearchResult | null>;

  getPageByLabel(
    id: number,
    partLabel: string,
    pageNumber: string
  ): Promise<SearchResult | null>;

  /**
   * Every page of one book in reading order, with its printed labels: the
   * spine the reader scrolls through. One call per book, not per page —
   * `page_id + 1` is not the next page in the 45 books whose page ids
   * restart per part.
   */
  listBookPages(id: number): Promise<PageEntry[]>;

  /**
   * The book's table of contents, or `null` when this source cannot serve
   * one: a corpus without `toc.db` (before 4.2.0), or a server without the
   * route (before 0.5.2). A book with no headings is `[]`.
   */
  getBookToc(id: number): Promise<TocNode[] | null>;

  getPageTokens(
    id: number,
    partIndex: number,
    pageId: number
  ): Promise<Token[]>;

  /**
   * A page, its tokens and its highlights in one call: what the reader
   * fetches for every page it shows. Online this is one request (`/page`
   * with `include=tokens` and the terms); on the desktop, three local
   * calls. `null` when there is no such page.
   */
  getPageBundle(
    id: number,
    partIndex: number,
    pageId: number,
    request: PageBundleRequest
  ): Promise<PageBundle | null>;

  /**
   * A page, its tokens and its highlights in one call: what the reader
   * fetches for every page it shows. Online this is one request (`/page`
   * with `include=tokens` and the terms); on the desktop, three local
   * calls. `null` when there is no such page.
   */
  getPageBundle(
    id: number,
    partIndex: number,
    pageId: number,
    request: PageBundleRequest
  ): Promise<PageBundle | null>;

  getMatchPositions(
    id: number,
    partIndex: number,
    pageId: number,
    query: string,
    mode: SearchMode
  ): Promise<number[]>;

  getMatchPositionsCombined(
    id: number,
    partIndex: number,
    pageId: number,
    terms: SearchTerm[]
  ): Promise<number[]>;

  /**
   * `expand`: the patterns are the displayed ones and the server expands
   * them (the app's case); off, they are sent as they are.
   */
  getNameMatchPositions(
    id: number,
    partIndex: number,
    pageId: number,
    patterns: string[],
    expand?: boolean
  ): Promise<number[]>;

  /** Wildcard grammar, exact-counts state and walk cap of the engine behind this API. */
  getCapabilities(): Promise<EngineCapabilities>;

  /** Progress of a walk-backed search; null once the walk has left the cache. */
  getWalkStatus(key: string): Promise<WalkStatus | null>;

  // Metadata operations
  /**
   * The catalogue. Online: the light rows (id, title, author_id, death_ah,
   * genre_id, page_count, token_count, parts) for in-corpus books. Offline:
   * full rows from metadata.db, a superset.
   */
  getAllBooks(): Promise<BookMetadata[]>;
  /** One book's full row, or null if the corpus has no such book. */
  getBook(id: number): Promise<BookMetadata | null>;
  /** The export's columns beyond the catalogue, for many books in one call. */
  getExportFields(ids: number[]): Promise<BookExportFields[]>;
  getAuthors(): Promise<[number, string][]>;
  getGenres(): Promise<[number, string][]>;
  /**
   * The persons of the corpus (5.0.0) and, where the book rows do not carry
   * their person ids themselves (the desktop), the links between the two.
   * Both empty for a corpus from before persons.
   */
  getPersons?(): Promise<PersonsData>;
  /**
   * The tag vocabulary, every book's effective tags and the works books are
   * built on, loaded once beside the books. Empty (no `tags`) for a corpus
   * or a server without tags: the app then keeps its genre filter.
   */
  getTagCatalog?(): Promise<TagCatalogData>;
  /** One book's tags with their origin and evidence, for its detail view. */
  getBookTagDetail?(bookId: number): Promise<BookTagDetail>;
  /** One person's affiliation and region with their evidence. */
  getPersonTags?(personId: number): Promise<SourcedTag[]>;
}

export interface PersonsData {
  persons: Person[];
  links: BookPerson[];
}

/** What `getExportFields` returns per book. */
export interface BookExportFields {
  id: number;
  citation_json?: string | null;
  paginated?: boolean | null;
  corpus?: string | null;
  original_id?: string | null;
}

// Re-export for convenience
export type { NameSearchForm };
