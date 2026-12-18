import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import type { AppUpdateStatus } from '../../types';

interface AppUpdateModalProps {
  updateStatus: AppUpdateStatus;
  /** Called when user clicks Update */
  onUpdate: () => void;
  /** Called when user clicks Skip */
  onSkip: (doNotShowAgain: boolean) => void;
}

export function AppUpdateModal({
  updateStatus,
  onUpdate,
  onSkip,
}: AppUpdateModalProps) {
  const { t } = useTranslation('system');
  const [doNotShowAgain, setDoNotShowAgain] = useState(false);

  const isRequired = updateStatus.update_required;
  useEscape(isRequired ? null : () => onSkip(doNotShowAgain));

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl shadow-2xl w-[450px] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-app-border-light">
          <h2 className={`text-lg font-semibold flex items-center gap-2 ${isRequired ? 'text-red-600' : 'text-app-text-primary'}`}>
            {isRequired ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            ) : (
              <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            )}
            {isRequired ? t('appUpdate.titleRequired') : t('appUpdate.titleAvailable')}
          </h2>
        </div>

        {/* Body */}
        <div className="px-6 py-6">
          {isRequired ? (
            <>
              <p className="text-app-text-secondary mb-4">
                <Trans
                  t={t}
                  i18nKey="appUpdate.requiredUnsupported"
                  values={{ version: updateStatus.current_version }}
                  components={{ strong: <strong /> }}
                />
              </p>
              <p className="text-app-text-secondary mb-4">
                <Trans
                  t={t}
                  i18nKey="appUpdate.requiredPleaseUpdate"
                  values={{ version: updateStatus.latest_version }}
                  components={{ strong: <strong /> }}
                />
              </p>
            </>
          ) : (
            <>
              <p className="text-app-text-secondary mb-4">
                {t('appUpdate.availableRecommended')}
              </p>
              <p className="text-app-text-secondary mb-4">
                <Trans
                  t={t}
                  i18nKey="appUpdate.versions"
                  values={{ current: updateStatus.current_version, latest: updateStatus.latest_version }}
                  components={{ strong: <strong />, br: <br /> }}
                />
              </p>
            </>
          )}

          <div className="text-sm text-app-text-secondary mb-4">
            <a
              href="https://github.com/ammusto/kashshaf/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              className="text-app-accent hover:underline"
            >
              {t('appUpdate.whatsNew')}
            </a>
          </div>

          {/* Do not show again checkbox - only for optional updates */}
          {!isRequired && (
            <label className="flex items-center gap-2 text-sm text-app-text-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={doNotShowAgain}
                onChange={(e) => setDoNotShowAgain(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-app-accent focus:ring-app-accent"
              />
              {t('common.doNotShowAgain')}
            </label>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-app-border-light flex justify-end gap-3">
          {!isRequired && (
            <button
              onClick={() => onSkip(doNotShowAgain)}
              className="px-4 py-2 rounded-md text-app-text-secondary hover:bg-app-surface-variant transition-colors"
            >
              {t('appUpdate.skip')}
            </button>
          )}
          <button
            onClick={onUpdate}
            className="px-6 py-2.5 rounded-md bg-white border border-app-border-strong text-app-text-primary hover:bg-app-surface-variant transition-colors font-medium"
          >
            {t('common.update')}
          </button>
        </div>
      </div>
    </div>
  );
}
