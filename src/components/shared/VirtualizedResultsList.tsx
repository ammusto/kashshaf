import { useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { SearchResult } from '../../types';
import { ROW_HEIGHT } from '../../constants/search';
import { SearchResultRow } from './SearchResultRow';
import { scaledRowHeight, useFontScale } from '../../utils/fontSizes';
import type { NameMatch } from '../../utils/nameMatch';

interface VirtualizedResultsListProps {
  results: SearchResult[];
  onResultClick: (result: SearchResult) => void;
  onLoadMore: () => void;
  loadingMore: boolean;
  totalHits: number;
  /** totalHits is a lower bound (the walk may still yield more rows). */
  wasCapped?: boolean;
  /** A load-more came back empty: nothing more to fetch. */
  loadedAll?: boolean;
  maxResults: number;
  /** The page open in the reader, so its row can be marked. */
  selected?: SelectedPage | null;
  /** Opens a result beside the main reader. */
  onOpenSecond?: (result: SearchResult) => void;
  /** A name search: each row's fit to the name. */
  nameMatchOf?: (result: SearchResult) => NameMatch | null;
  /** How many rows have been fetched, when `results` is a filtered share of them: what paging goes by. */
  loadedCount?: number;
}

/** A result row's identity: a page of a book. */
export interface SelectedPage {
  id: number;
  part_index: number;
  page_id: number;
}

export function VirtualizedResultsList({
  results,
  onResultClick,
  onLoadMore,
  loadingMore,
  totalHits,
  wasCapped = false,
  loadedAll = false,
  maxResults,
  selected = null,
  onOpenSecond,
  nameMatchOf,
  loadedCount,
}: VirtualizedResultsListProps) {
  const { t } = useTranslation('results');
  const parentRef = useRef<HTMLDivElement>(null);

  // A row is as tall as the results' text size asks (Settings > Display).
  const rowHeight = scaledRowHeight(ROW_HEIGHT, useFontScale('results'));
  const virtualizer = useVirtualizer({
    count: results.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 5,
  });
  useEffect(() => {
    virtualizer.measure?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowHeight]);

  const loaded = loadedCount ?? results.length;
  const hasMore = !loadedAll && (loaded < totalHits || wasCapped) && loaded < maxResults;

  // Reaching the foot of the list loads the next page. A sentinel rather than
  // a scroll threshold: it fires when the foot comes into view however it got
  // there, including when the results are shorter than the panel and no
  // scroll event is ever sent. Pages after the first come from the walk's
  // prefix cache, so this is usually instant.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(onLoadMore);
  loadMoreRef.current = onLoadMore;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = parentRef.current;
    if (!sentinel || !root || !hasMore || loadingMore) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMoreRef.current();
      },
      { root, rootMargin: '200px 0px' }
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [hasMore, loadingMore, results.length, loaded]);

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-font-area="results">
      {/* The column header stands above the scroller, so the scrollbar starts at the first row. The padding
          on the scrollbar's side keeps the columns over the rows'. */}
      <div className="flex-shrink-0 bg-white border-b border-app-border-medium pe-4">
        {/* Columns stay in this order in every interface language: the rows hold
            Arabic text, whose title belongs on the right. */}
        <div dir="ltr" className="h-8 px-6 flex items-center gap-4">
          <div className="w-16 flex-shrink-0 text-center">
            <span className="text-xs font-semibold text-app-text-secondary uppercase tracking-wide">{t('list.volPage')}</span>
          </div>
          <div className="flex-1 min-w-0 justify-center self-stretch flex items-center border-l border-app-border-light pl-4">
            <span className="text-xs font-semibold text-app-text-secondary uppercase tracking-wide">{t('list.context')}</span>
          </div>
          <div className="w-56 flex-shrink-0 justify-center self-stretch flex items-center border-l border-app-border-light pl-4">
            <span className="text-xs font-semibold text-app-text-secondary uppercase tracking-wide">{t('list.title')}</span>
          </div>
        </div>
      </div>
    <div ref={parentRef} className="flex-1 min-h-0 overflow-auto scrollbar-wide [scrollbar-gutter:stable]">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const result = results[virtualRow.index];
          return (
            <div
              key={`${result.id}-${result.part_index}-${result.page_id}`}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              <SearchResultRow
                result={result}
                style={{ height: rowHeight }}
                onClick={() => onResultClick(result)}
                onOpenSecond={onOpenSecond ? () => onOpenSecond(result) : undefined}
                nameMatch={nameMatchOf?.(result)}
                selected={
                  selected !== null &&
                  selected.id === result.id &&
                  selected.part_index === result.part_index &&
                  selected.page_id === result.page_id
                }
              />
            </div>
          );
        })}
      </div>

      {/* The foot of the list. Crossing it loads the next page; the button is
          there for when that does not happen — a trackpad fling that never
          settles, a browser without IntersectionObserver, a load that failed
          and left the list where it was. */}
      <div ref={sentinelRef} aria-hidden />

      {loadingMore && (
        <div className="h-12 flex items-center justify-center">
          <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-app-accent"></div>
          <span className="ms-2 text-xs text-app-text-tertiary">{t('list.loadingMore')}</span>
        </div>
      )}

      {!loadingMore && hasMore && (
        <div className="h-12 flex items-center justify-center">
          <button
            onClick={onLoadMore}
            className="px-3 py-1 text-xs font-medium rounded border border-app-border-medium
                       text-app-text-secondary hover:text-app-accent hover:border-app-accent
                       transition-colors"
          >
            {t('list.loadMore')}
          </button>
        </div>
      )}

      {!loadingMore && !hasMore && results.length > 0 && (
        <div className="h-10 flex items-center justify-center">
          <span className="text-xs text-app-text-tertiary">
            {results.length >= maxResults
              ? t(wasCapped ? 'list.maxReachedCapped' : 'list.maxReached', {
                  shown: results.length.toLocaleString(),
                  total: totalHits.toLocaleString(),
                })
              : wasCapped
                ? t('list.firstVerified', { count: results.length, shown: results.length.toLocaleString() })
                : t('list.allLoaded', { count: results.length, shown: results.length.toLocaleString() })}
          </span>
        </div>
      )}
    </div>
    </div>
  );
}
