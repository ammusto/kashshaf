import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useOverflows } from '../../hooks/useOverflows';
import { InfoTooltip } from '../ui/Tooltip';
import type { ProximitySearchQuery } from '../../types/search';
import { readingsToSend } from '../../types/search';
import { PROXIMITY_MAX_PAGE_TERMS, PROXIMITY_MAX_TERMS } from '../../types/search';
import { ProximityInputRow, type ProximityInput } from './ProximityInputRow';
import { AddRowButton } from './AddRowButton';
import { FormHeader } from './FormHeader';
import { useSearchForm } from '../../contexts/SearchFormContext';
import { clampDistance } from '../../utils/proximityQuery';
import { validateWildcard } from '../../utils/wildcardValidation';
import { useOperatingMode } from '../../contexts/OperatingModeContext';

interface ProximitySearchPanelProps {
  onSearch: (query: ProximitySearchQuery) => void;
  onClearForm: () => void;
  loading: boolean;
  showToast: (message: string) => void;
}

const emptyInput = (): ProximityInput => ({ term: '', field: 'surface' });

/**
 * The proximity form: a chain of two or three terms with a distance on each
 * link, an ordering switch, and, set apart below once there is one, up to
 * two AND terms that must be somewhere on the page.
 */
export function ProximitySearchPanel({ onSearch, onClearForm, loading, showToast }: ProximitySearchPanelProps) {
  const { t } = useTranslation('search');
  const { capabilities } = useOperatingMode();
  const wildcardGrammar = capabilities?.wildcard_grammar ?? 'glob';
  // The form's state is the store's, so it survives the sidebar folding.
  const {
    proximityTerms,
    setProximityTerms,
    proximityDistances,
    setProximityDistances,
    proximityOrdered,
    setProximityOrdered,
    proximityPageTerms,
    setProximityPageTerms,
  } = useSearchForm();

  const handleClear = () => {
    setProximityTerms([emptyInput(), emptyInput()]);
    setProximityDistances([10]);
    setProximityOrdered(false);
    setProximityPageTerms([]);
    onClearForm();
  };

  const setTerm = (i: number, v: ProximityInput) => setProximityTerms(proximityTerms.map((term, k) => (k === i ? v : term)));
  const setDistance = (i: number, d: number) => setProximityDistances(proximityDistances.map((x, k) => (k === i ? d : x)));
  const addTerm = () => {
    if (proximityTerms.length >= PROXIMITY_MAX_TERMS) return;
    setProximityTerms([...proximityTerms, emptyInput()]);
    setProximityDistances([...proximityDistances, 10]);
  };
  const removeTerm = (i: number) => {
    if (proximityTerms.length <= 2) return;
    setProximityTerms(proximityTerms.filter((_, k) => k !== i));
    // The link that vanishes is the one leading into the removed term
    // (or out of it, for the first).
    setProximityDistances(proximityDistances.filter((_, k) => k !== Math.max(0, i - 1)));
  };
  const setPageTerm = (i: number, v: ProximityInput) => setProximityPageTerms(proximityPageTerms.map((term, k) => (k === i ? v : term)));
  const addPageTerm = () => {
    if (proximityPageTerms.length >= PROXIMITY_MAX_PAGE_TERMS) return;
    setProximityPageTerms([...proximityPageTerms, emptyInput()]);
  };
  const removePageTerm = (i: number) => setProximityPageTerms(proximityPageTerms.filter((_, k) => k !== i));

  // Anything but the form as it starts: two empty surface terms within 10, in either order, no page terms.
  const changed =
    proximityTerms.length !== 2 ||
    proximityTerms.some((term) => term.term !== '' || term.field !== 'surface' || term.readings !== undefined) ||
    proximityDistances.length !== 1 ||
    proximityDistances[0] !== 10 ||
    proximityOrdered ||
    proximityPageTerms.length > 0;

  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolls = useOverflows(scrollRef);

  const hasValidQuery = proximityTerms.every((term) => term.term.trim());

  const handleSearch = () => {
    if (!hasValidQuery) return;
    // A wildcard word is allowed in any slot; the engine expands it. The
    // grammar's rules (two letters beside the star, one star on a legacy
    // index) apply here as in the Boolean form.
    for (const term of [...proximityTerms, ...proximityPageTerms]) {
      if (!term.term.trim()) continue;
      const v = validateWildcard(term.term, term.field, wildcardGrammar);
      if (!v.valid) {
        showToast(v.error || t('form.invalidWildcard'));
        return;
      }
    }
    onSearch({
      terms: proximityTerms.map((term) => ({ query: term.term.trim(), mode: term.field, ...readingsToSend(term.field, term.readings) })),
      distances: proximityDistances.map(clampDistance),
      ordered: proximityOrdered,
      pageTerms: proximityPageTerms.filter((term) => term.term.trim()).map((term) => ({ query: term.term.trim(), mode: term.field, ...readingsToSend(term.field, term.readings) })),
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSearch();
  };

  return (
    <div className="space-y-3 flex-1 flex flex-col min-h-0 overflow-hidden" onKeyDown={handleKeyDown}>
      <FormHeader heading={t('form.heading')} changed={changed} onClear={handleClear} />

      {/* When the terms outgrow the panel and scroll, a gap keeps the scrollbar off their boxes. */}
      <div ref={scrollRef} className={`flex-1 overflow-y-auto space-y-3 min-h-0 ${scrolls ? 'pe-2' : ''}`} data-testid="proximity-form">
        {proximityTerms.map((input, i) => (
          <div key={i} className="space-y-3">
            {i > 0 && (
              <div className="flex items-center gap-2 px-2" data-testid={`proximity-link-${i}`}>
                <div className="flex-1 h-px bg-app-border-light" />
                <span className="text-xs text-app-text-tertiary">{t('proximity.within')}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  aria-label={t('proximity.distanceLabel', { n: i })}
                  value={proximityDistances[i - 1] ?? 10}
                  onChange={(e) => setDistance(i - 1, clampDistance(parseInt(e.target.value) || 1))}
                  className="w-14 h-7 px-2 text-center text-sm rounded border border-app-border-medium
                           focus:outline-none focus:border-app-accent"
                />
                <span className="text-xs text-app-text-tertiary">{t('proximity.tokens')}</span>
                <div className="flex-1 h-px bg-app-border-light" />
              </div>
            )}
            <ProximityInputRow
              input={input}
              onChange={(v) => setTerm(i, v)}
              onRemove={i >= 2 ? () => removeTerm(i) : undefined}
              removeLabel={t('proximity.removeTerm', { n: i + 1 })}
            />
          </div>
        ))}

        <label className="flex items-center gap-2 px-1 text-xs text-app-text-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={proximityOrdered}
            onChange={(e) => setProximityOrdered(e.target.checked)}
            className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer"
          />
          {t('proximity.ordered')}
          <span className="text-app-text-tertiary">{t('proximity.asWritten')}</span>
          <InfoTooltip content={t('proximity.asWrittenTitle')} />
        </label>

        {/* AND terms: not part of the chain, anywhere on the page. Set
            apart so that the two kinds of term read as two kinds; nothing
            of them shows until there is one. */}
        {proximityPageTerms.length > 0 && (
          <div className="border-t border-dashed border-app-border-medium pt-3 space-y-2" data-testid="page-terms">
            <span className="px-1 text-xs font-semibold text-app-text-secondary uppercase tracking-wide">
              {t('proximity.alsoOnPage')}
            </span>
            {proximityPageTerms.map((input, i) => (
              <ProximityInputRow
                key={i}
                input={input}
                onChange={(v) => setPageTerm(i, v)}
                onRemove={() => removePageTerm(i)}
                removeLabel={t('proximity.removePageTerm', { n: i + 1 })}
                tone="page"
              />
            ))}
          </div>
        )}
      </div>

      {proximityTerms.length < PROXIMITY_MAX_TERMS && (
        <AddRowButton label={t('proximity.addTerm')} onClick={addTerm} testId="add-proximity-term" />
      )}
      {proximityPageTerms.length < PROXIMITY_MAX_PAGE_TERMS && (
        <AddRowButton label={t('proximity.addPageTerm')} onClick={addPageTerm} testId="add-page-term" />
      )}

      {/* Search Button */}
      <button
        onClick={handleSearch}
        disabled={loading || !hasValidQuery}
        className="w-full h-11 bg-app-brand hover:bg-app-brand-hover
                 text-white rounded-md font-semibold text-sm
                 disabled:opacity-50 disabled:cursor-not-allowed transition-colors
                 shadow-sm flex-shrink-0"
      >
        {loading ? t('form.searching') : t('form.submit')}
      </button>
    </div>
  );
}
