import { useCallback } from 'react';
import i18n from '../i18n';
import type { SearchFilters, SearchResults, SearchResult } from '../types';
import type { SearchContext, AppSearchMode, CombinedSearchQuery, ProximitySearchQuery } from '../types/search';
import { describeProximityQuery, proximityChainLabel } from '../utils/proximityQuery';
import type { NameFormData } from '../utils/namePatterns';
import type { SearchAPI, NameSearchForm as NameSearchFormAPI } from '../api';
import { PAGE_SIZE, MAX_RESULTS, EXPORT_MAX_RESULTS } from '../constants/search';
import { collectExportRows, pageFetcherFor, type ExportProgress } from '../utils/exportResults';
import { addToHistory } from '../utils/storage';
import { useSearchTabsContext } from '../contexts/SearchTabsContext';
import { useBooksOptional } from '../contexts/BooksContext';
import { booksAfterCutoff, generateDisplayPatterns, nameDeathYear } from '../utils/namePatterns';

export interface UseSearchOptions {
  selectedBookIds: Set<number>;
  loadResultIntoTab: (tabId: string, result: SearchResult) => Promise<void>;
  /** The API instance to use for search operations */
  api: SearchAPI;
}

export interface UseSearchReturn {
  handleSearch: (combined: CombinedSearchQuery) => Promise<void>;
  handleProximitySearch: (query: ProximitySearchQuery) => Promise<void>;
  handleNameSearch: (nameFormData: NameFormData[]) => Promise<{ displayPatterns: string[][] }>;
  handleLoadMore: () => Promise<void>;
  /** Up to EXPORT_MAX_RESULTS rows of the active tab's search, paged; `onProgress` reports rows collected so far. */
  handleExportResults: (onProgress?: (p: ExportProgress) => void) => Promise<SearchResult[]>;
  handleResultClick: (result: SearchResult) => Promise<void>;
}

// Generate query label for tabs
function generateQueryLabel(query: CombinedSearchQuery): string {
  const andTerm = query.andInputs?.[0]?.query;
  const orTerm = query.orInputs?.[0]?.query;
  return andTerm || orTerm || i18n.t('app:tabs.defaultLabel');
}

function generateFullQuery(query: CombinedSearchQuery): string {
  const parts: string[] = [];
  if (query.andInputs?.length) {
    parts.push('AND: ' + query.andInputs.map(q => q.query).join(', '));
  }
  if (query.orInputs?.length) {
    parts.push('OR: ' + query.orInputs.map(q => q.query).join(', '));
  }
  return parts.join(' | ') || 'Search';
}

function generateBooleanDisplayLabel(query: CombinedSearchQuery): string {
  const andTerms = query.andInputs?.filter(i => i.query.trim()).map(i => i.query) || [];
  const orTerms = query.orInputs?.filter(i => i.query.trim()).map(i => i.query) || [];

  if (andTerms.length >= 2) {
    return `${andTerms[0]} AND ${andTerms[1]}`;
  } else if (andTerms.length === 1 && orTerms.length >= 1) {
    return `${andTerms[0]} AND ${orTerms[0]}`;
  } else if (andTerms.length === 1) {
    return andTerms[0];
  } else if (orTerms.length >= 2) {
    return `${orTerms[0]} OR ${orTerms[1]}`;
  } else if (orTerms.length === 1) {
    return orTerms[0];
  }
  return 'Search';
}

/**
 * The label of a name search. `fallback` is what an empty form is called: the
 * tab's label is shown in the interface language, but the history entry is
 * stored, so it keeps the English one.
 */
function generateNameDisplayLabel(forms: NameFormData[], fallback = 'Name Search'): string {
  const firstForm = forms[0];
  if (!firstForm) return fallback;

  const parts: string[] = [];

  const firstKunya = firstForm.kunyas.find(k => k.trim());
  if (firstKunya) {
    parts.push(firstKunya.trim());
  }

  if (firstForm.nasab.trim()) {
    parts.push(firstForm.nasab.trim());
  }

  const firstNisba = firstForm.nisbas.find(n => n.trim());
  if (firstNisba) {
    parts.push(firstNisba.trim());
  }

  const fullLabel = parts.join(' ') || fallback;

  if (fullLabel.length > 40) {
    return fullLabel.slice(0, 37) + '...';
  }

  return fullLabel;
}

