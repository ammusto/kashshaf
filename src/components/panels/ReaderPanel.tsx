import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { perfMark, perfMeasure } from '../../utils/perf';
import type { HighlightRequest } from '../../utils/highlightRequest';
import type { PageEntry, Token, TocNode } from '../../types';
import type { SearchAPI } from '../../api';
import { TokenPopup, entryForPage } from '@kashshaf/shared';
import { Toast } from '../ui';
import { useBooks, useFullBook } from '../../contexts/BooksContext';
import { CitationBlock } from '../shared/CitationBlock';
import { BookDetailView } from '../modals/MetadataBrowser';
import { usePageStack, type PageAnchor } from '../../hooks/usePageStack';
import type { ClickedMatches } from '../../types/search';
import { ContinuousReader, pageLabel, positionsInPart, shownPage, shownPart, type ContinuousReaderHandle } from '../reader/ContinuousReader';
import { ReaderTocPane } from '../reader/ReaderTocPane';
import { useEscape } from '../../hooks/useEscape';
import { useBookToc } from '../../hooks/useBookToc';
import { useTocPane, READER_MIN_WIDTH } from '../../hooks/useTocPane';
import type { PassageSource } from '../../types/passage';
import { passageOf, sourceTokensOn } from '../../utils/readerSelection';
import { useSelectionHighlight } from '../../hooks/useSelectionHighlight';
import { SelectionActions } from '../variants/SelectionActions';

interface ReaderPanelProps {
  api: SearchAPI;
  /** The book open in this tab. */
  bookId: number | null;
  /** Where the reader should be: a clicked result, or a jump. */
  anchor: PageAnchor | null;
  /** The clicked result's own highlights, and the page they are on. */
  clickedMatches?: ClickedMatches | null;
  /** The running search, as what every fetched page is asked to highlight. */
  highlight?: HighlightRequest | null;
  /** Opening a book from a result shows the contents pane, the first time (a preference; default on). */
  autoShowToc?: boolean;
  /** Counts up when the user opens a text for reading: the contents pane opens, whatever the session's state. */
  tocOpenRequest?: number;
  /** Search in Text, beside Cite: the book in the reader becomes (part of) the text selection. */
  onSearchInText?: (bookId: number, title: string) => void;
  /** Told where the reader is, so the tab remembers it. */
  onActivePage?: (entry: PageEntry) => void;
  /** Jumping when the book has no spine. Returns false if there is no such page. */
  onNavigateToLabel?: (partLabel: string, pageNumber: string) => Promise<boolean>;
  /** The pages come from the API server (online mode or the web build), not a local corpus. */
  remote?: boolean;
  /** The second text's reader: a tighter header, and a contents pane of its own that starts closed. */
  compact?: boolean;
  /** Given the scrolling reader's handle, for linking two readers' scrolling. */
  linkRef?: React.MutableRefObject<ContinuousReaderHandle | null>;
  /** The user scrolled this reader by so many pixels. */
  onUserScroll?: (delta: number) => void;
  /** Passages a variants search is made from: marked wherever their text is open. */
  sources?: readonly PassageSource[];
  /** Find variants, on a selection in the text. */
  onFindVariants?: (source: PassageSource) => void;
  /** Said in place of a text when there is none. */
  emptyMessage?: string;
}

/**
 * The reader: one book as a single scrolling column.
 *
 * The book's spine (`list_book_pages`) is loaded once and the pages near the
 * one in view are mounted around it, so reading on past the foot of a page
 * needs no click and crossing into the next part needs no special case. The
 * page in view drives the header's label and the citation.
 */
/**
 * The one empty list every page without highlights gets. A fresh `[]` per
 * page per render is a new prop each time, and a card handed a new highlight
 * list re-measures: a state update on every render, which looped.
 */
const NONE: readonly number[] = Object.freeze([]);
const NO_SOURCES: readonly PassageSource[] = Object.freeze([]);

/** The second text's pane is narrow by nature: its contents pane yields only below this much text. */
const SECOND_READER_MIN_WIDTH = 260;

