import { useTranslation } from 'react-i18next';

/**
 * The line at the top of a search form: what the form is for and, once the
 * form is no longer as it starts, a Clear Form button that puts it back.
 * Which form is showing (Boolean or Proximity, AND or OR) is not a change to
 * it; a word typed, a field added, a mode or a distance other than the one
 * it starts with is.
 */
export function FormHeader({ heading, changed, onClear }: { heading: string; changed: boolean; onClear: () => void }) {
  const { t } = useTranslation('search');
  return (
    <div className="flex items-center justify-between h-6 flex-shrink-0">
      <span className="text-xs font-semibold text-app-text-secondary uppercase tracking-wide">{heading}</span>
      {changed && (
        <button
          type="button"
          onClick={onClear}
          className="h-6 px-2 text-xs font-medium rounded bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
        >
          {t('form.reset')}
        </button>
      )}
    </div>
  );
}
