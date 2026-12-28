import { memo, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { PageEntry, SearchResult } from '../types';
import type { SearchAPI } from '../api';
import type { SearchTab, SearchContext } from '../types/search';
import type { PassageSource } from '../types/passage';
import { ErrorBoundary } from '@kashshaf/shared';
import { ReaderPanel, ResultsPanel } from './panels';
import { DraggableSplitter } from './ui';
import type { ContinuousReaderHandle } from './reader/ContinuousReader';
import { describeProximityQuery } from '../utils/proximityQuery';
import { highlightRequestOf } from '../utils/highlightRequest';
import { MAX_RESULTS } from '../constants/search';

/**
 * Variants are offered for a search of one lemma or root term and nothing
 * else; `null` for any other search, which hides the button.
 */
export function variantsContextOf(ctx: SearchContext | null | undefined): { query: string; mode: 'lemma' | 'root' } | null {
  if (!ctx || ctx.type !== 'combined' || !ctx.combinedQuery) return null;
  const { andInputs = [], orInputs = [] } = ctx.combinedQuery;
  if (orInputs.length > 0) return null;
  if (andInputs.length !== 1) return null;
  const input = andInputs[0];
  if (input.mode !== 'lemma' && input.mode !== 'root') return null;
  if (!input.query.trim()) return null;
  return { query: input.query, mode: input.mode };
}

type ResultsPanelProps = React.ComponentProps<typeof ResultsPanel>;
type ReaderPanelProps = React.ComponentProps<typeof ReaderPanel>;

interface TabPanesProps {
  /** The tab these panes belong to; `null` before the first search. */
  tab: SearchTab | null;
  /** Shown and usable. The others stay mounted behind it, out of sight. */
  active: boolean;
  api: SearchAPI;
  splitterRatio: number;
  onSplitterDrag: (ratio: number) => void;
  /** The reader's share of the height in a tab opened to read a text. */
  readingRatio: number;
  onReadingDrag: (ratio: number) => void;
  /** Room kept at the end of the reader for the second text (a CSS length); the results run under both. */
  readerInset?: string;
  /** Given the reader of the tab in front, for linked scrolling. */
  mainLinkRef?: React.MutableRefObject<ContinuousReaderHandle | null>;
  onMainUserScroll?: (delta: number) => void;
  /** Opens a result beside the main reader, using this tab's search for its highlights. */
  onOpenSecond?: (result: SearchResult, context: SearchContext) => void;
  autoShowToc: boolean;
  tocOpenRequest: number;
  remote: boolean;
  sources?: ReaderPanelProps['sources'];
  onFindVariants?: (source: PassageSource) => void;
  updateTab: (id: string, patch: Partial<SearchTab>) => void;
  onSearchInText: ReaderPanelProps['onSearchInText'];
  onNavigateToLabel: ReaderPanelProps['onNavigateToLabel'];
  onResultClick: (result: SearchResult) => void;
  onLoadMore: ResultsPanelProps['onLoadMore'];
  onExport: ResultsPanelProps['onExport'];
  onLoadVariants: NonNullable<ResultsPanelProps['onLoadVariants']>;
  onVariantClick: NonNullable<ResultsPanelProps['onVariantClick']>;
}

const NOTHING = () => {};

/**
 * One tab's reader and results list.
 *
 * Every tab has its own, and they stay mounted while another tab is in
 * front: the reader keeps the pages it has loaded and where it was scrolled
 * to, and the results list keeps its scroll position. A single shared pair
 * re-fetched the book on every switch and carried one list's scroll into
 * the next. A tab behind is laid out but invisible and takes no input, so
 * its measurements stay true and coming back to it costs nothing.
 */
export const TabPanes = memo(function TabPanes({
  tab,
  active,
  api,
  splitterRatio,
  onSplitterDrag,
  readingRatio,
  onReadingDrag,
  readerInset,
  mainLinkRef,
  onMainUserScroll,
  onOpenSecond,
  autoShowToc,
  tocOpenRequest,
  remote,
  sources,
  onFindVariants,
  updateTab,
  onSearchInText,
  onNavigateToLabel,
  onResultClick,
  onLoadMore,
  onExport,
  onLoadVariants,
  onVariantClick,
}: TabPanesProps) {
  const { t } = useTranslation('app');
  // A tab opened to read a text has no results to show: its results pane
  // starts at its minimum height, and that is the reading tabs' own, so the
  // search tabs keep the height the user gave them.
  const reading = tab?.textBookId != null;
  const ratio = reading ? readingRatio : splitterRatio;
  const onDrag = reading ? onReadingDrag : onSplitterDrag;
  // Read from a ref so the reader's callback is stable across tab updates.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const handleOpenSecond = useCallback(
    (result: SearchResult) => {
      const own = tabRef.current;
      if (own) onOpenSecond?.(result, own.searchContext);
    },
    [onOpenSecond]
  );

  // Where the reader should be. Only the coordinates: it loads the pages itself.
  const anchor = useMemo(
    () => (tab?.currentBookId != null ? { part_index: tab.currentPartIndex, page_id: tab.currentPageId } : null),
    [tab?.currentBookId, tab?.currentPartIndex, tab?.currentPageId]
  );
  // What every page the reader fetches is asked to highlight: this tab's search.
  const highlight = useMemo(() => highlightRequestOf(tab?.searchContext ?? null), [tab?.searchContext]);
  const hasVariants = useMemo(() => variantsContextOf(tab?.searchContext) !== null, [tab?.searchContext]);

  // The reader scrolled onto another page: remember it in this tab, so the
  // citation follows the page in view.
  const handleActivePage = useCallback(
    (entry: PageEntry) => {
      const own = tabRef.current;
      if (!own || own.currentBookId === null) return;
      if (own.currentPartIndex === entry.part_index && own.currentPageId === entry.page_id) return;
      updateTab(own.id, {
        currentPartIndex: entry.part_index,
        currentPageId: entry.page_id,
        currentPage: { bookId: own.currentBookId, meta: `${entry.part_label}:${entry.page_number}` },
      });
    },
    [updateTab]
  );

  const selected = useMemo(
    () =>
      tab?.clickedMatches && tab.currentBookId != null
        ? { id: tab.currentBookId, part_index: tab.clickedMatches.part_index, page_id: tab.clickedMatches.page_id }
        : null,
    [tab?.clickedMatches, tab?.currentBookId]
  );

  const nothingFound = tab != null && !tab.loading && !tab.errorMessage && tab.searchResults?.results.length === 0;

  return (
    <div
      className={`absolute inset-0 flex flex-col ${active ? '' : 'invisible pointer-events-none'}`}
      aria-hidden={!active}
      data-testid={active ? 'tab-panes' : 'tab-panes-behind'}
    >
      <div
        style={{ flex: ratio, marginInlineEnd: readerInset }}
        data-testid={active ? 'reader-pane' : undefined}
        // White under its tab, with a text or without; before any tab, the app's own background.
        className={`overflow-hidden flex flex-col ${tab ? 'shadow-app-md bg-white' : 'bg-app-bg'}`}
      >
        {/* A fault in the reader shows a message here, not a white app. */}
        <ErrorBoundary what={t('reader.boundaryName')} onError={(e) => console.error('reader failed', e)}>
          <ReaderPanel
            api={api}
            bookId={tab?.currentBookId ?? null}
            anchor={anchor}
            clickedMatches={tab?.clickedMatches ?? null}
            highlight={highlight}
            autoShowToc={autoShowToc}
            tocOpenRequest={tocOpenRequest}
            onSearchInText={onSearchInText}
            onActivePage={handleActivePage}
            onNavigateToLabel={onNavigateToLabel}
            remote={remote}
            linkRef={active ? mainLinkRef : undefined}
            onUserScroll={active ? onMainUserScroll : undefined}
            sources={sources}
            onFindVariants={onFindVariants}
            emptyMessage={nothingFound ? t('panel.noResults', { ns: 'results' }) : undefined}
          />
        </ErrorBoundary>
      </div>

      {/* The splitter is the results table's top border: nothing sits between them. */}
      <DraggableSplitter ratio={ratio} onDrag={onDrag} />

      <div style={{ flex: 1 - ratio }} data-testid={active ? 'results-pane' : undefined} className="overflow-hidden">
        <ResultsPanel
          results={tab?.searchResults ?? null}
          description={
            tab?.searchContext.type === 'proximity' && tab.searchContext.proximityQuery
              ? describeProximityQuery(tab.searchContext.proximityQuery)
              : undefined
          }
          onResultClick={onResultClick}
          onOpenSecond={onOpenSecond ? handleOpenSecond : undefined}
          selected={selected}
          // The handlers act on the tab in front; a list behind asks for nothing.
          onLoadMore={active ? onLoadMore : NOTHING}
          onExport={onExport}
          loading={tab?.loading ?? false}
          loadingMore={tab?.loadingMore ?? false}
          errorMessage={tab?.errorMessage ?? ''}
          maxResults={MAX_RESULTS}
          onLoadVariants={hasVariants ? onLoadVariants : undefined}
          onVariantClick={hasVariants ? onVariantClick : undefined}
          nameForm={tab?.searchContext.type === 'name' ? tab.searchContext.nameForms?.[0] : undefined}
        />
      </div>
    </div>
  );
});
