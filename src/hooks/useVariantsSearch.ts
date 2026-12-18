import { useCallback, useRef } from 'react';
import i18n from '../i18n';
import type { SearchAPI } from '../api';
import type { PassageHit, VariantsForm } from '../types/passage';
import type { SearchTab } from '../types/search';
import { useSearchTabsContext } from '../contexts/SearchTabsContext';
import { hitKey, shortLabel, storedForm, toQuery } from '../utils/passage';
import { addToHistory } from '../utils/storage';

/** Rows asked for at a time. */
const PAGE = 100;
/** Places of one book shown when its row is opened out. */
const PLACES = 250;

/** A tab's reader on a result, its words marked. */
const readingAt = (hit: PassageHit): Partial<SearchTab> => ({
  currentBookId: hit.id,
  currentPartIndex: hit.part_index,
  currentPageId: hit.page_id,
  clickedMatches: { part_index: hit.part_index, page_id: hit.page_id, indices: hit.matched_token_indices },
});

/**
 * Variants searches and their tabs. A search starts in `run` and nowhere
 * else, and `run` is called by the Search button and nothing else. Searches
 * of one highlighted passage share a tab: the next one's results take the
 * place of the last one's.
 */
export function useVariantsSearch(api: SearchAPI, selectedBookIds: Set<number>) {
  const { tabs, createTab, updateTab, updateTabWith, setActiveTabId } = useSearchTabsContext();
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  /** The latest search of each tab: an answer to an earlier one is dropped. */
  const latest = useRef<Map<string, number>>(new Map());

  const run = useCallback(
    async (form: VariantsForm) => {
      const query = toQuery(form);
      const bookIds = [...selectedBookIds];
      const label = shortLabel(form);
      const passage = { form, query, bookIds, results: null, places: {}, openedKey: null };
      const searchContext = { type: 'passage' as const, passageQuery: query, passageBookIds: bookIds };
      const already = tabsRef.current.find((tab) => tab.passage?.form.id === form.id);
      const tabId = already?.id ?? createTab({ label, fullQuery: label, tabType: 'variants', searchContext });
      const fresh = { label, fullQuery: label, searchContext, passage, loading: true, errorMessage: '', currentBookId: null, clickedMatches: null };
      updateTab(tabId, fresh);
      setActiveTabId(tabId);
      const n = (latest.current.get(tabId) ?? 0) + 1;
      latest.current.set(tabId, n);
      try {
        const results = await api.passageSearch(query, { book_ids: bookIds }, null, PAGE, 0);
        if (latest.current.get(tabId) !== n) return;
        // The first result is opened, as in every search.
        const first = results.results[0];
        updateTab(tabId, { passage: { ...passage, results, openedKey: first ? hitKey(first) : null }, loading: false, ...(first ? readingAt(first) : {}) });
        addToHistory('variants', JSON.stringify(storedForm(form)), label, bookIds.length, bookIds.length > 0 ? JSON.stringify(bookIds) : null).catch((err) =>
          console.error('Failed to add search to history:', err)
        );
      } catch (err) {
        if (latest.current.get(tabId) !== n) return;
        updateTab(tabId, { loading: false, errorMessage: i18n.t('variants:search.failed', { error: err instanceof Error ? err.message : String(err) }) });
        console.error('Variants search failed:', err);
      }
    },
    [api, selectedBookIds, createTab, updateTab, setActiveTabId]
  );

  const loadMore = useCallback(
    async (tab: SearchTab) => {
      const passage = tab.passage;
      if (!passage?.results || tab.loadingMore || passage.results.results.length >= passage.results.total_rows) return;
      const n = latest.current.get(tab.id);
      updateTab(tab.id, { loadingMore: true });
      try {
        const more = await api.passageSearch(passage.query, { book_ids: passage.bookIds }, null, PAGE, passage.results.results.length);
        if (latest.current.get(tab.id) !== n) return;
        updateTabWith(tab.id, (now) =>
          now.passage?.results
            ? { passage: { ...now.passage, results: { ...now.passage.results, results: [...now.passage.results.results, ...more.results] } } }
            : {}
        );
      } catch (err) {
        console.error('Failed to load more passages:', err);
      } finally {
        updateTab(tab.id, { loadingMore: false });
      }
    },
    [api, updateTab, updateTabWith]
  );

  /** Show or fold away the other places of a book. */
  const togglePlaces = useCallback(
    async (tab: SearchTab, bookId: number) => {
      const passage = tab.passage;
      if (!passage) return;
      if (passage.places[bookId]) {
        updateTabWith(tab.id, (now) => {
          if (!now.passage) return {};
          const { [bookId]: _folded, ...places } = now.passage.places;
          return { passage: { ...now.passage, places } };
        });
        return;
      }
      const n = latest.current.get(tab.id);
      try {
        const of = await api.passageSearch(passage.query, { book_ids: passage.bookIds }, bookId, PLACES, 0);
        if (latest.current.get(tab.id) !== n) return;
        updateTabWith(tab.id, (now) => (now.passage ? { passage: { ...now.passage, places: { ...now.passage.places, [bookId]: of.results } } } : {}));
      } catch (err) {
        console.error('Failed to load the places of a book:', err);
      }
    },
    [api, updateTabWith]
  );

  const open = useCallback(
    (tab: SearchTab, hit: PassageHit) => {
      updateTabWith(tab.id, (now) => {
        // The same result again: the reader is still where it was left.
        if (!now.passage || now.passage.openedKey === hitKey(hit)) return {};
        return { passage: { ...now.passage, openedKey: hitKey(hit) }, ...readingAt(hit) };
      });
    },
    [updateTabWith]
  );

  return { run, loadMore, togglePlaces, open };
}