export function ReaderPanel({
  api,
  bookId,
  anchor,
  clickedMatches,
  highlight = null,
  autoShowToc = true,
  tocOpenRequest = 0,
  onSearchInText,
  onActivePage,
  onNavigateToLabel,
  remote = false,
  compact = false,
  linkRef,
  onUserScroll,
  sources = NO_SOURCES,
  onFindVariants,
  emptyMessage,
}: ReaderPanelProps) {
  const { t } = useTranslation('reader');
  const { booksMap, authorsMap, genresMap } = useBooks();
  const [selectedToken, setSelectedToken] = useState<Token | null>(null);
  const [popupPosition, setPopupPosition] = useState({ x: 0, y: 0 });
  const readerRef = useRef<ContinuousReaderHandle | null>(null);
  // The reader's handle, kept here and handed to whoever links this reader.
  const setReader = useCallback(
    (handle: ContinuousReaderHandle | null) => {
      readerRef.current = handle;
      if (linkRef) linkRef.current = handle;
    },
    [linkRef]
  );

  const [partLabelInput, setPartLabelInput] = useState('');
  const [pageNumberInput, setPageNumberInput] = useState('');
  const [navigating, setNavigating] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showCite, setShowCite] = useState(false);
  const [showBookDetail, setShowBookDetail] = useState(false);
  /** The page in view: what the header and the citation describe. */
  const [active, setActive] = useState<PageEntry | null>(null);

  const stack = usePageStack({ api, bookId, anchor, highlight });
  // The commit in which the spine landed: the state update's own cost.
  useLayoutEffect(() => {
    if (stack.spine.length > 0) {
      perfMark('reader:spine-rendered');
      perfMeasure('reader:spine-render', 'reader:spine-fetched');
    }
  }, [stack.spine]);

  // --- the contents pane
  const toc = useBookToc(api, bookId);
  // The second text's contents pane is its own and starts closed.
  const tocPane = useTocPane(compact);
  // A book loaded from a result click opens the pane, the first time in the
  // session; after that it stays as the user left it.
  useEffect(() => {
    if (bookId !== null && clickedMatches && autoShowToc) tocPane.openedFromResult();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, clickedMatches?.part_index, clickedMatches?.page_id]);
  // Open Text asked for the pane: it opens regardless of the preference.
  // Only a new request: a reader mounted later (every tab has its own) must
  // not act on one made before it existed.
  const seenTocRequest = useRef(tocOpenRequest);
  useEffect(() => {
    if (tocOpenRequest === seenTocRequest.current) return;
    seenTocRequest.current = tocOpenRequest;
    if (tocOpenRequest > 0) tocPane.openExplicitly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tocOpenRequest]);

  // With both sidebars open the reader takes what remains, and must not fall
  // below a readable minimum: if it would, the contents pane yields.
  const rootRef = useRef<HTMLDivElement>(null);
  useSelectionHighlight(rootRef);
  const [rootWidth, setRootWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setRootWidth(e.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tocYields = rootWidth !== null && rootWidth > 0 && rootWidth - tocPane.width < (compact ? SECOND_READER_MIN_WIDTH : READER_MIN_WIDTH);
  // A text with no headings has nothing to show: its pane never opens,
  // whatever the session or a setting asked for, and the button says why.
  const noToc = toc.availability === 'ready' && toc.rows.length === 0;
  const tocShown = tocPane.open && !tocYields && !noToc;

  const book = bookId !== null ? booksMap.get(bookId) : null;
  // The citation needs the full row; fetched when the Cite modal is open.
  const bookForCite = useFullBook(showCite ? book : null);
  const title = book?.title ?? (bookId !== null ? t('panel.bookFallbackTitle', { id: bookId }) : '');
  const author = book?.author_id !== undefined ? authorsMap.get(book.author_id) : undefined;
  // Prefer the spine, which knows how many parts the book really has; fall
  // back to the metadata before it arrives. Unknown/legacy counts as
  // multi-part so older metadata is not misread as single-part.
  const multiPart = useMemo(() => {
    if (stack.spine.length > 0) return new Set(stack.spine.map((e) => e.part_index)).size > 1;
    return book?.parts == null || book.parts > 1;
  }, [stack.spine, book?.parts]);

  // Each page's place in its part: what a page with no printed number is
  // called, and what Go finds it by.
  const positions = useMemo(() => positionsInPart(stack.spine), [stack.spine]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activePosition = activeIndex !== null ? positions[activeIndex] : undefined;

  // Keep the vol:page boxes on the page in view, unless the user is typing.
  // They show what Go takes: the printed label and number, or the part's
  // number in the book and the page's place in the part where there is none.
  useEffect(() => {
    if (!active || navigating) return;
    setPartLabelInput(shownPart(active));
    setPageNumberInput(shownPage(active, activePosition));
  }, [active, activePosition, navigating]);

  const handleActivePage = useCallback(
    (entry: PageEntry, index?: number) => {
      setActive(entry);
      setActiveIndex(index ?? null);
      onActivePage?.(entry);
    },
    [onActivePage]
  );

  // The entry the page in view sits under, by (part_index, page_id).
  const currentTocId = useMemo(
    () => (active ? entryForPage(toc.rows, active.part_index, active.page_id)?.id ?? null : null),
    [toc.rows, active]
  );

  // Page labels by (part_index, page_id), built once per spine: the pane
  // labels every row it draws, on every render, and a scan of a 33,000-page
  // spine for each was most of what made a long book's contents slow.
  const labelByPage = useMemo(() => {
    const m = new Map<string, string>();
    stack.spine.forEach((e, i) => m.set(`${e.part_index}:${e.page_id}`, pageLabel(e, multiPart, positions[i])));
    return m;
  }, [stack.spine, multiPart]);
  const tocLabel = useCallback(
    (part: number, page: number) => labelByPage.get(`${part}:${page}`) ?? (multiPart ? `${part + 1}:${page}` : String(page)),
    [labelByPage, multiPart]
  );

  /** A contents entry was clicked: goTo, the one way the view moves. */
  const handleTocJump = useCallback(
    (node: TocNode) => {
      const index = stack.spine.findIndex((e) => e.part_index === node.part_index && e.page_id === node.page_id);
      if (index >= 0) readerRef.current?.goTo(index);
    },
    [stack.spine]
  );

  const matchesForIndex = useCallback(
    (index: number): readonly number[] => {
      const entry = stack.spine[index];
      if (!entry) return NONE;
      // The clicked result already answered for its own page: show that at
      // once rather than waiting for the lookup to repeat it.
      if (
        clickedMatches &&
        clickedMatches.indices.length > 0 &&
        clickedMatches.part_index === entry.part_index &&
        clickedMatches.page_id === entry.page_id
      ) {
        return clickedMatches.indices;
      }
      // Every other page carries its highlights from its own fetch, made
      // under the running search; under another search they are stale and
      // the page is being fetched again.
      const loaded = stack.pages.get(index);
      if (loaded && loaded.highlightKey === (highlight?.key ?? null)) return loaded.matches ?? NONE;
      return NONE;
    },
    [stack.spine, stack.pages, highlight, clickedMatches]
  );

  /** The second colour: the highlighted passage itself, or a proximity search's page-level terms. */
  const pageTermsFor = useCallback(
    (index: number): readonly number[] => {
      const loaded = stack.pages.get(index);
      if (loaded && bookId !== null && sources.length > 0) {
        const own = sources.flatMap((s) => sourceTokensOn(s, bookId, loaded.entry));
        if (own.length > 0) return own;
      }
      if (!loaded || loaded.highlightKey !== (highlight?.key ?? null)) return NONE;
      return loaded.pageTermMatches ?? NONE;
    },
    [stack.pages, highlight, sources, bookId]
  );

  /** Where a highlighted match runs off the card, for the marks at its edges. */
  const continuesFor = useCallback(
    (index: number): { prev: boolean; next: boolean } => {
      const loaded = stack.pages.get(index);
      if (!loaded || loaded.highlightKey !== (highlight?.key ?? null)) return { prev: false, next: false };
      return { prev: loaded.continuesPrev, next: loaded.continuesNext };
    },
    [stack.pages, highlight]
  );

  const handleGoClick = async () => {
    const partLabel = partLabelInput.trim();
    const pageNumber = pageNumberInput.trim();
    if (!pageNumber || (multiPart && !partLabel)) {
      setToastMessage(multiPart ? t('panel.enterVolumeAndPage') : t('panel.enterPage'));
      return;
    }
    // With a spine the page is already known: no round trip, and it works
    // the same offline and online.
    // The printed number first, and the first page that carries it. A part
    // with no printed label is typed as its number in the book.
    const inPart = (e: PageEntry) => !multiPart || shownPart(e) === partLabel;
    let index = stack.spine.findIndex((e) => e.page_number === pageNumber && inPart(e));
    // Then a page with no printed number, by its place in the part: that is
    // what its label and these boxes show for it.
    if (index < 0 && /^\d+$/.test(pageNumber)) {
      const nth = Number(pageNumber);
      index = stack.spine.findIndex((e, i) => !e.page_number && positions[i] === nth && inPart(e));
    }
    if (index >= 0) {
      readerRef.current?.goTo(index);
      return;
    }
    if (stack.spine.length > 0) {
      setToastMessage(t('panel.pageNotFound', { label: multiPart ? `${partLabel}:${pageNumber}` : pageNumber }));
      return;
    }
    if (!onNavigateToLabel) return;
    setNavigating(true);
    try {
      const ok = await onNavigateToLabel(partLabel, pageNumber);
      if (!ok) {
        setToastMessage(t('panel.pageNotFound', { label: multiPart ? `${partLabel}:${pageNumber}` : pageNumber }));
      }
    } finally {
      setNavigating(false);
    }
  };

  const handleWordClick = useCallback((e: React.MouseEvent, token: Token) => {
    e.stopPropagation();
    setSelectedToken(token);
    setPopupPosition({ x: e.clientX, y: e.clientY });
  }, []);

  const handleClosePopup = useCallback(() => setSelectedToken(null), []);
  useEscape(
    showCite ? () => setShowCite(false) : showBookDetail ? () => setShowBookDetail(false) : selectedToken ? handleClosePopup : null
  );

  const selectedPassage = useCallback(
    (range: Range) => (bookId !== null && rootRef.current ? passageOf(bookId, rootRef.current, range, (i) => stack.pages.get(i)) : null),
    [bookId, stack.pages]
  );

  if (bookId === null) {
    return <div className="h-full flex items-center justify-center text-xs text-app-text-tertiary">{emptyMessage}</div>;
  }

  const citeVolume = active?.part_label ?? '';
  const citePageNumber = active?.page_number ?? '';

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header */}
      <div className={`h-20 border-b border-app-border-light flex items-center flex-shrink-0 bg-app-surface ${compact ? 'px-3 gap-2' : 'px-8 gap-4'}`}>
        <button
          onClick={() => setShowCite(true)}
          disabled={!book}
          className="px-3 py-2 bg-app-surface-variant rounded text-xs font-medium
                     hover:bg-app-accent-light hover:text-app-accent transition-colors
                     border border-app-border-light flex-shrink-0
                     disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('panel.cite')}
        </button>
        {onSearchInText && (
          <button
            type="button"
            onClick={() => book && onSearchInText(book.id, book.title)}
            disabled={!book}
            className="px-3 py-2 bg-app-surface-variant rounded text-xs font-medium
                       hover:bg-app-accent-light hover:text-app-accent transition-colors
                       border border-app-border-light flex-shrink-0
                       disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('panel.searchInText')}
          </button>
        )}
        <button
          type="button"
          onClick={() => book && setShowBookDetail(true)}
          disabled={!book}
          title={t('panel.viewBookDetails')}
          className="font-semibold text-app-text-primary flex-1 truncate font-arabic text-lg
                     text-right hover:text-app-accent transition-colors cursor-pointer
                     disabled:cursor-default disabled:hover:text-app-text-primary"
          dir="rtl"
        >
          {title}{author ? ` - ${author}` : ''}
        </button>
        {/* The position, for screen readers only: on screen the vol:page
            boxes already show it. */}
        {stack.spine.length > 0 && active && (
          <span className="sr-only">
            {t('panel.position', { label: pageLabel(active, multiPart, activePosition), total: stack.spine.length.toLocaleString() })}
          </span>
        )}
        <div className="flex items-center gap-1 flex-shrink-0">
          {multiPart && (
            <>
              <input
                type="text"
                value={partLabelInput}
                onChange={(e) => setPartLabelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleGoClick();
                  }
                }}
                disabled={navigating}
                aria-label={t('panel.volume')}
                className="w-12 h-7 text-sm text-app-text-primary bg-white text-center
                           border border-app-text-primary rounded focus:outline-none
                           disabled:cursor-not-allowed"
              />
              <span className="text-sm text-app-text-primary">:</span>
            </>
          )}
          <input
            type="text"
            value={pageNumberInput}
            onChange={(e) => setPageNumberInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleGoClick();
              }
            }}
            disabled={navigating}
            aria-label={t('panel.pageNumber')}
            className="w-14 h-7 text-sm text-app-text-primary bg-white text-center
                       border border-app-text-primary rounded focus:outline-none
                       disabled:cursor-not-allowed"
          />
        </div>
        <button
          onClick={() => void handleGoClick()}
          disabled={navigating}
          className="flex-shrink-0 h-7 px-2 text-xs font-medium text-app-text-primary bg-white
                     border border-app-border-medium rounded
                     hover:bg-app-accent-light hover:text-app-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('panel.go')}
        </button>
        {/* No Prev/Next: the column scrolls, the arrow keys and the wheel
            move it, and the page box with Go places a page. */}
        <button
          type="button"
          // Not `disabled`: a disabled button may show no tooltip, and the tooltip is the explanation.
          onClick={noToc ? undefined : tocPane.toggle}
          aria-disabled={noToc || undefined}
          aria-pressed={tocPane.open && !noToc}
          title={noToc ? t('toc.noToc') : tocYields && tocPane.open ? t('panel.contentsHiddenTitle') : t('panel.contentsTitle')}
          className={`px-3 py-2 rounded text-xs font-medium transition-colors border flex-shrink-0
                     ${noToc
                       ? 'bg-app-surface-variant text-app-text-primary border-app-border-light opacity-50 cursor-not-allowed'
                       : tocPane.open
                       ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline'
                       : 'bg-app-surface-variant text-app-text-primary border-app-border-light hover:bg-app-row-hover'}`}
        >
          {t('panel.contents')}
        </button>
      </div>

      {stack.spineError && (
        <div className="px-8 py-2 text-xs text-app-text-tertiary bg-app-surface-variant border-b border-app-border-light">
          {t('panel.noPageList')}
        </div>
      )}

      <div ref={rootRef} className="flex-1 min-h-0 flex">
        <ContinuousReader
          ref={setReader}
          stack={stack}
          onUserScroll={onUserScroll}
          matchesFor={matchesForIndex}
          pageTermsFor={pageTermsFor}
          continuesFor={continuesFor}
          onWordClick={handleWordClick}
          onActivePage={handleActivePage}
          multiPart={multiPart}
          onBackgroundClick={handleClosePopup}
        />
        {tocShown && (
          <ReaderTocPane
            toc={toc}
            currentId={currentTocId}
            label={tocLabel}
            onJump={handleTocJump}
            onClose={tocPane.close}
            width={tocPane.width}
            onWidth={tocPane.setWidth}
            unavailableMessage={
              remote
                ? t('panel.tocNeedsNewerServer')
                : t('panel.tocNotInCorpus')
            }
          />
        )}
      </div>

      {onFindVariants && <SelectionActions rootRef={rootRef} passageOf={selectedPassage} onFind={onFindVariants} />}

      {selectedToken && (
        <TokenPopup token={selectedToken} position={popupPosition} onClose={handleClosePopup} />
      )}

      {showBookDetail && book && (
        <BookDetailView
          book={book}
          onBack={() => setShowBookDetail(false)}
          backLabel={t('panel.backToResults')}
          authorsMap={authorsMap}
          genresMap={genresMap}
        />
      )}

      {showCite && book && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
          onClick={() => setShowCite(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-[600px] max-w-[90vw]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-app-border-light">
              <h2 className="text-lg font-semibold text-app-text-primary">{t('panel.citation')}</h2>
              <button
                onClick={() => setShowCite(false)}
                aria-label={t('panel.close')}
                className="p-2 rounded-md hover:bg-app-surface-variant transition-colors"
              >
                <svg className="w-5 h-5 text-app-text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="px-6 py-5">
              {/* The citation follows the page in view, not the page that was
                  clicked: scrolling on and citing gives the page you are
                  reading. */}
              <CitationBlock book={bookForCite ?? book} volume={citeVolume} page={citePageNumber} withPageRef={true} />
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <Toast message={toastMessage} type="error" onClose={() => setToastMessage(null)} />
      )}
    </div>
  );
}
