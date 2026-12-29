import { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchForm } from '../contexts/SearchFormContext';
import type { AppSearchMode, CombinedSearchQuery, ProximitySearchQuery } from '../types/search';
import type { NameFormData } from '../utils/namePatterns';
import { NameSearchForm } from './name-search';
import { Toast } from './ui';
import { BooleanSearchPanel } from './sidebar/BooleanSearchPanel';
import { ProximitySearchPanel } from './sidebar/ProximitySearchPanel';
import { SelectionBar, type SelectionBarProps } from './SelectionBar';
import { VariantsPanel } from './variants/VariantsPanel';
import type { SearchAPI } from '../api';
import type { VariantsForm } from '../types/passage';
import { SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH } from '../constants/search';

interface SidebarProps extends SelectionBarProps {
  isOpen: boolean;
  onToggle: () => void;
  onSearch: (combined: CombinedSearchQuery) => void;
  onProximitySearch: (query: ProximitySearchQuery) => void;
  onNameSearch: () => void;
  loading: boolean;
  indexedPages: number;
  appSearchMode: AppSearchMode;
  onAppSearchModeChange: (mode: AppSearchMode) => void;
  /** Whether Variants, an experimental search, is offered. */
  showVariants: boolean;
  nameFormData: NameFormData[];
  onNameFormDataChange: (forms: NameFormData[]) => void;
  generatedPatterns: string[][];
  api: SearchAPI;
  onVariantsSearch: (form: VariantsForm) => void;
  /** The list of past Variants searches. */
  onVariantsRecent: () => void;
  /** Help, at its page on variants. */
  onVariantsHelp: () => void;
}

const MIN_WIDTH = SIDEBAR_MIN_WIDTH;
const MAX_WIDTH = SIDEBAR_MAX_WIDTH;

