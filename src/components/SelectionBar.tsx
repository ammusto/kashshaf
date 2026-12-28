import { useTranslation } from 'react-i18next';

export interface SelectionBarProps {
  /** Opens the text selection dialog. */
  onSelectTexts: () => void;
  /** How many texts the searches are confined to; 0 is all of them. */
  selectedTextsCount: number;
  /** Back to all texts; shown once there is a selection. */
  onClearSelection?: () => void;
}

/**
 * Choosing which texts the searches run over, at the top of the search
 * panel: the Select Texts button across the panel and, once there is a
 * selection, Clear beside it. The button says how many texts are searched.
 */
export function SelectionBar({ onSelectTexts, selectedTextsCount, onClearSelection }: SelectionBarProps) {
  const { t } = useTranslation('app');
  const limited = selectedTextsCount > 0;
  return (
    <div data-testid="selection-bar" data-limited={limited} className="flex items-center gap-2 text-sm flex-shrink-0 pb-3 border-b border-app-border-light">
      <button
        onClick={onSelectTexts}
        data-testid="text-selection-status"
        className="h-9 px-3 rounded text-sm font-medium transition-colors bg-app-brand text-white hover:bg-app-brand-hover shadow-sm flex-1 min-w-0 truncate"
      >
        {t('toolbar.selectTextsSearching', { n: limited ? selectedTextsCount.toLocaleString() : t('toolbar.searchingAll') })}
      </button>
      {limited && onClearSelection && (
        <button
          onClick={onClearSelection}
          title={t('toolbar.clearSelectionTitle')}
          className="h-9 px-3 flex-shrink-0 text-sm font-medium rounded bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
        >
          {t('toolbar.clearSelection')}
        </button>
      )}
    </div>
  );
}
