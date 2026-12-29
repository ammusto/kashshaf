import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useOverflows } from '../../hooks/useOverflows';
import type { SearchInput, CombinedSearchQuery } from '../../types/search';
import { useSearchForm } from '../../contexts/SearchFormContext';
import { SearchInputRow } from './SearchInputRow';
import { AddRowButton } from './AddRowButton';
import { FormHeader } from './FormHeader';
import { validateWildcard } from '../../utils/wildcardValidation';
import { useOperatingMode } from '../../contexts/OperatingModeContext';

interface BooleanSearchPanelProps {
  onSearch: (combined: CombinedSearchQuery) => void;
  onClearForm: () => void;
  loading: boolean;
  showToast: (message: string) => void;
}

export function BooleanSearchPanel({
  onSearch,
  onClearForm,
  loading,
  showToast,
}: BooleanSearchPanelProps) {
  const { t } = useTranslation('search');
  // The form's state is the store's, so it survives the sidebar folding.
  const { activeTab, setActiveTab, andInputs, setAndInputs, orInputs, setOrInputs, nextInputId } = useSearchForm();
  const { capabilities } = useOperatingMode();
  const wildcardGrammar = capabilities?.wildcard_grammar ?? 'glob';

  const currentInputs = activeTab === 'and' ? andInputs : orInputs;
  const setCurrentInputs = activeTab === 'and' ? setAndInputs : setOrInputs;

  const handleAddInput = () => {
    if (currentInputs.length >= 3) return;
    const newInput: SearchInput = {
      id: nextInputId(),
      query: '',
      mode: 'surface',
      cliticToggle: false,
    };
    setCurrentInputs([...currentInputs, newInput]);
  };

  const handleRemoveInput = (id: number) => {
    if (currentInputs.length <= 1) return;
    setCurrentInputs(currentInputs.filter((inp) => inp.id !== id));
  };

  const handleUpdateInput = (id: number, updated: SearchInput) => {
    setCurrentInputs(currentInputs.map((inp) => (inp.id === id ? updated : inp)));
  };

  const handleClear = () => {
    setAndInputs([{ id: nextInputId(), query: '', mode: 'surface', cliticToggle: false }]);
    setOrInputs([{ id: nextInputId(), query: '', mode: 'surface', cliticToggle: false }]);
    setActiveTab('and');
    onClearForm();
  };

  const handleSearch = () => {
    const validAndInputs = andInputs.filter((inp) => inp.query.trim());
    const validOrInputs = orInputs.filter((inp) => inp.query.trim());

    if (validAndInputs.length === 0 && validOrInputs.length === 0) return;

    const allInputs = [...validAndInputs, ...validOrInputs];

    // Validate each input's wildcard usage under the engine's grammar
    for (const input of allInputs) {
      const validation = validateWildcard(input.query, input.mode, wildcardGrammar);
      if (!validation.valid) {
        showToast(validation.error || t('form.invalidWildcard'));
        return;
      }
    }

    onSearch({
      andInputs: validAndInputs,
      orInputs: validOrInputs,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  // Anything but the form as it starts: one empty surface term on each side.
  const asStarted = (inputs: SearchInput[]) =>
    inputs.length === 1 && inputs[0].query === '' && inputs[0].mode === 'surface' && !inputs[0].cliticToggle && inputs[0].readings === undefined;
  const changed = !asStarted(andInputs) || !asStarted(orInputs);

  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolls = useOverflows(scrollRef);

  const hasValidQuery = andInputs.some((inp) => inp.query.trim()) || orInputs.some((inp) => inp.query.trim());

  return (
    <div className="space-y-3 flex-1 flex flex-col min-h-0 overflow-hidden" onKeyDown={handleKeyDown}>
      <FormHeader heading={t('form.heading')} changed={changed} onClear={handleClear} />

      {/* AND/OR Tab Toggle */}
      <div className="flex gap-1 h-8 flex-shrink-0">
        <button
          onClick={() => setActiveTab('and')}
          className={`flex-1 rounded text-xs font-medium transition-colors ${activeTab === 'and'
            ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
            : 'bg-white text-app-text-secondary hover:bg-app-row-hover border border-app-border-light'
            }`}
        >
          {t('boolean.and')}
        </button>
        <button
          onClick={() => setActiveTab('or')}
          className={`flex-1 rounded text-xs font-medium transition-colors ${activeTab === 'or'
            ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
            : 'bg-white text-app-text-secondary hover:bg-app-row-hover border border-app-border-light'
            }`}
        >
          {t('boolean.or')}
        </button>
      </div>

      {/* Search Inputs (scrollable) */}
      {/* When the terms outgrow the panel and scroll, a gap keeps the scrollbar off their boxes. */}
      <div ref={scrollRef} className={`flex-1 overflow-y-auto space-y-2 min-h-0 ${scrolls ? 'pe-2' : ''}`}>
        {currentInputs.map((input) => (
          <SearchInputRow
            key={input.id}
            input={input}
            onChange={(updated) => handleUpdateInput(input.id, updated)}
            onRemove={() => handleRemoveInput(input.id)}
            canRemove={currentInputs.length > 1}
          />
        ))}
      </div>

      {/* Add Input Button */}
      {currentInputs.length < 3 && <AddRowButton label={t('boolean.addTerm')} onClick={handleAddInput} />}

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
