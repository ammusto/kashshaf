import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useVirtualizer } from '@tanstack/react-virtual';
import { buildCharToTokenMap, getHighlightRanges, shortPartLabel, shortPageLabel } from '@kashshaf/shared';
import type { PassageFragment, PassageHit, PassageTab } from '../../types/passage';
import { ROW_HEIGHT } from '../../constants/search';
import { scaledRowHeight, useFontScale } from '../../utils/fontSizes';
import { useBooks } from '../../contexts/BooksContext';
import { useTitleTooltip } from '../shared/useTitleTooltip';
import { hitKey, neededTerms, termColour, termLabels, termMarks } from '../../utils/passage';

const COLUMN = 'text-xs font-semibold text-app-text-secondary uppercase tracking-wide';

/** A hit's text, each matched word in its term's colour with the term's number. */
function Snippet({ fragments, labels, marks }: { fragments: PassageFragment[]; labels: string[]; marks: string[] }) {
  const pieces = useMemo(
    () =>
      fragments.map((f) => {
        const map = buildCharToTokenMap(f.text);
        const out: React.ReactNode[] = [];
        let end = 0;
        f.words.forEach((word, i) => {
          const [range] = getHighlightRanges(map, new Set([word - f.start_token]));
          if (!range) return;
          out.push(f.text.slice(end, range.start));
          end = range.end;
          const term = f.terms[i];
          // A phrase says its number once, on its first word.
          const goesOn = i > 0 && f.terms[i - 1] === term && f.words[i - 1] === word - 1;
          out.push(
            <span key={word} title={labels[term]} style={termColour(term)} className="rounded px-0.5 font-semibold" data-term={term}>
              {f.text.slice(range.start, range.end)}
              {!goesOn && <sup className="text-[10px] font-sans font-medium ps-0.5">{marks[term]}</sup>}
            </span>
          );
        });
        out.push(f.text.slice(end));
        return out;
      }),
    [fragments, labels, marks]
  );
  return (
    <>
      {pieces.map((p, i) => (
        <span key={i}>
          {i > 0 && ' … '}
          {p}
        </span>
      ))}
    </>
  );
}

interface RowProps {
  hit: PassageHit;
  labels: string[];
  marks: string[];
  /** One of a book's further places, under the book's own row. */
  inner: boolean;
  selected: boolean;
  /** The book's further places are shown. */
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
}

