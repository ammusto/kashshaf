import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';

interface ExperimentalModalProps {
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asked over Settings before the experimental features are shown. */
export function ExperimentalModal({ onConfirm, onCancel }: ExperimentalModalProps) {
  const { t } = useTranslation('system');
  useEscape(onCancel);
  const button = 'px-4 py-2 rounded-md text-sm font-medium transition-colors';
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="experimental-title"
        className="bg-white rounded-xl shadow-2xl w-[420px] max-w-[90vw]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="experimental-title" className="px-6 py-4 border-b border-app-border-light text-lg font-semibold text-app-text-primary">
          {t('settings.experimental.title')}
        </h2>
        <p className="px-6 py-5 text-sm text-app-text-primary leading-relaxed">{t('settings.experimental.notice')}</p>
        <div className="px-6 py-4 border-t border-app-border-light flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={`${button} text-app-text-secondary hover:bg-app-surface-variant`}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            autoFocus
            onClick={onConfirm}
            className={`${button} bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant`}
          >
            {t('settings.experimental.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}
