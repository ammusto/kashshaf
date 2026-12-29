import { useTranslation } from 'react-i18next';
import { CANCEL_BUTTON } from '../ui/buttons';
import { CornerClose } from '../ui/buttons';
import { useEscape } from '../../hooks/useEscape';
import { BUG_EMAIL, REPO_URL } from '../../utils/bugReport';
import { openExternal } from '../../utils/openExternal';

interface AboutModalProps {
  onClose: () => void;
  version: string;
  target: 'desktop' | 'web';
  /** The installed corpus, or null (online mode, no corpus). */
  corpusVersion: string | null;
}

/** Kashshāf: what it is, what version, on what, and where it lives. */
export function AboutModal({ onClose, version, target, corpusVersion }: AboutModalProps) {
  const { t } = useTranslation('system');
  useEscape(onClose);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-[420px] max-w-[95vw] flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="about-title">
        <div className="px-6 py-4 border-b border-app-border-light flex items-center justify-between">
          <h2 id="about-title" className="text-lg font-semibold text-app-text-primary">{t('about.title')}</h2>
          <CornerClose onClick={onClose} />
        </div>
        <div className="px-6 py-5 space-y-2 text-sm text-app-text-primary">
          <p className="text-base font-semibold">{t('about.productName')}</p>
          <p data-testid="about-version">
            {target === 'web' ? t('about.versionWeb', { version }) : t('about.versionDesktop', { version })}
          </p>
          {/* The web app reads the server's corpus: there is none to install, and nothing to say about it. */}
          {target !== 'web' && (
            <p data-testid="about-corpus">{corpusVersion ? t('about.corpus', { version: corpusVersion }) : t('about.corpusNotInstalled')}</p>
          )}
          <p>
            <button onClick={() => openExternal(REPO_URL)} className="text-app-accent hover:underline">
              github.com/ammusto/kashshaf
            </button>
          </p>
          <p className="select-all text-app-text-secondary">{BUG_EMAIL}</p>
          <p className="text-app-text-secondary">© Antonio Musto 2026</p>
        </div>
        <div className="px-6 py-4 border-t border-app-border-light flex justify-end">
          <button onClick={onClose} className={CANCEL_BUTTON}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
