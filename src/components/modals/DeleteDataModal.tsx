import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';

interface DeleteDataModalProps {
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export function DeleteDataModal({ onConfirm, onCancel }: DeleteDataModalProps) {
  const { t } = useTranslation('system');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscape(isDeleting ? null : onCancel);

  async function handleConfirm() {
    setIsDeleting(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(String(err));
      setIsDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl w-[450px] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-app-border-light">
          <h2 className="text-lg font-semibold text-red-600 flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            {t('deleteData.title')}
          </h2>
        </div>

        {/* Body */}
        <div className="px-6 py-6">
          <p className="text-app-text-secondary mb-4">
            {t('deleteData.confirm')}
          </p>
          <p className="text-app-text-secondary mb-4">
            {t('deleteData.explanation')}
          </p>
          <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-700">
            <Trans t={t} i18nKey="deleteData.note" components={{ strong: <strong /> }} />
          </div>

          {error && (
            <div className="mt-4 bg-red-50 rounded-lg p-3 text-sm text-red-700">
              <Trans t={t} i18nKey="common.errorWith" values={{ error }} components={{ strong: <strong /> }} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-app-border-light flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isDeleting}
            className="px-4 py-2 rounded-md text-app-text-secondary hover:bg-app-surface-variant transition-colors disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
          <button
            onClick={handleConfirm}
            disabled={isDeleting}
            className="px-4 py-2 rounded-md bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {isDeleting ? (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                {t('deleteData.deleting')}
              </>
            ) : (
              t('deleteData.delete')
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
