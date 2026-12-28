import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchResults, SearchResult } from '../../types';
import type { VariantsResponse } from '../../api';
import { EXPORT_MAX_RESULTS, VARIANTS_MAX_HITS } from '../../constants/search';
import type { ExportProgress } from '../../utils/exportResults';
import { VirtualizedResultsList, type SelectedPage } from '../shared/VirtualizedResultsList';
import { VariantsList } from './VariantsList';
import { exportSearchResults, type ExportFormat } from '../../utils/exportData';
import { useBooks } from '../../contexts/BooksContext';
import { nameMatchOf, type NameMatch } from '../../utils/nameMatch';
import { mergeCrossRows } from '../../utils/crossRows';
import type { NameFormData } from '../../utils/namePatterns';

interface ResultsPanelProps {
  results: SearchResults | null;
  /** What the search was, stated in the header (a proximity chain, its ordering, its page terms). */
  description?: string;
  onResultClick: (result: SearchResult) => void;
  onLoadMore: () => void;
  /** Collects the rows to export (paged); reports progress as it goes. */
  onExport: (onProgress?: (p: ExportProgress) => void) => Promise<SearchResult[]>;
  loading: boolean;
  loadingMore: boolean;
  errorMessage: string;
  maxResults: number;
  /** When provided, shows a Variants button. Should resolve with the variants
   *  for the current search; rejecting is fine and shows the error. */
  onLoadVariants?: () => Promise<VariantsResponse>;
  /** Re-run the current search as a surface-mode phrase for the given tuple. */
  onVariantClick?: (tuple: string[]) => void;
  /** The page open in the reader: its row is marked. */
  selected?: SelectedPage | null;
  /** Opens a result beside the main reader. */
  onOpenSecond?: (result: SearchResult) => void;
  /** A name search: the name it was for, which each result is read against. */
  nameForm?: NameFormData;
}

