import { invoke } from '@tauri-apps/api/core';
import type { FilledForm, FormCheck, PassagePageMatches, PassageQuery, PassageResults, WordField } from '../types/passage';
import type { PageBundle, PageBundleRequest, SearchTerm, BookExportFields } from './index';
import type { BookPerson, BookTagDetail, Person, SourcedTag, TagCatalogData } from '@kashshaf/shared';
import type { ProximitySearchQuery, ProximityTerm } from '../types/search';
import { readingsToSend } from '../types/search';
import type {
  SearchMode,
  SearchFilters,
  SearchResults,
  BookMetadata,
  SearchResult,
  Token,
  AppStats,
  PageWithMatches,
  SearchHistoryEntry,
  SavedSearchEntry,
  AppUpdateStatus,
  CorpusStatus,
  EngineCapabilities,
  WalkStatus,
  DataDirInfo,

  PageEntry,
  TocNode,
} from '../types';
import { stripPunctuation } from '@kashshaf/shared';
import { buildCombinedRequest } from '../utils/combinedRequest';

export async function search(
  query: string,
  mode?: SearchMode,
  filters?: SearchFilters,
  limit?: number,
  offset?: number
): Promise<SearchResults> {
  const sanitizedQuery = stripPunctuation(query);
  return invoke('search', { query: sanitizedQuery, mode, filters, limit, offset });
}

export async function getVariants(
  query: string,
  mode: SearchMode,
  filters: SearchFilters,
): Promise<import('./index').VariantsResponse> {
  const sanitizedQuery = stripPunctuation(query);
  return invoke('get_variants', { query: sanitizedQuery, mode, filters });
}

export async function getPage(
  id: number,
  partIndex: number,
  pageId: number
): Promise<SearchResult | null> {
  return invoke('get_page', { id, partIndex, pageId });
}

/** The book's table of contents, or null without a toc.db (`get_book_toc`). */
export async function getBookToc(id: number): Promise<TocNode[] | null> {
  return invoke('get_book_toc', { id });
}

/**
 * The page, its tokens and its highlights: three local calls, since the
 * desktop pays nothing per call. One shape with the online client's single
 * request, so the reader does not know which it is on.
 */
export async function getPageBundle(
  id: number,
  partIndex: number,
  pageId: number,
  request: PageBundleRequest
): Promise<PageBundle | null> {
  const page = await getPage(id, partIndex, pageId);
  if (!page) return null;
  const [tokens, matches, andMatches] = await Promise.all([
    request.tokens ? getPageTokens(id, partIndex, pageId) : Promise.resolve([] as Token[]),
    request.passage
      ? getPassagePageMatches(request.passage.query, { book_ids: request.passage.bookIds }, id, partIndex, pageId)
      : request.namePatterns && request.namePatterns.length > 0
      ? getNameMatchPositions(id, partIndex, pageId, request.namePatterns, true).then((indices) => ({ indices, continues_prev: false, continues_next: false }))
      : request.terms && request.terms.length > 0
        ? getPageMatches(id, partIndex, pageId, request.terms)
        : Promise.resolve(null),
    request.pageTerms && request.pageTerms.length > 0
      ? getMatchPositionsCombined(id, partIndex, pageId, request.pageTerms)
      : Promise.resolve(null),
  ]);
  return {
    page,
    tokens,
    matches: matches?.indices ?? null,
    continues_prev: matches?.continues_prev ?? false,
    continues_next: matches?.continues_next ?? false,
    and_matches: andMatches,
  };
}

/** A page's highlights with whether a match runs off either edge (`get_page_matches`). */
export async function getPageMatches(
  id: number,
  partIndex: number,
  pageId: number,
  terms: SearchTerm[]
): Promise<{ indices: number[]; continues_prev: boolean; continues_next: boolean }> {
  return invoke('get_page_matches', { id, partIndex, pageId, terms });
}

/** The book's page spine in reading order (`list_book_pages`). */
export async function listBookPages(id: number): Promise<PageEntry[]> {
  return invoke('list_book_pages', { id });
}

