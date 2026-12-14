import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';
import type { ReadingsLevel } from '@kashshaf/shared';
import { InfoTooltip } from '../ui/InfoTooltip';

/** The three levels of a lemma or root term; each labelled `readings.levels.<value>`. */
const READINGS: ReadingsLevel[] = ['stored', 'likely', 'every'];

/** What the "?" says, for a root term or a lemma term. */
export function readingsHelp(kind: 'root' | 'lemma'): string {
  return kind === 'root' ? i18n.t('search:readings.help.root') : i18n.t('search:readings.help.lemma');
}

interface ReadingsSelectProps {
  /** The level chosen; absent is the first reading. */
  value: ReadingsLevel | undefined;
  onChange: (level: ReadingsLevel) => void;
  /** Which mode the term is in: the explanation names roots or lemmas. */
  kind?: 'root' | 'lemma';
}

/**
 * How far a lemma or root term reaches into the readings that tied in the
 * tagger. Folded behind an "Advanced" button: clicked, the levels and the "?"
 * that explains them appear beside it and the button reads "Hide". It starts
 * open when the term already asks for more than the first reading, and a
 * level hidden again stays named on the button, so nothing applies unseen.
 */
export function ReadingsSelect({ value, onChange, kind = 'root' }: ReadingsSelectProps) {
  const { t } = useTranslation('search');
  const level = value ?? 'stored';
  const [open, setOpen] = useState(level !== 'stored');
  const chosen = t(`readings.levels.${level}`).toLowerCase();
  return (
    <div className="flex items-center gap-2 h-7" data-testid="readings-level">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="h-7 px-2 rounded border border-app-border-light bg-white text-xs text-app-text-primary
                   hover:bg-app-accent-light transition-colors"
      >
        {open ? t('readings.hide') : level === 'stored' ? t('readings.advanced') : t('readings.advancedWithLevel', { level: chosen })}
      </button>
      {open && (
        <>
          <select
            value={level}
            onChange={(e) => onChange(e.target.value as ReadingsLevel)}
            aria-label={t('readings.selectLabel')}
            className="h-7 px-2 rounded border border-app-border-light bg-white text-xs text-app-text-primary
                       focus:outline-none focus:border-app-accent"
          >
            {READINGS.map((r) => (
              <option key={r} value={r}>{t(`readings.levels.${r}`)}</option>
            ))}
          </select>
          <InfoTooltip content={readingsHelp(kind)} />
        </>
      )}
    </div>
  );
}
