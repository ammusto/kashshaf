import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';

interface SearchInTextModalProps {
  /** The text in the reader, or the collection, for the heading. */
  bookTitle: string;
  /** The heading and the question, when they are not Search in Text's own. */
  title?: string;
  prompt?: string;
  /** Adds this text to the selection as it stands. */
  onAdd: () => void;
  /** Replaces the selection with this text alone. */
  onClear: () => void;
  /** Cancel, Escape and the backdrop: nothing changes. */
  onClose: () => void;
}

/**
 * Search in Text with a selection already made: the person chooses whether
 * this text joins it or replaces it. Shown only when there is a selection;
 * with none, the reader sets the text as the selection and asks nothing.
 */
export function SearchInTextModal({ bookTitle, title, prompt, onAdd, onClear, onClose }: SearchInTextModalProps) {
  const { t } = useTranslation('catalog');
  useEscape(onClose);

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      data-testid="search-in-text-backdrop"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-in-text-title"
        className="bg-white rounded-xl shadow-2xl w-[520px] max-w-[90vw]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-app-border-light">
          <h2 id="search-in-text-title" className="text-lg font-semibold text-app-text-primary">
            {title ?? t('searchInText.title')}
          </h2>
          <p className="text-2xl leading-relaxed text-app-text-primary font-arabic text-center mt-3 line-clamp-2" dir="auto">
            {bookTitle}
          </p>
        </div>
        <div className="px-6 py-5">
          <p className="text-app-text-primary leading-relaxed">
            {prompt ?? t('searchInText.prompt')}
          </p>
        </div>
        <div className="px-6 py-4 border-t border-app-border-light flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md text-sm font-medium text-app-text-secondary
                       hover:bg-app-surface-variant transition-colors"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="px-4 py-2 rounded-md text-sm font-medium bg-app-surface-variant text-app-text-primary
                       border border-app-border-light hover:bg-app-accent-light hover:text-app-accent transition-colors"
          >
            {t('searchInText.clearSelection')}
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="px-4 py-2 rounded-md text-sm font-medium bg-white border border-app-border-strong text-app-text-primary
                       hover:bg-app-surface-variant transition-colors shadow-sm"
          >
            {t('searchInText.addToSelection')}
          </button>
        </div>
      </div>
    </div>
  );
}
