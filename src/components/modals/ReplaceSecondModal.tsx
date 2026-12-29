import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEscape } from '../../hooks/useEscape';
import { CANCEL_BUTTON } from '../ui/buttons';

/**
 * A second text is open, and another is about to take its place. Asked
 * once a time, until "Don't show again" is ticked.
 */
export function ReplaceSecondModal({ onReplace, onCancel }: { onReplace: (dontShowAgain: boolean) => void; onCancel: () => void }) {
  const { t } = useTranslation('app');
  const { t: tSystem } = useTranslation('system');
  const [dontShow, setDontShow] = useState(false);
  useEscape(onCancel);
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[70]" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-labelledby="replace-second-title"
        className="bg-white rounded-xl shadow-2xl w-[420px] max-w-[95vw] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="replace-second-title" className="text-base font-semibold text-app-text-primary text-center">
          {t('secondReplace.title')}
        </h3>
        <label className="mt-4 flex items-center justify-center gap-2 text-sm text-app-text-primary cursor-pointer">
          <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer" />
          {t('secondReplace.dontShow')}
        </label>
        <div className="mt-6 flex justify-center gap-3">
          <button type="button" onClick={onCancel} className={CANCEL_BUTTON}>
            {tSystem('common.cancel')}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => onReplace(dontShow)}
            className="h-9 min-w-24 px-5 text-sm font-medium bg-app-brand text-white rounded-md hover:bg-app-brand-hover shadow-sm transition-colors"
          >
            {t('secondReplace.replace')}
          </button>
        </div>
      </div>
    </div>
  );
}