export function ResultsPanel({
  results,
  description,
  onResultClick,
  onLoadMore,
  onExport,
  loading,
  loadingMore,
  errorMessage,
  maxResults,
  onLoadVariants,
  onVariantClick,
  selected = null,
  onOpenSecond,
  nameForm,
}: ResultsPanelProps) {
  const { t } = useTranslation('results');
  const { booksMap, authorsMap, genresMap, tagIndex } = useBooks();
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportDropdownRef = useRef<HTMLDivElement>(null);

  // View toggle: 'results' is the standard hit list, 'variants' shows the
  // surface-form distribution. Variants are fetched lazily on first switch.
  const [viewMode, setViewMode] = useState<'results' | 'variants'>('results');
  const [variantsData, setVariantsData] = useState<VariantsResponse | null>(null);
  const [variantsLoading, setVariantsLoading] = useState(false);
  const [variantsError, setVariantsError] = useState<string | null>(null);

  // Reset variants state whenever the underlying search results change. New
  // search → previous variants are stale.
  useEffect(() => {
    setVariantsData(null);
    setVariantsError(null);
    setViewMode('results');
  }, [results]);

  const handleShowVariants = useCallback(async () => {
    if (!onLoadVariants) return;
    setViewMode('variants');
    if (variantsData || variantsLoading) return;
    setVariantsLoading(true);
    setVariantsError(null);
    try {
      const data = await onLoadVariants();
      setVariantsData(data);
    } catch (err) {
      setVariantsError(t('panel.variantsFailed', { error: String(err) }));
    } finally {
      setVariantsLoading(false);
    }
  }, [onLoadVariants, variantsData, variantsLoading, t]);

  const handleVariantClick = useCallback(
    (tuple: string[]) => {
      onVariantClick?.(tuple);
    },
    [onVariantClick]
  );

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(event.target as Node)) {
        setExportDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleExport = useCallback(async (format: ExportFormat) => {
    setExportDropdownOpen(false);
    if (!results || results.total_hits === 0) return;

    setExporting(true);
    setExportProgress(null);
    try {
      const exportResults = await onExport((p) => setExportProgress(p));
      await exportSearchResults(exportResults, format, booksMap, authorsMap, genresMap, tagIndex);
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  }, [results, onExport, booksMap, authorsMap, genresMap, tagIndex]);

  // A name search: each row read against the name (once a row, however often
  // the list is drawn), then the filters over the rows that are loaded.
  const nameMatches = useRef(new WeakMap<SearchResult, NameMatch | null>());
  const nameFormRef = useRef(nameForm);
  if (nameFormRef.current !== nameForm) {
    nameFormRef.current = nameForm;
    nameMatches.current = new WeakMap();
  }
  const matchOf = useCallback(
    (result: SearchResult): NameMatch | null => {
      if (!nameForm) return null;
      const cached = nameMatches.current.get(result);
      if (cached !== undefined) return cached;
      const match = nameMatchOf(nameForm, result);
      nameMatches.current.set(result, match);
      return match;
    },
    [nameForm]
  );
  const [hideContradictions, setHideContradictions] = useState(false);
  const [minElements, setMinElements] = useState(1);
  const [sortByElements, setSortByElements] = useState(false);
  // One row a page: a match inside a page and one running on from it are drawn together.
  const fetchedRows = results?.results;
  const loadedRows = useMemo(() => (fetchedRows ? mergeCrossRows(fetchedRows) : undefined), [fetchedRows]);
  const allLoaded = !!results && !results.was_capped && (results.loadedAll || results.results.length >= results.total_hits);
  const nameView = useMemo(() => {
    if (!nameForm || !loadedRows) return null;
    let contradictions = 0;
    let total = 0;
    const kept: SearchResult[] = [];
    for (const r of loadedRows) {
      const m = matchOf(r);
      if (m) total = Math.max(total, m.total);
      if (m?.contradiction) contradictions++;
      if (hideContradictions && m?.contradiction) continue;
      if (minElements > 1 && (m?.elements ?? 0) < minElements) continue;
      kept.push(r);
    }
    // Most elements first, the book order kept among equals; only over a whole result.
    if (sortByElements && allLoaded) {
      const order = new Map(kept.map((r, i) => [r, i]));
      kept.sort((a, b) => (matchOf(b)?.elements ?? 0) - (matchOf(a)?.elements ?? 0) || order.get(a)! - order.get(b)!);
    }
    return { rows: kept, contradictions, total };
  }, [nameForm, loadedRows, matchOf, hideContradictions, minElements, sortByElements, allLoaded]);
  const shownRows = nameView ? nameView.rows : (loadedRows ?? []);

  const hasResults = results && results.results.length > 0;
  const exportCount = results ? Math.min(results.total_hits, EXPORT_MAX_RESULTS) : 0;
  const exportLabel = exporting
    ? exportProgress
      ? t('panel.exportingProgress', { done: exportProgress.done.toLocaleString(), total: exportProgress.total.toLocaleString() })
      : t('panel.exporting')
    : t('panel.export', { n: exportCount.toLocaleString() });

  return (
    <div className="h-full flex flex-col bg-app-surface">
      {errorMessage && viewMode === 'results' && (
        <div className="h-10 bg-red-50 px-5 flex items-center flex-shrink-0">
          <span className="text-xs text-app-error">{errorMessage}</span>
        </div>
      )}

      {variantsError && viewMode === 'variants' && (
        <div className="h-10 bg-red-50 px-5 flex items-center flex-shrink-0">
          <span className="text-xs text-app-error">{variantsError}</span>
        </div>
      )}

      {/* Search-results loading */}
      {viewMode === 'results' && loading && (
        <div className="flex-1 flex flex-col items-center justify-center space-y-2">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-app-accent"></div>
          <p className="text-xs text-app-text-tertiary">{t('panel.searching')}</p>
        </div>
      )}

      {/* A name search's own bar: what contradicts the name, and how much of it a row must have. */}
      {viewMode === 'results' && !loading && results && results.results.length > 0 && nameView && (
        <div className="px-6 py-1.5 flex items-center gap-4 flex-wrap flex-shrink-0 border-b border-app-border-light bg-white text-xs text-app-text-primary" data-testid="name-filters">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hideContradictions}
              onChange={(e) => setHideContradictions(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer"
            />
            {t('name.hideContradictions', { n: nameView.contradictions })}
          </label>
          {nameView.total > 1 && (
            <label className="flex items-center gap-1.5">
              {t('name.minElements')}
              <select
                value={minElements}
                onChange={(e) => setMinElements(Number(e.target.value))}
                className="h-6 px-1 rounded border border-app-border-medium bg-white"
                aria-label={`${t('name.minElements')} ${t('name.elementsUnit')}`}
              >
                {Array.from({ length: nameView.total }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {t('name.elementsUnit')}
            </label>
          )}
          <label
            className={`flex items-center gap-1.5 ${allLoaded ? 'cursor-pointer' : 'text-app-text-tertiary cursor-not-allowed'}`}
            title={allLoaded ? undefined : t('name.sortNeedsAll')}
          >
            <input
              type="checkbox"
              checked={sortByElements && allLoaded}
              disabled={!allLoaded}
              onChange={(e) => setSortByElements(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer disabled:cursor-not-allowed"
            />
            {t('name.sortByElements')}
          </label>
          {results.was_capped && <span className="text-app-text-secondary" data-testid="name-capped-hint">{t('name.cappedHint')}</span>}
        </div>
      )}

      {viewMode === 'results' && !loading && results && results.results.length > 0 && nameView && shownRows.length === 0 && (
        <div className="py-6 text-center text-xs text-app-text-tertiary flex-shrink-0">{t('name.noneLeft')}</div>
      )}

      {viewMode === 'results' && !loading && results && results.results.length > 0 && (
        <VirtualizedResultsList
          results={shownRows}
          loadedCount={results.results.length}
          nameMatchOf={nameForm ? matchOf : undefined}
          onResultClick={onResultClick}
          onOpenSecond={onOpenSecond}
          onLoadMore={onLoadMore}
          loadingMore={loadingMore}
          totalHits={results.total_hits}
          wasCapped={!!results.was_capped}
          loadedAll={!!results.loadedAll}
          maxResults={maxResults}
          selected={selected}
        />
      )}

      {viewMode === 'results' && !loading && (!results || results.results.length === 0) && (
        <div className="flex-1 flex flex-col items-center justify-center">
          <span className="text-xs text-app-text-tertiary">
            {results ? t('panel.noResults') : t('panel.enterQuery')}
          </span>
        </div>
      )}

      {/* Variants loading */}
      {viewMode === 'variants' && variantsLoading && (
        <div className="flex-1 flex flex-col items-center justify-center space-y-2">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-app-accent"></div>
          <p className="text-xs text-app-text-tertiary">{t('panel.computingVariants')}</p>
        </div>
      )}

      {viewMode === 'variants' && !variantsLoading && variantsData && (
        <VariantsList data={variantsData} onVariantClick={handleVariantClick} />
      )}
      {/* Foot of the panel, and its only bar: export, the variants switch, what was searched, and how many of how many in how long. */}
      {(hasResults || viewMode === 'variants' || description) && (
      <div data-testid="results-footer" className="h-10 bg-app-surface-variant px-6 flex items-center gap-3 flex-shrink-0 border-t border-app-border-light">
        {/* Export Button */}
        {hasResults && viewMode === 'results' && (
          <div className="relative" ref={exportDropdownRef}>
            <button
              onClick={() => !exporting && setExportDropdownOpen(!exportDropdownOpen)}
              disabled={exporting}
              className={`h-6 px-2 text-xs font-medium rounded bg-white border border-app-border-medium
                       transition-colors flex items-center gap-1
                       ${exporting
                         ? 'text-app-text-tertiary cursor-wait'
                         : 'text-app-text-secondary hover:text-app-accent hover:border-app-accent'}`}
            >
              {exporting ? (
                <div className="animate-spin rounded-full h-3 w-3 border-b border-app-accent"></div>
              ) : (
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              )}
              {exportLabel}
              {!exporting && (
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              )}
            </button>
            {exportDropdownOpen && (
              <div className="absolute start-0 bottom-full mb-1 bg-white border border-app-border-medium rounded-lg shadow-lg z-20 min-w-[140px] overflow-hidden">
                <button
                  onClick={() => handleExport('tsv')}
                  className="w-full px-3 py-2 text-start text-xs text-app-text-primary hover:bg-app-surface-variant flex items-center gap-2"
                >
                  <svg className="w-3 h-3 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  {t('panel.exportTsv')}
                </button>
                <button
                  onClick={() => handleExport('xlsx')}
                  className="w-full px-3 py-2 text-start text-xs text-app-text-primary hover:bg-app-surface-variant flex items-center gap-2"
                >
                  <svg className="w-3 h-3 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
                  </svg>
                  {t('panel.exportExcel')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* View toggle: Variants ↔ Results. Only shown when the active search
            qualifies (onLoadVariants present) and we have search results.
            Disabled when the result set is large enough that scanning would
            be slow — the button stays visible so users see the feature exists. */}
        {hasResults && onLoadVariants && (
          <div className="flex items-center gap-1">
            {viewMode === 'results' ? (
              (() => {
                const tooManyResults = (results?.total_hits ?? 0) > VARIANTS_MAX_HITS;
                return (
                  <button
                    onClick={tooManyResults ? undefined : handleShowVariants}
                    disabled={tooManyResults}
                    title={
                      tooManyResults
                        ? t('panel.variantsOnlyUnder', { count: VARIANTS_MAX_HITS, max: VARIANTS_MAX_HITS.toLocaleString() })
                        : undefined
                    }
                    className={`h-6 px-2 text-xs font-medium rounded bg-white border transition-colors
                      ${tooManyResults
                        ? 'border-app-border-light text-app-text-tertiary cursor-not-allowed'
                        : 'border-app-border-medium text-app-text-secondary hover:text-app-accent hover:border-app-accent'}`}
                  >
                    {t('panel.variants')}
                  </button>
                );
              })()
            ) : (
              <button
                onClick={() => setViewMode('results')}
                className="h-6 px-2 text-xs font-medium rounded bg-white border border-app-border-medium
                           text-app-text-secondary hover:text-app-accent hover:border-app-accent
                           transition-colors flex items-center gap-1"
              >
                {t('panel.backToResults')}
              </button>
            )}
          </div>
        )}
        {description && viewMode === 'results' && (
          <span
            className="text-xs text-app-text-tertiary truncate min-w-0 max-w-[50%]"
            title={description}
            data-testid="results-description"
          >
            {description}
          </span>
        )}
        <div className="flex-1" />
        <span
          className={`text-xs ${
            viewMode === 'variants' && variantsData
              ? 'text-app-text-primary font-medium'
              : results && results.total_hits > 0
                ? 'text-app-text-primary font-medium'
                : 'text-app-text-tertiary'
          }`}
        >
          {viewMode === 'variants' && variantsData
            ? t('panel.variantsSummary', { count: variantsData.variants.length, n: variantsData.variants.length.toLocaleString(), ms: variantsData.elapsed_ms })
            : results && results.total_hits > 0
              ? (
                <>
                  {results.results.length.toLocaleString()} / {results.total_hits.toLocaleString()}
                  {results.was_capped && (
                    <span
                      className="cursor-help text-app-accent"
                      title={t('panel.lowerBoundTitle', { count: results.total_hits, total: results.total_hits.toLocaleString() })}
                    >
                      +
                    </span>
                  )}
                  {t('panel.elapsed', { ms: results.elapsed_ms })}
                </>
              )
              : ''}
        </span>
      </div>
      )}
    </div>
  );
}