function PassageRow({ hit, labels, marks, inner, selected, open, onOpen, onToggle }: RowProps) {
  const { t } = useTranslation('variants');
  const { booksMap, authorsMap, genresMap } = useBooks();
  const book = booksMap.get(hit.id);
  const title = useTitleTooltip(book, authorsMap, genresMap);
  const multiPart = book?.parts == null || book.parts > 1;
  const trimmedPart = hit.part_label?.trim() ?? '';
  const fullPart = multiPart && trimmedPart !== '0' ? trimmedPart : '';
  const shortPart = fullPart !== '' ? shortPartLabel(fullPart) : '';
  const shortPage = shortPageLabel(hit.page_number);
  const place = fullPart !== '' ? `${fullPart}:${hit.page_number}` : hit.page_number;
  const others = hit.places_in_book - 1;
  return (
    <div
      dir="ltr"
      onClick={onOpen}
      data-testid={inner ? 'passage-place' : 'passage-row'}
      aria-selected={selected || undefined}
      className={`h-full px-6 flex items-center gap-4 cursor-pointer transition-colors border-b border-app-border-light
                  ${selected ? 'bg-app-surface-variant' : inner ? 'bg-app-row-hover hover:bg-app-surface-variant' : 'hover:bg-app-row-hover'}`}
    >
      <span
        className="w-16 flex-shrink-0 overflow-hidden whitespace-nowrap text-center text-sm text-app-text-primary"
        title={shortPart !== fullPart || shortPage !== hit.page_number ? place : undefined}
      >
        {shortPart !== '' && (
          <>
            <bdi>{shortPart}</bdi>:
          </>
        )}
        <bdi>{shortPage}</bdi>
      </span>
      <span className="w-14 flex-shrink-0 text-center text-xs font-medium tabular-nums text-app-text-secondary">
        {t('results.matched', { n: hit.terms_matched, total: labels.length })}
      </span>
      <p
        dir="rtl"
        className="flex-1 min-w-0 truncate text-right font-arabic text-lg leading-relaxed text-app-text-primary border-l border-app-border-light pl-4"
      >
        <Snippet fragments={hit.fragments} labels={labels} marks={marks} />
      </p>
      <div className="w-56 flex-shrink-0 min-w-0 self-stretch flex items-center gap-2 border-l border-app-border-light pl-4">
        {!inner && others > 0 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
            title={open ? t('results.hidePlaces') : t('results.showPlaces', { count: others, n: others.toLocaleString() })}
            className="flex-shrink-0 h-6 px-1.5 rounded border border-app-border-medium bg-white text-[11px] text-app-text-secondary hover:bg-app-surface-variant tabular-nums"
          >
            {open ? '−' : '+'}
            {others.toLocaleString()}
          </button>
        )}
        {!inner && (
          <div {...title.props} className="flex-1 min-w-0 self-stretch flex items-center">
            <p dir="rtl" className="flex-1 min-w-0 truncate text-right font-arabic text-lg font-medium text-app-text-primary">
              {book?.title ?? `#${hit.id}`}
            </p>
          </div>
        )}
        {title.tooltip}
      </div>
    </div>
  );
}

interface PassageResultsListProps {
  passage: PassageTab;
  loading: boolean;
  loadingMore: boolean;
  errorMessage: string;
  /** The form has been changed since this search: these are the old answers. */
  stale: boolean;
  openedKey: string | null;
  onOpen: (hit: PassageHit) => void;
  onLoadMore: () => void;
  onTogglePlaces: (bookId: number) => void;
}

