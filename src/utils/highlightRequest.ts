import type { SearchTerm } from '../api';
import type { SearchContext } from '../types/search';
import type { PassageQuery } from '../types/passage';
import { getSearchTermsFromContext, pageTermsOf } from '../hooks/useReaderNavigation';

/**
 * What the reader asks the page request to highlight: the terms of the
 * running search, or the name patterns, with a key that changes exactly
 * when the highlights would. Pages loaded under one key are asked for again
 * under another; under the same key, never.
 */
export interface HighlightRequest {
  key: string;
  terms?: SearchTerm[];
  namePatterns?: string[];
  /** A proximity search's page-level terms, shown in a second colour. */
  pageTerms?: SearchTerm[];
  /** A variants search: its places on the page are what is marked. */
  passage?: { query: PassageQuery; bookIds: number[] };
}

export function highlightRequestOf(context: SearchContext | null): HighlightRequest | null {
  if (!context) return null;
  if (context.type === 'passage') {
    if (!context.passageQuery) return null;
    const passage = { query: context.passageQuery, bookIds: context.passageBookIds ?? [] };
    return { key: `passage|${JSON.stringify(passage)}`, passage };
  }
  if (context.type === 'name') {
    // The displayed patterns; the server expands them for the page.
    const patterns = context.namePatterns?.flat() ?? [];
    return patterns.length > 0 ? { key: `name|${patterns.join('|')}`, namePatterns: patterns } : null;
  }
  const terms = getSearchTermsFromContext(context);
  if (!terms || terms.length === 0) return null;
  const show = (ts: SearchTerm[]) => ts.map((t) => `${t.mode}${t.clitics ? '+c' : ''}${t.readings && t.readings !== 'stored' ? `+${t.readings}` : ''}:${t.query}`).join('|');
  const pageTerms = pageTermsOf(context);
  if (pageTerms.length > 0) {
    return { key: `${context.type}|${show(terms)}|page:${show(pageTerms)}`, terms, pageTerms };
  }
  return { key: `${context.type}|${show(terms)}`, terms };
}