export function Sidebar({
  isOpen,
  onToggle,
  onSearch,
  onProximitySearch,
  onNameSearch,
  loading,
  indexedPages: _indexedPages,
  appSearchMode,
  onAppSearchModeChange,
  showVariants,
  nameFormData,
  onNameFormDataChange,
  generatedPatterns,
  api,
  onVariantsSearch,
  onVariantsRecent,
  onVariantsHelp,
  ...selection
}: SidebarProps) {
  const { t } = useTranslation('app');
  // Term search mode: 'boolean' or 'proximity' (only used when appSearchMode === 'terms').
  // In the store, so it survives the sidebar folding away for a search.
  const { termSearchMode, setTermSearchMode, variantsForm, setVariantsForm } = useSearchForm();

  // Toast state for validation errors
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sidebar width state with drag
  const [width, setWidth] = useState(() => {
    const saved = localStorage.getItem('sidebarWidth');
    return saved ? parseInt(saved, 10) : MIN_WIDTH;
  });
  const [isDragging, setIsDragging] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  // Save width to localStorage
  useEffect(() => {
    localStorage.setItem('sidebarWidth', width.toString());
  }, [width]);

  // Handle drag resize
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      // The sidebar sits at the start edge: the left in a left-to-right
      // interface, the right in a right-to-left one, where its width is
      // measured from its own right edge back to the pointer.
      const rtl = document.documentElement.dir === 'rtl';
      const right = sidebarRef.current?.getBoundingClientRect().right ?? window.innerWidth;
      const newWidth = rtl ? right - e.clientX : e.clientX;
      setWidth(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, newWidth)));
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  if (!isOpen) {
    return (
      <div className="w-14 bg-white border-e border-app-border-light flex flex-col items-stretch p-2 shadow-sm">
        {/* Folded, a limited search still shows: how many texts, and the way to change them. */}
        {selection.selectedTextsCount > 0 && (
          <button
            onClick={selection.onSelectTexts}
            data-testid="selection-count"
            title={t('toolbar.searchingCount', { count: selection.selectedTextsCount, total: selection.selectedTextsCount.toLocaleString() })}
            className="mb-2 h-7 rounded-md bg-app-brand hover:bg-app-brand-hover text-white text-[11px] font-semibold"
          >
            {selection.selectedTextsCount > 999 ? '999+' : selection.selectedTextsCount}
          </button>
        )}
        {/* The rest of the strip opens the sidebar: one tall button. */}
        <button
          onClick={onToggle}
          className="flex-1 bg-app-surface-variant rounded-md hover:bg-app-accent-light transition-colors flex items-center justify-center"
          title={t('sidebar.open')}
        >
          <svg className="w-5 h-5 text-app-text-secondary rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={sidebarRef}
      style={{ width }}
      className="bg-white border-e border-app-border-light flex flex-col transition-colors duration-300 shadow-sm relative"
    >
      {/* Drag handle */}
      <div
        onMouseDown={handleMouseDown}
        className={`absolute top-0 end-0 w-1 h-full cursor-ew-resize hover:bg-app-accent transition-colors z-10 ${isDragging ? 'bg-app-accent' : 'bg-transparent'
          }`}
      />

      <div className="p-5 space-y-4 flex flex-col h-full overflow-hidden">
        <SelectionBar {...selection} />

        {/* Header with Mode Selector */}
        <div className="flex items-center gap-2 h-10 flex-shrink-0">
          <button
            onClick={() => onAppSearchModeChange('terms')}
            className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              appSearchMode === 'terms'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('sidebar.terms')}
          </button>
          <button
            onClick={() => onAppSearchModeChange('names')}
            className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
              appSearchMode === 'names'
                ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
            }`}
          >
            {t('sidebar.names')}
          </button>
          {showVariants && (
            <button
              onClick={() => onAppSearchModeChange('variants')}
              className={`flex-1 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                appSearchMode === 'variants'
                  ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                  : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
              }`}
            >
              {t('sidebar.variants')}
            </button>
          )}
          <button
            onClick={onToggle}
            className="p-2 bg-app-surface-variant rounded-md hover:bg-app-accent-light transition-colors flex-shrink-0"
            title={t('sidebar.collapse')}
          >
            <svg className="w-4 h-4 text-app-text-secondary rtl:rotate-180" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        </div>

        {/* Search Section - conditional based on appSearchMode */}
        {appSearchMode === 'terms' && (
          <div className="space-y-3 flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Boolean / Proximity Mode Toggle */}
            <div className="flex gap-1 h-9 flex-shrink-0">
              <button
                onClick={() => setTermSearchMode('boolean')}
                className={`flex-1 rounded text-sm font-semibold transition-colors ${termSearchMode === 'boolean'
                  ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                  : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
                  }`}
              >
                {t('sidebar.boolean')}
              </button>
              <button
                onClick={() => setTermSearchMode('proximity')}
                className={`flex-1 rounded text-sm font-semibold transition-colors ${termSearchMode === 'proximity'
                  ? 'bg-app-surface-variant text-app-text-primary outline-1 -outline-offset-1 outline-app-selected-outline border border-transparent'
                  : 'bg-white text-app-text-primary hover:bg-app-row-hover border border-app-border-light'
                  }`}
              >
                {t('sidebar.proximity')}
              </button>
            </div>

            {/* Boolean Search UI */}
            {termSearchMode === 'boolean' && (
              <BooleanSearchPanel
                onSearch={onSearch}
                onClearForm={() => {}}
                loading={loading}
                showToast={showToast}
              />
            )}

            {/* Proximity Search UI */}
            {termSearchMode === 'proximity' && (
              <ProximitySearchPanel
                onSearch={onProximitySearch}
                onClearForm={() => {}}
                loading={loading}
                showToast={showToast}
              />
            )}
          </div>
        )}

        {/* Name Search Section */}
        {appSearchMode === 'names' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <NameSearchForm
              forms={nameFormData}
              onFormsChange={onNameFormDataChange}
              onSearch={onNameSearch}
              loading={loading}
              generatedPatterns={generatedPatterns}
            />
          </div>
        )}

        {appSearchMode === 'variants' && (
          <VariantsPanel
            api={api}
            form={variantsForm}
            onFormChange={setVariantsForm}
            onSearch={onVariantsSearch}
            onRecent={onVariantsRecent}
            onHelp={onVariantsHelp}
            loading={loading}
            showToast={showToast}
          />
        )}

      </div>

      {/* Toast for validation errors */}
      {toastMessage && (
        <Toast
          message={toastMessage}
          type="error"
          onClose={() => setToastMessage(null)}
        />
      )}
    </div>
  );
}