export async function getPageByLabel(
  id: number,
  partLabel: string,
  pageNumber: string
): Promise<SearchResult | null> {
  return invoke('get_page_by_label', { id, partLabel, pageNumber });
}

/** Load all book metadata at once - for caching in frontend */
export async function getAllBooks(): Promise<BookMetadata[]> {
  return invoke('get_all_books');
}

export async function listBooks(
  genreId?: number,
  corpus?: string,
  centuryAh?: number,
  limit?: number,
  offset?: number
): Promise<BookMetadata[]> {
  return invoke('list_books', { genreId, corpus, centuryAh, limit, offset });
}

export async function getBook(id: number): Promise<BookMetadata | null> {
  return invoke('get_book', { id });
}

/** The export's columns beyond the catalogue, for many books at once. */
export async function getCitations(ids: number[]): Promise<BookExportFields[]> {
  return invoke('get_citations', { ids });
}

export interface ListBooksFilteredParams {
  deathAhMin?: number;
  deathAhMax?: number;
  genreIds?: number[];
  limit?: number;
  offset?: number;
}

export async function listBooksFiltered(params: ListBooksFilteredParams = {}): Promise<BookMetadata[]> {
  return invoke('list_books_filtered', { ...params });
}

/** Search authors by name. Returns [author_id, author_name, earliest_death_ah, book_count] */
export async function searchAuthors(query: string): Promise<[number, string, number, number][]> {
  return invoke('search_authors', { query });
}

/** Get all genres. Returns [genre_id, genre_name] */
export async function getGenres(): Promise<[number, string][]> {
  return invoke('get_genres');
}

/** Get all authors. Returns [author_id, author_name] */
export async function getAuthors(): Promise<[number, string][]> {
  return invoke('get_authors');
}

/** The persons who have a book in the corpus (5.0.0); empty before it. */
export async function getPersons(): Promise<Person[]> {
  return invoke('get_persons');
}

/** Who wrote each book and whose work it is built on (5.0.0); empty before it. */
export async function getBookPersons(): Promise<BookPerson[]> {
  return invoke('get_book_persons');
}

/** The tag vocabulary, each book's effective tags and the base works; all empty without tags. */
export async function getTagCatalog(): Promise<TagCatalogData> {
  return invoke('get_tag_catalog');
}

/** One book's tags with their origin and evidence. */
export async function getBookTagDetail(bookId: number): Promise<BookTagDetail> {
  return invoke('get_book_tag_detail', { bookId });
}

/** One person's affiliation and region with their evidence. */
export async function getPersonTags(personId: number): Promise<SourcedTag[]> {
  return invoke('get_person_tags', { personId });
}

export async function getCenturies(): Promise<[number, number][]> {
  return invoke('get_centuries');
}

export async function getStats(): Promise<AppStats> {
  return invoke('get_stats');
}

export async function proximitySearch(
  query: ProximitySearchQuery,
  filters?: SearchFilters,
  limit?: number,
  offset?: number
): Promise<SearchResults> {
  const clean = (t: ProximityTerm) => ({ query: stripPunctuation(t.query), mode: t.mode, ...readingsToSend(t.mode, t.readings) });
  return invoke('proximity_search', {
    terms: query.terms.map(clean),
    distances: query.distances,
    ordered: query.ordered,
    andTerms: query.pageTerms.map(clean),
    filters,
    limit,
    offset,
  });
}

export async function passageSearch(
  query: PassageQuery,
  filters: SearchFilters,
  book: number | null,
  limit: number,
  offset: number
): Promise<PassageResults> {
  return invoke('passage_search', { query, filters, book, limit, offset });
}

export async function getPassagePageMatches(
  query: PassageQuery,
  filters: SearchFilters,
  id: number,
  partIndex: number,
  pageId: number
): Promise<PassagePageMatches> {
  return invoke('get_passage_page_matches', { query, filters, id, partIndex, pageId });
}

export async function checkWordForm(field: WordField, value: string, complete: boolean): Promise<FormCheck> {
  return invoke('check_word_form', { field, value, complete });
}

export async function fillWordForm(field: WordField, value: string): Promise<FilledForm> {
  return invoke('fill_word_form', { field, value });
}

