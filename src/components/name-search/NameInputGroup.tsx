import { useTranslation } from 'react-i18next';
import { InfoTooltip } from '../ui/InfoTooltip';

interface KunyaGroupProps {
  kunyas: string[];
  laqab: string;
  onKunyaChange: (index: number, value: string) => void;
  onAddKunya: () => void;
  onRemoveKunya: (index: number) => void;
  onLaqabChange: (value: string) => void;
}

export function KunyaGroup({
  kunyas,
  laqab,
  onKunyaChange,
  onAddKunya,
  onRemoveKunya,
  onLaqabChange,
}: KunyaGroupProps) {
  const { t } = useTranslation('search');
  return (
    <div className="flex-[2.5] min-w-[180px] space-y-2">
      <div className="space-y-1.5">
        {kunyas.map((kunya, index) => (
          <div key={index} className="flex gap-1.5 items-center">
            <input
              type="text"
              dir="rtl"
              value={kunya}
              onChange={(e) => onKunyaChange(index, e.target.value)}
              placeholder={t('names.kunyaPlaceholder')}
              className="flex-1 min-w-0 h-10 px-3 rounded-md border border-app-border-medium
                       focus:outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent-light
                       text-right font-arabic bg-white text-lg"
            />
            {index > 0 && (
              <button
                onClick={() => onRemoveKunya(index)}
                className="w-7 h-7 flex items-center justify-center rounded
                         bg-red-50 text-red-500 hover:bg-red-100 transition-colors flex-shrink-0"
                title={t('form.remove')}
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>

      {kunyas.length < 2 && (
        <button
          onClick={onAddKunya}
          className="px-2.5 py-1 text-xs font-medium rounded bg-app-surface-variant
                   hover:bg-app-accent-light text-app-text-secondary transition-colors"
        >
          {t('names.addKunya')}
        </button>
      )}

      {/* The laqab: one, searched before the kunya and after it. */}
      <div className="flex gap-1.5 items-center">
        <input
          type="text"
          dir="rtl"
          value={laqab}
          onChange={(e) => onLaqabChange(e.target.value)}
          placeholder={t('names.laqabPlaceholder')}
          aria-label={t('names.laqabPlaceholder')}
          className="flex-1 min-w-0 h-10 px-3 rounded-md border border-app-border-medium
                   focus:outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent-light
                   text-right font-arabic bg-white text-lg"
        />
        <InfoTooltip content={t('names.laqabHelp')} />
      </div>
    </div>
  );
}

interface NasabGroupProps {
  nasab: string;
  onNasabChange: (value: string) => void;
}

export function NasabGroup({
  nasab,
  onNasabChange,
}: NasabGroupProps) {
  const { t } = useTranslation('search');
  return (
    <div className="flex-[4] min-w-[200px] space-y-2">
      <div className="flex gap-1.5 items-center">
        <input
          type="text"
          dir="rtl"
          value={nasab}
          onChange={(e) => onNasabChange(e.target.value)}
          placeholder={t('names.nasabPlaceholder')}
          className="flex-1 min-w-0 h-10 px-3 rounded-md border border-app-border-medium
                   focus:outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent-light
                   text-right font-arabic bg-white text-lg"
        />
        <InfoTooltip content={t('names.nasabHelp')} />
      </div>

    </div>
  );
}

interface NisbaGroupProps {
  nisbas: string[];
  shuhra: string;
  showShuhra: boolean;
  onNisbaChange: (index: number, value: string) => void;
  onAddNisba: () => void;
  onRemoveNisba: (index: number) => void;
  onShuhraChange: (value: string) => void;
  onToggleShuhra: () => void;
}

export function NisbaGroup({
  nisbas,
  shuhra,
  showShuhra,
  onNisbaChange,
  onAddNisba,
  onRemoveNisba,
  onShuhraChange,
  onToggleShuhra,
}: NisbaGroupProps) {
  const { t } = useTranslation('search');
  return (
    <div className="flex-[2.5] min-w-[180px] space-y-2">
      <div className="space-y-1.5">
        {nisbas.map((nisba, index) => (
          <div key={index} className="flex gap-1.5 items-center">
            <input
              type="text"
              dir="rtl"
              value={nisba}
              onChange={(e) => onNisbaChange(index, e.target.value)}
              placeholder={t('names.nisbaPlaceholder')}
              className="flex-1 min-w-0 h-10 px-3 rounded-md border border-app-border-medium
                       focus:outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent-light
                       text-right font-arabic bg-white text-lg"
            />
            {index === 0 && (
              <InfoTooltip content={t('names.nisbaHelp')} />
            )}
            {index > 0 && (
              <button
                onClick={() => onRemoveNisba(index)}
                className="w-7 h-7 flex items-center justify-center rounded
                         bg-red-50 text-red-500 hover:bg-red-100 transition-colors flex-shrink-0"
                title={t('form.remove')}
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-2 flex-wrap">
        <button
          onClick={onAddNisba}
          className="px-2.5 py-1 text-xs font-medium rounded bg-app-surface-variant
                   hover:bg-app-accent-light text-app-text-secondary transition-colors"
        >
          {t('names.addNisba')}
        </button>

        {!showShuhra && (
          <button
            onClick={onToggleShuhra}
            className="px-2.5 py-1 text-xs font-medium rounded bg-app-surface-variant
                     hover:bg-app-accent-light text-app-text-secondary transition-colors"
          >
            {t('names.addShuhra')}
          </button>
        )}
      </div>

      {showShuhra && (
        <div className="flex gap-1.5 items-center pt-1">
          <input
            type="text"
            dir="rtl"
            value={shuhra}
            onChange={(e) => onShuhraChange(e.target.value)}
            placeholder={t('names.shuhraPlaceholder')}
            className="flex-1 min-w-0 h-10 px-3 rounded-md border border-app-border-medium
                     focus:outline-none focus:border-app-accent focus:ring-2 focus:ring-app-accent-light
                     text-right font-arabic bg-white text-sm"
          />
          <InfoTooltip content={t('names.shuhraHelp')} />
          <button
            onClick={onToggleShuhra}
            className="w-7 h-7 flex items-center justify-center rounded
                     bg-red-50 text-red-500 hover:bg-red-100 transition-colors flex-shrink-0"
            title={t('names.removeShuhra')}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

/** One of the form's looser forms, off unless ticked: with the others under Advanced options. */
export function NameOption({ checked, onChange, label, help }: { checked: boolean; onChange: (value: boolean) => void; label: string; help: string }) {
  return (
    <label className="flex items-center gap-1.5 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-3.5 h-3.5 rounded accent-app-accent cursor-pointer"
      />
      <span className="text-xs text-app-text-primary">{label}</span>
      <InfoTooltip content={help} />
    </label>
  );
}
