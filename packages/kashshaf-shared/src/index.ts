/**
 * `@kashshaf/shared` — the frontend code that depends on neither Tauri nor
 * the app's own state.
 *
 * Resolved by a path alias in `vite.config.ts` / `vitest.config.ts`
 * / `tsconfig.json`; there is no build step and no publish. Anything added
 * here must work on the desktop and on the web, which means: no Tauri imports, no
 * app-specific contexts, no router or tab-model assumptions.
 */

export * from './types/corpus';
export { sharedEn, sharedLocales } from './i18n';
export * from './utils/arabicTokenizer';
export * from './utils/arabicSearch';
export * from './utils/sanitize';
export * from './utils/citation';
export { shortPartLabel, shortPageLabel } from './utils/partLabel';
export { findPageMarks, hiddenRanges, attachRanges } from './utils/pageMarks';
export type { PageMark, PageMarkKind } from './utils/pageMarks';
export { readBody, headingAt } from './utils/bodyText';
export type { BodyText, HeadingRange } from './utils/bodyText';
export { TokenPopup } from './components/TokenPopup';
export type { TokenPopupProps } from './components/TokenPopup';
export { TocTree, TOC_ROW_HEIGHT, ancestorsOf, prune, flattenToc, entryForPage } from './components/TocTree';
export type { TocEntry, TocRowLike, TocTreeProps } from './components/TocTree';
export { CROSS_PAGE_MAX_SPAN, phraseExceedsCrossPageSpan, pageLabelC1, continuationLabel, secondaryIsAfter } from './utils/crossPage';
export type { SecondarySpan } from './utils/crossPage';
export { ErrorBoundary } from './components/ErrorBoundary';
export type { ErrorBoundaryProps } from './components/ErrorBoundary';