export async function getPageTokens(
  id: number,
  partIndex: number,
  pageId: number
): Promise<Token[]> {
  // part_index is required: page_id is not unique within a book (45 books
  // restart page numbering per part).
  return invoke('get_page_tokens', { id, partIndex, pageId });
}

export async function getTokenAt(
  id: number,
  partIndex: number,
  pageId: number,
  idx: number
): Promise<Token | null> {
  return invoke('get_token_at', { id, partIndex, pageId, idx });
}

export async function getCacheStats(): Promise<[number, number]> {
  return invoke('get_cache_stats');
}

export async function clearTokenCache(): Promise<void> {
  return invoke('clear_token_cache');
}

export async function getMatchPositions(
  id: number,
  partIndex: number,
  pageId: number,
  query: string,
  mode: SearchMode
): Promise<number[]> {
  return invoke('get_match_positions', { id, partIndex, pageId, query, mode });
}

export interface SearchTermForPositions {
  query: string;
  mode: SearchMode;
}

export async function getMatchPositionsCombined(
  id: number,
  partIndex: number,
  pageId: number,
  terms: SearchTermForPositions[]
): Promise<number[]> {
  return invoke('get_match_positions_combined', { id, partIndex, pageId, terms });
}

export async function getPageWithMatches(
  id: number,
  partIndex: number,
  pageId: number,
  query: string,
  mode: SearchMode
): Promise<PageWithMatches | null> {
  return invoke('get_page_with_matches', { id, partIndex, pageId, query, mode });
}

export interface SearchInput {
  id: number;
  query: string;
  mode: SearchMode;
  cliticToggle: boolean;
  /** Lemma and root mode: how far into tied readings the term reaches. Absent = the stored reading. */
  readings?: 'stored' | 'likely' | 'every';
}

export interface CombinedSearchQuery {
  andInputs: SearchInput[];
  orInputs: SearchInput[];
}


export async function combinedSearch(
  combined: CombinedSearchQuery,
  filters: SearchFilters,
  limit: number,
  offset: number
): Promise<SearchResults> {
  const { and_terms: andTerms, or_terms: orTerms } = buildCombinedRequest(combined);
  return invoke('combined_search', { andTerms, orTerms, filters, limit, offset });
}

/**
 * Name search - search for Arabic personal names using pattern matching
 */
export interface NameSearchForm {
  /** The form's patterns: the displayed ones when `expand` is set, else the expanded list. */
  patterns: string[];
  /** Expand on the server (kunya forms, proclitics) with the search's own rule. */
  expand?: boolean;
}

export async function nameSearch(
  forms: NameSearchForm[],
  filters: SearchFilters,
  limit: number,
  offset: number
): Promise<SearchResults> {
  return invoke('name_search', { forms, filters, limit, offset });
}

/**
 * Get token positions that match any of the given patterns on a specific page
 * Used for highlighting name search results
 */
export async function getNameMatchPositions(
  id: number,
  partIndex: number,
  pageId: number,
  patterns: string[],
  expand = false
): Promise<number[]> {
  return invoke('get_name_match_positions', { id, partIndex, pageId, patterns, expand });
}

/**
 * Wildcard search - search for Arabic text with * wildcards
 * Only works in Surface mode
 * Rules:
 * - One * per search input
 * - * cannot be at start of word
 * - Internal * requires 2+ chars before it
 */
export async function wildcardSearch(
  query: string,
  filters: SearchFilters,
  limit: number,
  offset: number
): Promise<SearchResults> {
  const sanitizedQuery = stripPunctuation(query);
  return invoke('wildcard_search', { query: sanitizedQuery, filters, limit, offset });
}

/** The native menu's labels, in the interface language (the menu is drawn by the OS, not the page). */
export interface AppMenuLabels {
  settings: string;
  check_for_updates: string;
  delete_local_data: string;
  about: string;
  quit: string;
}

/**
 * Show the app menu popup at a specific position
 * @param x - X coordinate relative to window's top-left corner (physical pixels)
 * @param y - Y coordinate relative to window's top-left corner (physical pixels)
 */
export async function showAppMenu(x: number, y: number, labels?: AppMenuLabels): Promise<string> {
  return invoke('show_app_menu', { x, y, labels });
}

