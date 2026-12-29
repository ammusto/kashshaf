import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchResult } from '../../types';
import { stripHtml, buildCharToTokenMap, getSnippetRange, getHighlightRanges, continuationLabel, secondaryIsAfter, shortPartLabel, shortPageLabel } from '@kashshaf/shared';
import { useTitleTooltip } from './useTitleTooltip';
import { useBooks } from '../../contexts/BooksContext';
import { ROW_HEIGHT } from '../../constants/search';
import type { NameMatch } from '../../utils/nameMatch';
import { useFontSizes } from '../../utils/fontSizes';
import { markCodes, markedText } from '../../utils/editorMarks';

/** Two panes side by side: what opening a text beside the main reader looks like. */
export function SideBySideIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path strokeLinecap="round" d="M12 4v16" />
    </svg>
  );
}

interface SearchResultRowProps {
  result: SearchResult;
  onClick: () => void;
  /** Carries the row's height: the list sets it by the results' text size. */
  style?: React.CSSProperties;
  /** This row's page is the one open in the reader: the clicked row, or the first of a new search. */
  selected?: boolean;
  /** Opens this result's page beside the main reader, leaving the main reader where it is. */
  onOpenSecond?: () => void;
  /** A name search's row: how much of the name is here, and whether the text contradicts it. */
  nameMatch?: NameMatch | null;
}

