import { memo, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorBoundary } from '@kashshaf/shared';
import type { PageEntry } from '../../types';
import type { SearchAPI } from '../../api';
import type { PassageHit, PassageSource } from '../../types/passage';
import type { SearchTab } from '../../types/search';
import type { ContinuousReaderHandle } from '../reader/ContinuousReader';
import { highlightRequestOf } from '../../utils/highlightRequest';
import { DraggableSplitter } from '../ui';
import { ReaderPanel } from '../panels';
import { PassageResultsList } from './PassageResultsList';

interface PassagePanesProps {
  /** A tab with a variants search. */
  tab: SearchTab;
  active: boolean;
  api: SearchAPI;
  splitterRatio: number;
  onSplitterDrag: (ratio: number) => void;
  /** Room kept at the end of the reader for the second text; the results run under both. */
  readerInset?: string;
  mainLinkRef?: React.MutableRefObject<ContinuousReaderHandle | null>;
  onMainUserScroll?: (delta: number) => void;
  autoShowToc: boolean;
  remote: boolean;
  stale: boolean;
  sources: readonly PassageSource[];
  updateTab: (id: string, patch: Partial<SearchTab>) => void;
  onOpen: (tab: SearchTab, hit: PassageHit) => void;
  onLoadMore: (tab: SearchTab) => void;
  onTogglePlaces: (tab: SearchTab, bookId: number) => void;
  onFindVariants?: (source: PassageSource) => void;
  onSearchInText: (bookId: number, title: string) => void;
}

/**
 * A variants search, laid out as any other: the opened result in the main
 * window, beside the source in the second, and the results beneath both.
 */
export const PassagePanes = memo(function PassagePanes({
  tab,
  active,
  api,
  splitterRatio,
  onSplitterDrag,
  readerInset,
  mainLinkRef,
  onMainUserScroll,
  autoShowToc,
  remote,
  stale,
  sources,
  updateTab,
  onOpen,
  onLoadMore,
  onTogglePlaces,
  onFindVariants,
  onSearchInText,
}: PassagePanesProps) {
  const { t } = useTranslation('variants');
  const passage = tab.passage!;
  const { openedKey } = passage;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const highlight = useMemo(() => highlightRequestOf(tab.searchContext), [tab.searchContext]);
  const anchor = useMemo(
    () => (tab.currentBookId != null ? { part_index: tab.currentPartIndex, page_id: tab.currentPageId } : null),
    [tab.currentBookId, tab.currentPartIndex, tab.currentPageId]
  );
  const handleActivePage = useCallback(
    (entry: PageEntry) => {
      const own = tabRef.current;
      if (own.currentPartIndex === entry.part_index && own.currentPageId === entry.page_id) return;
      updateTab(own.id, { currentPartIndex: entry.part_index, currentPageId: entry.page_id });
    },
    [updateTab]
  );

  return (
    <div
      className={`absolute inset-0 flex flex-col ${active ? '' : 'invisible pointer-events-none'}`}
      aria-hidden={!active}
      data-testid={active ? 'passage-panes' : undefined}
    >
      <div
        style={{ flex: splitterRatio, marginInlineEnd: readerInset }}
        data-testid={active ? 'reader-pane' : undefined}
        className={`overflow-hidden flex flex-col shadow-app-md bg-white`}
      >
        <ErrorBoundary what={t('reading.boundaryName')} onError={(e) => console.error('reader failed', e)}>
          {/* A reader of its own per result: two places on one page are two positions,
              and the same page asked for again would not move the one there is. */}
          <ReaderPanel
            key={openedKey ?? ''}
            api={api}
            bookId={tab.currentBookId}
            anchor={anchor}
            clickedMatches={tab.clickedMatches}
            highlight={highlight}
            autoShowToc={autoShowToc}
            onSearchInText={onSearchInText}
            onActivePage={handleActivePage}
            remote={remote}
            linkRef={active ? mainLinkRef : undefined}
            onUserScroll={active ? onMainUserScroll : undefined}
            sources={sources}
            onFindVariants={onFindVariants}
            emptyMessage={!tab.loading && !tab.errorMessage && passage.results?.total_places === 0 ? t('panel.noResults', { ns: 'results' }) : undefined}
          />
        </ErrorBoundary>
      </div>

      <DraggableSplitter ratio={splitterRatio} onDrag={onSplitterDrag} />

      <div style={{ flex: 1 - splitterRatio }} data-testid={active ? 'results-pane' : undefined} className="overflow-hidden">
        <PassageResultsList
          passage={passage}
          loading={tab.loading}
          loadingMore={tab.loadingMore}
          errorMessage={tab.errorMessage}
          stale={stale}
          openedKey={openedKey}
          onOpen={(hit) => onOpen(tabRef.current, hit)}
          onLoadMore={() => onLoadMore(tabRef.current)}
          onTogglePlaces={(id) => onTogglePlaces(tabRef.current, id)}
        />
      </div>
    </div>
  );
});
