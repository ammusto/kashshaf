import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchResult } from '../../types';
import { stripHtml, buildCharToTokenMap, getSnippetRange, getHighlightRanges, continuationLabel, secondaryIsAfter } from '@kashshaf/shared';
import { useTitleTooltip } from './useTitleTooltip';
import { useBooks } from '../../contexts/BooksContext';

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
  style?: React.CSSProperties;
  /** This row's page is the one open in the reader: the clicked row, or the first of a new search. */
  selected?: boolean;
  /** Opens this result's page beside the main reader, leaving the main reader where it is. */
  onOpenSecond?: () => void;
}

export function SearchResultRow({
  result,
  onClick,
  style,
  selected = false,
  onOpenSecond,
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

    if (highlightRanges.length === 0) {
      // Add ellipsis if start was truncated
      return truncatedStart ? <>… {snippetText}</> : <>{snippetText}</>;
    }

    const elements: React.ReactNode[] = [];

    // Add ellipsis prefix if start was truncated
    if (truncatedStart) {
      elements.push('… ');
    }

    let lastEnd = 0;

    for (const range of highlightRanges) {
      if (range.start > lastEnd) {
        elements.push(snippetText.slice(lastEnd, range.start));
      }
      elements.push(
        <span key={range.start} className="bg-red-100 text-red-700 font-semibold px-0.5 rounded">
          {snippetText.slice(range.start, range.end)}
        </span>
      );
      lastEnd = range.end;
    }

    if (lastEnd < snippetText.length) {
      elements.push(snippetText.slice(lastEnd));
    }

    return <>{elements}</>;
  }, [body, matchedIndicesSet, result.matched_token_indices, result.snippet_start_token]);

  return (
    <>
      <div
        dir="ltr"
        onClick={onClick}
        style={style}
        aria-selected={selected || undefined}
        data-selected={selected ? 'true' : undefined}
        className={`group h-12 px-6 flex items-center gap-4 cursor-pointer transition-colors border-b border-app-border-light
          ${selected ? 'bg-app-surface-variant' : 'hover:bg-app-row-hover'}`}
      >
        <div className="w-16 flex-shrink-0 flex items-center justify-center gap-1 rounded py-2 px-3">
          <span className="text-sm text-app-text-primary">
            {(() => {
              // Hide the volume + colon for single-part books OR when the
              // part_label is missing/blank (e.g. "0", "" — these aren't useful
              // to surface to the user).
              const isMultiPart = book?.parts == null || book.parts > 1;
              const trimmedLabel = result.part_label?.trim() ?? '';
              const showVol = isMultiPart && trimmedLabel !== '' && trimmedLabel !== '0';
              return showVol ? `${result.part_label}:${result.page_number}` : result.page_number;
            })()}
          </span>
        </div>

        <div className="flex-1 min-w-0 self-stretch flex items-center border-l border-app-border-light pl-4">
          <p dir="rtl" className="flex-1 min-w-0 text-xl text-app-text-primary truncate font-arabic text-right leading-relaxed arabic">
            {snippetContent}
          </p>
        </div>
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
              className="flex-1 min-w-0 text-lg font-medium text-app-text-primary truncate text-right font-arabic"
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
              className={`flex-shrink-0 w-6 h-6 flex items-center justify-center rounded text-app-text-secondary
                         hover:bg-app-surface-variant hover:text-app-text-primary transition-opacity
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