export function useSearch(options: UseSearchOptions): UseSearchReturn {
  const { selectedBookIds, loadResultIntoTab, api } = options;
  const { activeTab, createTab: createTabFromContext, updateTab, updateTabWith } = useSearchTabsContext();
  const catalogue = useBooksOptional();

  // A walk-backed response that came back before its walk finished carries
  // `complete: false`. Poll the walk once after 500 ms and once more after a
  // further 2 s if it is still running, and update the header counts in
  // place; the rows are never re-rendered from a poll.
  const scheduleStatusPolls = useCallback((tabId: string, results: SearchResults) => {
    const key = results.walk_key;
    if (!key || results.complete !== false) return;
    const poll = async (): Promise<boolean> => {
      try {
        const status = await api.getWalkStatus(key);
        if (!status) return true;
        updateTabWith(tabId, tab => {
          const current = tab.searchResults;
          if (!current || current.walk_key !== key) return {};
          return {
            searchResults: {
              ...current,
              total_hits: Math.max(current.total_hits, status.verified_hits),
              was_capped: status.was_capped,
              complete: status.complete,
            },
          };
        });
        return status.complete;
      } catch (err) {
        console.warn('walk status poll failed:', err);
        return true;
      }
    };
    setTimeout(async () => {
      const done = await poll();
      if (!done) setTimeout(() => { poll(); }, 2000);
    }, 500);
  }, [api, updateTabWith]);

  // Wrapper to match the old createTab signature
  const createTab = useCallback((label: string, fullQuery: string, tabType: AppSearchMode, searchContext: SearchContext): string => {
    return createTabFromContext({ label, fullQuery, tabType, searchContext });
  }, [createTabFromContext]);

  // Helper to get filters from selectedBookIds
  const getFilters = useCallback((): SearchFilters => {
    return selectedBookIds.size > 0
      ? { book_ids: Array.from(selectedBookIds) }
      : {};
  }, [selectedBookIds]);

  // Add search to history (fire and forget)
  const addSearchToHistory = useCallback((
    searchType: 'boolean' | 'proximity' | 'name' | 'wildcard',
    queryData: object,
    displayLabel: string
  ) => {
    const bookIds = selectedBookIds.size > 0 ? Array.from(selectedBookIds) : null;
    const bookIdsJson = bookIds ? JSON.stringify(bookIds) : null;

    addToHistory(
      searchType,
      JSON.stringify(queryData),
      displayLabel,
      selectedBookIds.size,
      bookIdsJson
    ).catch(err => {
      console.error('Failed to add search to history:', err);
    });
  }, [selectedBookIds]);

  // Boolean/Combined search handler
  const handleSearch = useCallback(async (combined: CombinedSearchQuery) => {
    const label = generateQueryLabel(combined);
    const fullQuery = generateFullQuery(combined);

    // A wildcard is just a word of the Boolean form: the engine expands it
    // inside its own slot. (Until 0.8.6 an input with a `*` was sent to the
    // single-term wildcard route alone, and every other AND or OR input was
    // dropped on the floor.)
    const searchContext: SearchContext = {
      type: 'combined',
      combinedQuery: combined,
    };

    const tabId = createTab(label, fullQuery, 'terms', searchContext);

    try {
      const filters = getFilters();
      const results = await api.combinedSearch(combined, filters, PAGE_SIZE, 0);
      updateTab(tabId, { searchResults: results, loading: false });
      scheduleStatusPolls(tabId, results);

      if (results.results.length > 0) {
        loadResultIntoTab(tabId, results.results[0]);
      }

      const displayLabel = generateBooleanDisplayLabel(combined);
      addSearchToHistory('boolean', { type: 'boolean', andInputs: combined.andInputs, orInputs: combined.orInputs }, displayLabel);
    } catch (err) {
      updateTab(tabId, { errorMessage: i18n.t('app:searchErrors.searchFailed', { error: String(err) }), loading: false });
      console.error('Search failed:', err);
    }
  }, [createTab, updateTab, getFilters, addSearchToHistory, loadResultIntoTab, api, scheduleStatusPolls]);

  // Proximity search handler
  const handleProximitySearch = useCallback(async (query: ProximitySearchQuery) => {
    const label = proximityChainLabel(query);
    const fullQuery = describeProximityQuery(query);
    const searchContext: SearchContext = {
      type: 'proximity',
      proximityQuery: query,
    };

    const tabId = createTab(label, fullQuery, 'terms', searchContext);

    try {
      const filters = getFilters();
      const results = await api.proximitySearch(query, filters, PAGE_SIZE, 0);

      updateTab(tabId, { searchResults: results, loading: false });
      scheduleStatusPolls(tabId, results);

      if (results.results.length > 0) {
        loadResultIntoTab(tabId, results.results[0]);
      }

      addSearchToHistory('proximity', {
        type: 'proximity',
        terms: query.terms,
        distances: query.distances,
        ordered: query.ordered,
        pageTerms: query.pageTerms,
      }, fullQuery);
    } catch (err) {
      updateTab(tabId, { errorMessage: i18n.t('app:searchErrors.proximityFailed', { error: String(err) }), loading: false });
      console.error('Proximity search failed:', err);
    }
  }, [createTab, updateTab, getFilters, addSearchToHistory, loadResultIntoTab, api, scheduleStatusPolls]);

  // Name search handler - returns displayPatterns so caller can update state
  const handleNameSearch = useCallback(async (nameFormData: NameFormData[]): Promise<{ displayPatterns: string[][] }> => {
    // The displayed patterns are what is sent, everywhere: the server expands
    // them (kunya forms, proclitics) with one rule for the search and for the
    // highlights on a page, and a request for a page's highlights stays short.
    const displayPatterns = nameFormData.map(form => generateDisplayPatterns(form));

    const label = generateNameDisplayLabel(nameFormData, i18n.t('app:tabs.nameSearch'));
    const fullQuery = displayPatterns.map(patterns => patterns.join(' | ')).join(' ; ');

    const searchContext: SearchContext = {
      type: 'name',
      namePatterns: displayPatterns,
      displayPatterns: displayPatterns,
      nameForms: nameFormData,
    };

    const tabId = createTab(label, fullQuery, 'names', searchContext);

    try {
      const forms: NameSearchFormAPI[] = displayPatterns.map(patterns => ({ patterns, expand: true }));
      let filters = getFilters();
      // A death year: the texts of authors who died well before it are left
      // out. The narrowed list is kept on the tab, so that every later page
      // of this search, and its export, run over the same texts.
      const deathAh = nameFormData.length > 0 ? nameDeathYear(nameFormData[0]) : null;
      if (deathAh !== null) {
        // The catalogue the app already holds; asking for it again costs a
        // full reload of the book list, which on the desktop holds the window.
        const loaded = catalogue?.books ?? [];
        const books = loaded.length > 0 ? loaded : await api.getAllBooks();
        filters = { book_ids: booksAfterCutoff(deathAh, books, filters.book_ids ?? null) };
        updateTab(tabId, { searchContext: { ...searchContext, nameFilters: filters } });
      }
      const results = await api.nameSearch(forms, filters, PAGE_SIZE, 0);
      updateTab(tabId, { searchResults: results, loading: false });
      scheduleStatusPolls(tabId, results);

      if (results.results.length > 0) {
        loadResultIntoTab(tabId, results.results[0]);
      }

      const displayLabel = generateNameDisplayLabel(nameFormData);
      addSearchToHistory('name', {
        type: 'name',
        forms: nameFormData
      }, displayLabel);
    } catch (err) {
      updateTab(tabId, { errorMessage: i18n.t('app:searchErrors.nameFailed', { error: String(err) }), loading: false });
      console.error('Name search failed:', err);
    }

    return { displayPatterns };
  }, [createTab, updateTab, getFilters, addSearchToHistory, loadResultIntoTab, api, scheduleStatusPolls, catalogue]);

  // Load more results handler (works for all search types)
  const handleLoadMore = useCallback(async () => {
    if (!activeTab || activeTab.loadingMore || !activeTab.searchResults) return;

    const { searchContext, searchResults } = activeTab;
    const currentCount = searchResults.results.length;
    // A capped count is a lower bound: keep paging until a page comes back empty.
    if (currentCount >= MAX_RESULTS || searchResults.loadedAll) return;
    if (currentCount >= searchResults.total_hits && !searchResults.was_capped) return;

    updateTab(activeTab.id, { loadingMore: true });

    try {
      const filters = getFilters();
      let moreResults: SearchResults;

      if (searchContext.type === 'name' && searchContext.namePatterns) {
        const forms: NameSearchFormAPI[] = searchContext.namePatterns.map(patterns => ({ patterns, expand: true }));
        moreResults = await api.nameSearch(forms, searchContext.nameFilters ?? filters, PAGE_SIZE, currentCount);
      } else if (searchContext.type === 'proximity' && searchContext.proximityQuery) {
        moreResults = await api.proximitySearch(searchContext.proximityQuery, filters, PAGE_SIZE, currentCount);
      } else if (searchContext.type === 'combined' && searchContext.combinedQuery) {
        moreResults = await api.combinedSearch(
          searchContext.combinedQuery, filters, PAGE_SIZE, currentCount
        );
      } else {
        updateTab(activeTab.id, { loadingMore: false });
        return;
      }

      // Later pages come from the engine's cached walk, whose count settles as
      // the walk completes: take the newest total and capped flag.
      updateTab(activeTab.id, {
        searchResults: {
          ...searchResults,
          results: [...searchResults.results, ...moreResults.results],
          total_hits: Math.max(searchResults.total_hits, moreResults.total_hits),
          was_capped: moreResults.was_capped,
          walk_key: moreResults.walk_key ?? searchResults.walk_key,
          complete: moreResults.complete,
          loadedAll: moreResults.results.length === 0,
        },
        loadingMore: false,
      });
      scheduleStatusPolls(activeTab.id, moreResults);
    } catch (err) {
      updateTab(activeTab.id, {
        errorMessage: i18n.t('app:searchErrors.loadMoreFailed', { error: String(err) }),
        loadingMore: false,
      });
      console.error('Failed to load more:', err);
    }
  }, [activeTab, getFilters, updateTab, api, scheduleStatusPolls]);

  // Export handler: re-runs the tab's search page by page (the engine clamps
  // `limit` to 250 on both hosts, so one request with limit=2000 would
  // silently return 250 rows) up to EXPORT_MAX_RESULTS, reporting progress.
  const handleExportResults = useCallback(async (onProgress?: (p: ExportProgress) => void): Promise<SearchResult[]> => {
    if (!activeTab) return [];
    const fetchPage = pageFetcherFor(api, activeTab.searchContext, getFilters());
    if (!fetchPage) return [];
    return collectExportRows(fetchPage, { max: EXPORT_MAX_RESULTS, pageSize: PAGE_SIZE, onProgress });
  }, [activeTab, getFilters, api]);

  // Result click handler
  const handleResultClick = useCallback(async (result: SearchResult) => {
    if (!activeTab) return;
    await loadResultIntoTab(activeTab.id, result);
  }, [activeTab, loadResultIntoTab]);

  return {
    handleSearch,
    handleProximitySearch,
    handleNameSearch,
    handleLoadMore,
    handleExportResults,
    handleResultClick,
  };
}
