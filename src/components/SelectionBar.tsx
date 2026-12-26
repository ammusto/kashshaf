import { useTranslation } from 'react-i18next';

export interface SelectionBarProps {
  /** Opens the text selection dialog. */
  onSelectTexts: () => void;
  /** How many texts the searches are confined to; 0 is all of them. */
  selectedTextsCount: number;
  /** Saves the selection as a collection; shown once there is a selection. */
  onSaveCollection?: () => void;
  /** Back to all texts; shown once there is a selection. */
  onClearSelection?: () => void;
}

/**
 * Which texts the searches run over, at the top of the search panel: the
 * Select Texts button, the number of texts, save-as-collection beside it once there
 * is a selection, and Clear apart at the far end.
 */
export function SelectionBar({ onSelectTexts, selectedTextsCount, onSaveCollection, onClearSelection }: SelectionBarProps) {
  const { t } = useTranslation('app');
  const limited = selectedTextsCount > 0;
  return (
    <div data-testid="selection-bar" data-limited={limited} className="flex items-center gap-2 text-sm flex-shrink-0 pb-3 border-b border-app-border-light">
      <button
        onClick={onSelectTexts}
        className="h-9 px-3 rounded text-sm font-medium transition-colors bg-app-brand text-white hover:bg-app-brand-hover shadow-sm flex-shrink-0"
      >
        {t('toolbar.selectTexts')}
      </button>
      <span
        className="text-app-text-primary truncate"
        data-testid="text-selection-status"
      >
        <span className="text-app-accent font-medium">
          {limited ? t('toolbar.textsCount', { total: selectedTextsCount.toLocaleString() }) : t('toolbar.allTexts')}
        </span>
      </span>
      {limited && onSaveCollection && (
        <button
          onClick={onSaveCollection}
          className="h-6 w-6 flex-shrink-0 bg-white border border-app-border-strong hover:bg-app-surface-variant text-app-text-primary rounded
                     flex items-center justify-center transition-colors"
          title={t('toolbar.saveAsCollection')}
          aria-label={t('toolbar.saveAsCollection')}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
          </svg>
        </button>
      )}
      {limited && onClearSelection && (
        <button
          onClick={onClearSelection}
          title={t('toolbar.clearSelectionTitle')}
          className="ms-auto px-3 py-1.5 flex-shrink-0 text-xs font-medium rounded bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
        >
          {t('toolbar.clearSelection')}
        </button>
      )}
    </div>
  );
}
