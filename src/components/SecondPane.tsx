import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PageEntry } from '../types';
import type { SearchAPI } from '../api';
import { ErrorBoundary } from '@kashshaf/shared';
import { ReaderPanel } from './panels';
import type { ContinuousReaderHandle } from './reader/ContinuousReader';
import { useBooks } from '../contexts/BooksContext';
import { clampShare, rememberShare, type SecondText } from '../utils/secondText';
import type { PassageSource } from '../types/passage';

interface SecondPaneProps {
  api: SearchAPI;
  text: SecondText;
  /** There is a text to go back to. */
  hasPrevious: boolean;
  linked: boolean;
  onToggleLink: () => void;
  onBack: () => void;
  /** Open this text in a tab of its own, at the page in view. */
  onOpenAsMain: (title: string) => void;
  onClose: () => void;
  /** Told the page in view, so Back and Open as main know where this text was. */
  onActivePage: (entry: PageEntry) => void;
  /** The pane's share of the width, and its change by the divider. */
  share: number;
  onShare: (share: number) => void;
  /** How far up from the bottom of the column the pane ends (a CSS length): the results run beneath it. */
  bottom: string;
  /** The height of its top bar, which stands where the main reader has its tabs. */
  barHeight: number;
  remote: boolean;
  linkRef: React.MutableRefObject<ContinuousReaderHandle | null>;
  onUserScroll: (delta: number) => void;
  sources?: readonly PassageSource[];
  onFindVariants?: (source: PassageSource) => void;
}

const BAR_BUTTON =
  'h-6 px-2 rounded text-xs font-medium border border-app-border-light bg-white text-app-text-primary ' +
  'hover:bg-app-surface-variant transition-colors flex-shrink-0 whitespace-nowrap';

/**
 * The second text: one book read beside the main reader.
 *
 * It stands at the far side of the reading area, from the menu bar down to the
 * results, with a divider between it and the main reader. It has no tabs
 * and belongs to none: it stays while the tabs change. Its bar, where the
 * main reader has its tabs, carries what only this pane has: back to the
 * text that was here before, linking the two readers' scrolling, moving the
 * text to a tab of its own, and closing.
 */
export function SecondPane({
  api,
  text,
  hasPrevious,
  linked,
  onToggleLink,
  onBack,
  onOpenAsMain,
  onClose,
  onActivePage,
  share,
  onShare,
  bottom,
  barHeight,
  remote,
  linkRef,
  onUserScroll,
  sources,
  onFindVariants,
}: SecondPaneProps) {
  const { t } = useTranslation('reader');
  const { booksMap } = useBooks();
  const title = booksMap.get(text.bookId)?.title ?? t('panel.bookFallbackTitle', { id: text.bookId });
  const rootRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const shareRef = useRef(share);
  shareRef.current = share;

  // The divider: the pane's share of the column, from the pointer.
  useEffect(() => {
    if (!dragging) return;
    const column = rootRef.current?.parentElement;
    if (!column) return;
    const onMove = (e: MouseEvent) => {
      const rect = column.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rtl = document.documentElement.dir === 'rtl';
      // The pane stands at the end of the column: measured from that side.
      const from = rtl ? e.clientX - rect.left : rect.right - e.clientX;
      onShare(clampShare(from / rect.width));
    };
    const onUp = () => {
      setDragging(false);
      rememberShare(shareRef.current);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [dragging, onShare]);

  const startDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  return (
    <div
      ref={rootRef}
      data-testid="second-pane"
      className="absolute top-0 end-0 z-10 flex flex-row-reverse bg-white"
      style={{ width: `${share * 100}%`, bottom }}
    >
      <div className="flex-1 min-w-0 flex flex-col">
        <div
          className="flex items-center gap-1.5 px-2 flex-shrink-0 bg-app-surface border-b border-app-border-light overflow-hidden"
          style={{ height: barHeight }}
        >
          <span className="text-xs font-semibold text-app-text-secondary uppercase tracking-wide truncate min-w-0">
            {t('second.label')}
          </span>
          <div className="flex-1" />
          {hasPrevious && (
            <button type="button" onClick={onBack} title={t('second.backTitle')} className={BAR_BUTTON}>
              {t('second.back')}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleLink}
            aria-pressed={linked}
            title={t('second.linkTitle')}
            className={`${BAR_BUTTON} ${linked ? 'bg-app-surface-variant outline-1 -outline-offset-1 outline-app-selected-outline' : ''}`}
          >
            {t('second.link')}
          </button>
          <button type="button" onClick={() => onOpenAsMain(title)} title={t('second.openAsMainTitle')} className={BAR_BUTTON}>
            {t('second.openAsMain')}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('second.close')}
            title={t('second.close')}
            className="w-6 h-6 flex items-center justify-center rounded text-app-text-secondary hover:bg-app-surface-variant hover:text-app-text-primary flex-shrink-0"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <ErrorBoundary what={t('second.boundaryName')} onError={(e) => console.error('second reader failed', e)}>
            {/* A reader of its own per book: nothing of the last text's stays. */}
            <ReaderPanel
              key={text.bookId}
              api={api}
              bookId={text.bookId}
              anchor={text.anchor}
              clickedMatches={text.clickedMatches}
              highlight={text.highlight}
              autoShowToc={false}
              onActivePage={onActivePage}
              remote={remote}
              compact
              linkRef={linkRef}
              onUserScroll={onUserScroll}
              sources={sources}
              onFindVariants={onFindVariants}
            />
          </ErrorBoundary>
        </div>
      </div>
      {/* The line between the two texts, from the menu bar to the results; drag it to resize. */}
      <div
        data-testid="second-divider"
        onMouseDown={startDrag}
        title={t('second.resize')}
        className={`w-1.5 flex-shrink-0 cursor-col-resize transition-colors relative
                    ${dragging ? 'bg-app-accent' : 'bg-app-border-medium hover:bg-app-accent'}`}
        style={{ touchAction: 'none', userSelect: 'none' }}
      >
        <div className="absolute inset-y-0 -start-1 -end-1" />
      </div>
    </div>
  );
}