// ============ Search History ============

/**
 * Add a search to history (auto-saved; the last 100 are kept, and the last 100 Variants searches)
 */
export async function addToHistory(
  searchType: string,
  queryData: string,
  displayLabel: string,
  bookFilterCount: number,
  bookIds: string | null
): Promise<number> {
  return invoke('add_to_history', { searchType, queryData, displayLabel, bookFilterCount, bookIds });
}

/**
 * Get search history, ordered by created_at DESC
 */
export async function getSearchHistory(limit?: number, searchType?: string): Promise<SearchHistoryEntry[]> {
  return invoke('get_search_history', { limit, searchType });
}

/**
 * Clear all search history
 */
export async function clearHistory(): Promise<void> {
  return invoke('clear_history');
}

// ============ Saved Searches ============

/**
 * Save a search (user explicitly saved, prevents duplicates)
 */
export async function saveSearch(
  historyId: number | null,
  searchType: string,
  queryData: string,
  displayLabel: string,
  bookFilterCount: number,
  bookIds: string | null
): Promise<number> {
  return invoke('save_search', { historyId, searchType, queryData, displayLabel, bookFilterCount, bookIds });
}

/**
 * Remove a saved search by ID
 */
export async function unsaveSearch(id: number): Promise<void> {
  return invoke('unsave_search', { id });
}

/**
 * Remove a saved search by query_data
 */
export async function unsaveSearchByQuery(queryData: string): Promise<void> {
  return invoke('unsave_search_by_query', { queryData });
}

/**
 * Check if a search is saved
 */
export async function isSearchSaved(queryData: string): Promise<boolean> {
  return invoke('is_search_saved', { queryData });
}

/**
 * Get saved searches, ordered by created_at DESC
 */
export async function getSavedSearches(limit?: number): Promise<SavedSearchEntry[]> {
  return invoke('get_saved_searches', { limit });
}

// ============ App Settings ============

/**
 * Get an app setting by key
 */
export async function getAppSetting(key: string): Promise<string | null> {
  return invoke('get_app_setting', { key });
}

/**
 * Set an app setting
 */
export async function setAppSetting(key: string, value: string): Promise<void> {
  return invoke('set_app_setting', { key, value });
}

// ============ App Update ============

/**
 * Check for app updates
 */
export async function checkAppUpdate(): Promise<AppUpdateStatus> {
  return invoke('check_app_update');
}

// ============ Corpus Download API ============

/**
 * Check corpus status - whether data is ready, update available, etc.
 */
export async function checkCorpusStatus(): Promise<CorpusStatus> {
  return invoke('check_corpus_status');
}

/**
 * Start corpus download - emits "download-progress" events
 * @param skipVerify - If true, skip SHA256 hash verification (faster but less safe)
 */
export async function startCorpusDownload(skipVerify: boolean = false): Promise<void> {
  return invoke('start_corpus_download', { skipVerify });
}

/**
 * Cancel ongoing corpus download
 */
export async function cancelCorpusDownload(): Promise<void> {
  return invoke('cancel_corpus_download');
}

/**
 * Get the application data directory path
 */
/**
 * Resolved corpus directory, its writability and the free space on its
 * volume; pass the pending download size to get `enough_space`.
 */
/** The operating system and its version, as the desktop knows it. */
export async function getOsInfo(): Promise<string> {
  return invoke('get_os_info');
}

export async function getDataDirectoryInfo(requiredBytes?: number): Promise<DataDirInfo> {
  return invoke('get_data_directory_info', { requiredBytes: requiredBytes ?? null });
}

/** Open the corpus directory in the system file manager. */
export async function openDataDirectory(): Promise<void> {
  return invoke('open_data_directory');
}

export async function getDataDirectory(): Promise<string> {
  return invoke('get_data_directory');
}

/** What an MCP client is told to run to reach the MCP server installed with the app. */
export interface McpSetup {
  os: 'windows' | 'macos' | 'linux';
  /** Absent when there is nothing stable to point at; `problem` says why. */
  command: string | null;
  args: string[];
  problem: 'missing' | 'translocated' | null;
}

