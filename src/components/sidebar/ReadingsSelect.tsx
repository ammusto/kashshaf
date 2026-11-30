import { useState } from 'react';
import type { ReadingsLevel } from '@kashshaf/shared';
import { InfoTooltip } from '../ui/InfoTooltip';

/** The three levels of a lemma or root term. */
const READINGS: { value: ReadingsLevel; label: string }[] = [
  { value: 'stored', label: 'First reading' },
  { value: 'likely', label: 'Likely readings' },
  { value: 'every', label: 'Every reading' },
];

/** What the "?" says, for a root term or a lemma term. */
export function readingsHelp(kind: 'root' | 'lemma'): string {
  const many = kind === 'root' ? 'roots' : 'lemmas';
  return `When a token has several possible ${many}, the analyzer chooses one, sometimes incorrectly. `
    + `You can include other possible ${many} here based on likelihood.`;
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
  const level = value ?? 'stored';
  const [open, setOpen] = useState(level !== 'stored');
  const chosen = READINGS.find((r) => r.value === level)?.label.toLowerCase();
  return (
    <div className="flex items-center gap-2 h-7" data-testid="readings-level">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="h-7 px-2 rounded border border-app-border-light bg-white text-xs text-app-text-primary
                   hover:bg-app-accent-light transition-colors"
      >
        {open ? 'Hide' : level === 'stored' ? 'Advanced' : `Advanced (${chosen})`}
      </button>
      {open && (
        <>
          <select
            value={level}
            onChange={(e) => onChange(e.target.value as ReadingsLevel)}
            aria-label="Readings to include"
            className="h-7 px-2 rounded border border-app-border-light bg-white text-xs text-app-text-primary
                       focus:outline-none focus:border-app-accent"
          >
            {READINGS.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
          <InfoTooltip content={readingsHelp(kind)} />
        </>
      )}
    </div>
  );
}