/** The answers to a variants search, one line a book, its further places folded under it. */
export function PassageResultsList({
  passage,
  loading,
  loadingMore,
  errorMessage,
  stale,
  openedKey,
  onOpen,
  onLoadMore,
  onTogglePlaces,
}: PassageResultsListProps) {
  const { t } = useTranslation('variants');
  const { t: tResults } = useTranslation('results');
  const { results, places, form } = passage;
  const labels = useMemo(() => termLabels(form, t), [form, t]);
  const marks = useMemo(() => termMarks(form), [form]);
  const rows = useMemo(
    () =>
      (results?.results ?? []).flatMap((hit) => [
        { hit, inner: false },
        // The first of a book's places is its own row.
        ...(places[hit.id] ?? []).slice(1).map((p) => ({ hit: p, inner: true })),
      ]),
    [results, places]
  );
  const parentRef = useRef<HTMLDivElement>(null);
  // A row is as tall as the results' text size asks (Settings > Display).
  const rowHeight = scaledRowHeight(ROW_HEIGHT, useFontScale('results'));
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 5,
  });
  useEffect(() => {
    virtualizer.measure?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowHeight]);
  const hasMore = results !== null && results.results.length < results.total_rows;

  // The foot of the list coming into view loads the next page.
  const foot = useRef<HTMLDivElement>(null);
  const more = useRef(onLoadMore);
  more.current = onLoadMore;
  useEffect(() => {
    if (!foot.current || !hasMore || loadingMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (seen) => {
        if (seen.some((e) => e.isIntersecting)) more.current();
      },
      { root: parentRef.current, rootMargin: '200px 0px' }
    );
    io.observe(foot.current);
    return () => io.disconnect();
  }, [hasMore, loadingMore, rows.length]);

  const fewer = neededTerms(form) > 2;
  const wider = form.distance !== 'page';

  return (
    <div className="h-full flex flex-col bg-app-surface" data-testid="passage-results" data-font-area="results">
      {stale && (
        <div
          role="status"
          data-testid="results-stale"
          className="px-6 py-2 flex-shrink-0 text-xs bg-app-highlight-surface text-app-text-primary border-b border-app-border-light"
        >
          {t('results.stale')}
        </div>
      )}
      {errorMessage && <div className="px-6 py-2 flex-shrink-0 text-xs bg-red-50 text-app-error">{errorMessage}</div>}
      {loading && (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-app-text-tertiary">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-app-accent" />
          {t('search.searching')}
        </div>
      )}
      {!loading && results && results.total_places === 0 && (
        <div
          className="flex-1 flex flex-col items-center justify-center gap-2 px-8 text-center text-sm text-app-text-secondary"
          data-testid="no-passages"
        >
          <p className="font-medium text-app-text-primary">{t('results.none', { n: neededTerms(form), total: form.terms.length })}</p>
          {(fewer || wider) && <p>{t(fewer && wider ? 'results.tryBoth' : fewer ? 'results.tryFewer' : 'results.tryWider')}</p>}
        </div>
      )}
      {!loading && results && results.total_places > 0 && (
        <>
          {/* The columns of the other searches' list, and how many of the terms each row has. */}
          <div className="flex-shrink-0 bg-white border-b border-app-border-medium pe-4">
            <div dir="ltr" className="h-8 px-6 flex items-center gap-4">
              <span className={`w-16 flex-shrink-0 text-center ${COLUMN}`}>{tResults('list.volPage')}</span>
              <span className={`w-14 flex-shrink-0 text-center ${COLUMN}`}>{t('results.terms')}</span>
              <span className={`flex-1 min-w-0 self-stretch flex items-center justify-center border-l border-app-border-light pl-4 ${COLUMN}`}>{tResults('list.context')}</span>
              <span className={`w-56 flex-shrink-0 self-stretch flex items-center justify-center border-l border-app-border-light pl-4 ${COLUMN}`}>{tResults('list.title')}</span>
            </div>
          </div>
          <div ref={parentRef} className={`flex-1 min-h-0 overflow-auto scrollbar-wide [scrollbar-gutter:stable] ${stale ? 'opacity-60' : ''}`}>
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((v) => {
                const { hit, inner } = rows[v.index];
                const key = hitKey(hit);
                return (
                  <div
                    key={`${inner}:${key}`}
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: v.size, transform: `translateY(${v.start}px)` }}
                  >
                    <PassageRow
                      hit={hit}
                      labels={labels}
                      marks={marks}
                      inner={inner}
                      selected={key === openedKey}
                      open={!!places[hit.id]}
                      onOpen={() => onOpen(hit)}
                      onToggle={() => onTogglePlaces(hit.id)}
                    />
                  </div>
                );
              })}
            </div>
            <div ref={foot} aria-hidden />
            {hasMore && (
              <div className="h-12 flex items-center justify-center">
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={loadingMore}
                  className="px-3 py-1 text-xs font-medium rounded border border-app-border-medium text-app-text-secondary hover:text-app-text-primary"
                >
                  {loadingMore ? t('results.loadingMore') : t('results.loadMore')}
                </button>
              </div>
            )}
          </div>
          <div
            data-testid="passage-summary"
            className="h-10 px-6 flex items-center gap-3 flex-shrink-0 bg-app-surface-variant border-t border-app-border-light text-xs text-app-text-primary"
          >
            {results.was_capped && (
              <span title={t('results.capped')} className="min-w-0 truncate text-app-text-secondary">
                {t('results.capped')}
              </span>
            )}
            <div className="flex-1" />
            <span className="flex-shrink-0 font-medium">
              {t('results.summary', {
                count: results.total_places,
                places: `${results.total_places.toLocaleString()}${results.was_capped ? '+' : ''}`,
                books: results.total_books.toLocaleString(),
              })}{' '}
              {t('results.elapsed', { ms: results.elapsed_ms })}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