export async function getMcpSetup(): Promise<McpSetup> {
  return invoke('get_mcp_setup');
}

/**
 * Archive old corpus before update
 */
export async function archiveOldCorpus(version: string): Promise<string> {
  return invoke('archive_old_corpus', { version });
}

/**
 * Reload AppState after download completes
 */
export async function reloadAppState(): Promise<boolean> {
  return invoke('reload_app_state');
}

// ============ Engine capabilities / exact counts ============

/** Wildcard grammar, exact-counts state and walk cap of the open index. */
export async function getCapabilities(): Promise<EngineCapabilities> {
  return invoke('get_capabilities');
}

/**
 * Turn "Exact counts" on or off for the running engine (no restart) and
 * persist it in user_settings.exact_counts.
 */
export async function setExactCounts(enabled: boolean): Promise<EngineCapabilities> {
  return invoke('set_exact_counts', { enabled });
}

/** Progress of a walk-backed search (SearchResults.walk_key). */
export async function getWalkStatus(key: string): Promise<WalkStatus | null> {
  return invoke('get_walk_status', { key });
}

// ============ User Settings API ============

/**
 * Get a user setting by key
 * Can be called before corpus is downloaded
 */
export async function getUserSetting(key: string): Promise<string | null> {
  return invoke('get_user_setting', { key });
}

/**
 * Set a user setting
 * Can be called before corpus is downloaded
 */
export async function setUserSetting(key: string, value: string): Promise<void> {
  return invoke('set_user_setting', { key, value });
}

/**
 * Check if corpus files exist (tantivy_index + corpus.db)
 */
export async function corpusExists(): Promise<boolean> {
  return invoke('corpus_exists');
}

/**
 * Delete local corpus data (corpus.db, tantivy_index, manifest.local.json)
 * Preserves settings.db (search history, saved searches, user preferences)
 * Returns the number of items deleted
 */
export async function deleteLocalData(): Promise<number> {
  return invoke('delete_local_data');
}

// ============ Announcements API ============

/**
 * Announcements manifest returned from Tauri command
 * Note: The 'type' field is renamed to 'announcement_type' in Rust for serde
 */
interface TauriAnnouncementsManifest {
  schema_version: number;
  announcements: TauriAnnouncement[];
  archived?: TauriAnnouncement[];
}

interface TauriAnnouncement {
  id: string;
  title: string;
  body: string;
  body_format: string;
  announcement_type: string; // Renamed from 'type' in Rust
  priority: string;
  target: string;
  min_app_version: string | null;
  max_app_version: string | null;
  starts_at: string;
  expires_at: string | null;
  dismissible: boolean;
  show_once: boolean;
  action: { label: string; url: string } | null;
  translations?: Record<string, { title?: string | null; body?: string | null; action_label?: string | null }> | null;
}

/**
 * Fetch announcements from CDN via Tauri (uses reqwest, no CORS)
 * Returns the manifest with announcements array
 */
export async function fetchAnnouncements(): Promise<TauriAnnouncementsManifest> {
  return invoke('fetch_announcements');
}

// ============ Collections API ============

import type { Collection } from '../types/collections';

/**
 * Create a new collection
 */
export async function createCollection(
  name: string,
  bookIds: number[],
  description?: string
): Promise<Collection> {
  return invoke('create_collection', { name, bookIds, description });
}

/**
 * Get all collections
 */
export async function getCollections(): Promise<Collection[]> {
  return invoke('get_collections');
}

/**
 * Update collection's book IDs
 */
export async function updateCollectionBooks(id: number, bookIds: number[]): Promise<void> {
  return invoke('update_collection_books', { id, bookIds });
}

/**
 * Update collection's description
 */
export async function updateCollectionDescription(id: number, description: string | null): Promise<void> {
  return invoke('update_collection_description', { id, description });
}

/**
 * Rename a collection
 */
export async function renameCollection(id: number, name: string): Promise<void> {
  return invoke('rename_collection', { id, name });
}

/**
 * Delete a collection
 */
export async function deleteCollection(id: number): Promise<void> {
  return invoke('delete_collection', { id });
}