export function SearchResultRow({
  result,
  onClick,
  style,
  selected = false,
  onOpenSecond,
  nameMatch = null,
}: SearchResultRowProps) {
  const { t } = useTranslation('results');
  const { t: tShared } = useTranslation('shared');
  const { booksMap, authorsMap, genresMap } = useBooks();
  const book = booksMap.get(result.id);
  // A match across a page break: the row is the primary page's, with its
  // share highlighted, and says at its edge where the rest is.
  const isMultiPart = book?.parts == null || book.parts > 1;
  const continuation =
    result.crosses_page && result.secondary
      ? continuationLabel(result.secondary, secondaryIsAfter(result, result.secondary), isMultiPart, tShared)
      : null;
  const title = useTitleTooltip(book, authorsMap, genresMap);
  // Single-part books show no volume; nor does a blank label or "0".
  const trimmedPart = result.part_label?.trim() ?? '';
  const fullPart = isMultiPart && trimmedPart !== '0' ? trimmedPart : '';
  const shortPart = fullPart !== '' ? shortPartLabel(fullPart) : '';
  // A page numbered by section ("المقدمة 15") is shortened too.
  const shortPage = shortPageLabel(result.page_number);
  const place = fullPart !== '' ? `${fullPart}:${result.page_number}` : result.page_number;

  const editorMarks = useFontSizes().editorMarks;
  const matchedIndicesSet = useMemo(
    () => new Set(result.matched_token_indices || []),
    [result.matched_token_indices]
  );
  const body = result.body || '';

  const snippetContent = useMemo(() => {
    const plainText = stripHtml(body);
    if (plainText.length === 0) return null;

    // A 0.8.0 server sends the snippet already cut, with the token it
    // starts at; an older one sends the page, cut here the same way.
    let snippetText: string;
    let startToken: number;
    let truncatedStart: boolean;
    if (result.snippet_start_token !== undefined) {
      snippetText = plainText;
      startToken = result.snippet_start_token;
      truncatedStart = startToken > 0;
    } else {
      const charToToken = buildCharToTokenMap(plainText);
      const firstMatchIdx = result.matched_token_indices?.[0] ?? 0;
      // Limit snippet to 50 tokens total, with match within the first 5 tokens
      const maxTokens = 50;
      const maxDistanceFromStart = 5;
      const tokensBefore = Math.min(firstMatchIdx, maxDistanceFromStart);
      const tokensAfter = maxTokens - tokensBefore - 1;
      const snippetRange = getSnippetRange(charToToken, firstMatchIdx, tokensBefore, tokensAfter, maxDistanceFromStart);
      snippetText = plainText.slice(snippetRange.start, snippetRange.end);
      startToken = snippetRange.startToken;
      truncatedStart = snippetRange.truncatedStart;
    }

    // Build char-to-token map for the snippet text
    const snippetCharToToken = buildCharToTokenMap(snippetText);

    // Adjust matched indices relative to snippet's starting token
    const adjustedMatchedIndices = new Set<number>();
    for (const idx of matchedIndicesSet) {
      const adjusted = idx - startToken;
      if (adjusted >= 0) {
        adjustedMatchedIndices.add(adjusted);
      }
    }

    const highlightRanges = getHighlightRanges(snippetCharToToken, adjustedMatchedIndices);
    // The editors' marks, drawn as the reader draws them.
    const codes = markCodes(snippetText, snippetCharToToken, [], editorMarks);
    const plainPiece = (from: number, to: number) => markedText(snippetText, from, to, codes, 'm');

    if (highlightRanges.length === 0) {
      // Add ellipsis if start was truncated
      return truncatedStart ? <>… {plainPiece(0, snippetText.length)}</> : <>{plainPiece(0, snippetText.length)}</>;
    }

    const elements: React.ReactNode[] = [];

    // Add ellipsis prefix if start was truncated
    if (truncatedStart) {
      elements.push('… ');
    }

    let lastEnd = 0;

    for (const range of highlightRanges) {
      if (range.start > lastEnd) {
        elements.push(...plainPiece(lastEnd, range.start));
      }
      elements.push(
        <span key={range.start} className="bg-red-100 text-red-700 font-semibold px-0.5 rounded">
          {snippetText.slice(range.start, range.end)}
        </span>
      );
      lastEnd = range.end;
    }

    if (lastEnd < snippetText.length) {
      elements.push(...plainPiece(lastEnd, snippetText.length));
    }

    return <>{elements}</>;
  }, [body, matchedIndicesSet, result.matched_token_indices, result.snippet_start_token, editorMarks]);

  return (
    <>
      <div
        dir="ltr"
        onClick={onClick}
        style={{ height: ROW_HEIGHT, ...style }}
        aria-selected={selected || undefined}
        data-selected={selected ? 'true' : undefined}
        className={`group px-6 flex items-center gap-4 cursor-pointer transition-colors border-b border-app-border-light
          ${selected ? 'bg-app-surface-variant' : 'hover:bg-app-row-hover'}`}
      >
        {/* Volume and page. The volume is in its short form, so the cell keeps
            its width whatever the source called the volume; the label as the
            corpus has it is on hover, and in the reader. */}
        <div
          className="w-16 flex-shrink-0 overflow-hidden text-center text-sm text-app-text-primary whitespace-nowrap"
          title={shortPart !== fullPart || shortPage !== result.page_number ? place : undefined}
          data-testid="result-place"
        >
          {shortPart !== '' && (
            <>
              <bdi>{shortPart}</bdi>:
            </>
          )}
          <bdi>{shortPage}</bdi>
        </div>

        <div className="flex-1 min-w-0 self-stretch flex items-center border-l border-app-border-light pl-4">
          <p dir="rtl" className="flex-1 min-w-0 text-lg text-app-text-primary truncate font-arabic text-right leading-relaxed arabic">
            {snippetContent}
          </p>
        </div>
        {nameMatch && (
          <span className="flex-shrink-0 flex items-center gap-1.5 whitespace-nowrap" data-testid="name-match">
            {nameMatch.contradiction && (
              <span
                className="px-1.5 py-0.5 rounded bg-red-50 text-red-600 text-[11px] font-medium"
                title={t(`name.${nameMatch.contradiction.kind}`, { text: nameMatch.contradiction.text })}
                data-testid="name-contradiction"
              >
                {t('name.contradiction')}
              </span>
            )}
            <span
              className="text-[11px] tabular-nums text-app-text-secondary"
              title={t('name.elementsTitle', { n: nameMatch.elements, total: nameMatch.total })}
            >
              {nameMatch.elements}/{nameMatch.total}
            </span>
          </span>
        )}
        {continuation && (
          <span
            dir="auto"
            className="flex-shrink-0 text-[11px] text-app-text-tertiary italic whitespace-nowrap"
            data-testid="continuation"
          >
            {continuation}
          </span>
        )}

        <div className="w-56 flex-shrink-0 min-w-0 self-stretch flex items-center gap-1 border-l border-app-border-light pl-4">
          <div
            {...title.props}
            className="flex-1 min-w-0 cursor-pointer self-stretch flex items-center"
          >
            <p
              dir="rtl"
              className="flex-1 min-w-0 text-base font-medium text-app-text-primary truncate text-right font-arabic"
            >
              {book?.title ?? t('row.bookFallbackTitle', { id: result.id })}
            </p>
          </div>
          {/* Its place is always kept, so showing it on hover moves no text. */}
          {onOpenSecond && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSecond();
              }}
              title={t('row.openSideBySide')}
              aria-label={t('row.openSideBySide')}
              data-testid="open-second"
              className={`flex-shrink-0 w-6 h-6 flex items-center justify-center rounded text-app-text-secondary border border-transparent
                         hover:bg-white hover:border-app-border-medium hover:shadow-sm hover:text-app-text-primary transition-opacity
                         focus-visible:opacity-100 group-hover:opacity-100 ${selected ? 'opacity-100' : 'opacity-0'}`}
            >
              <SideBySideIcon />
            </button>
          )}
        </div>
      </div>

      {title.tooltip}
    </>
  );
}
