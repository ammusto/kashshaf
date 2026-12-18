import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { VariantsForm } from '../../types/passage';
import { bareRoot, termColour } from '../../utils/passage';

interface PassageWordsProps {
  form: VariantsForm;
  labels: string[];
  /** Words `[from, to)` were chosen: one by a click, several by dragging over them or Shift+click. */
  onChoose: (from: number, to: number) => void;
  /** A word that is in a term already was clicked. */
  onOpenTerm: (termId: number) => void;
}

/** The highlighted passage as a row of words to choose from. */
export function PassageWords({ form, labels, onChoose, onOpenTerm }: PassageWordsProps) {
  const { t } = useTranslation('variants');
  const { words } = form.source;
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  // Kept beside the state: a quick drag ends before its last step has been rendered.
  const dragRef = useRef(drag);
  const moveDrag = (d: { from: number; to: number } | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  /** The last word clicked: where a Shift+click selects from. */
  const anchor = useRef<number | null>(null);
  const actions = useRef({ onChoose, onOpenTerm, form });
  actions.current = { onChoose, onOpenTerm, form };

  useEffect(() => {
    anchor.current = null;
  }, [form.id]);

  const choose = (a: number, b: number) => {
    const { form: now, onChoose: add, onOpenTerm: open } = actions.current;
    const [from, to] = [Math.min(a, b), Math.max(a, b) + 1];
    const term = now.terms.find((x) => x.from < to && from < x.to);
    if (to - from === 1 && term) open(term.id);
    else add(from, to);
    anchor.current = b;
  };

  // The drag may end anywhere.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onUp = () => {
      const d = dragRef.current;
      moveDrag(null);
      if (d) choose(d.from, d.to);
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [dragging]);

  const inDrag = (i: number) => drag !== null && i >= Math.min(drag.from, drag.to) && i <= Math.max(drag.from, drag.to);

  return (
    <div
      dir="rtl"
      role="group"
      aria-label={t('passage.heading')}
      className="flex flex-wrap gap-x-0.5 gap-y-1 max-h-52 overflow-y-auto p-2 rounded-lg border border-app-border-light bg-app-surface-variant select-none"
      data-testid="passage-words"
    >
      {words.map((w, i) => {
        const at = form.terms.findIndex((x) => i >= x.from && i < x.to);
        return (
          <button
            key={i}
            type="button"
            aria-pressed={at >= 0}
            title={at >= 0 ? labels[at] : [w.lemma, w.root && bareRoot(w.root)].filter(Boolean).join(' · ')}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              if (e.shiftKey && anchor.current !== null) choose(anchor.current, i);
              else moveDrag({ from: i, to: i });
            }}
            onMouseEnter={() => {
              if (dragRef.current) moveDrag({ ...dragRef.current, to: i });
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              choose(e.shiftKey && anchor.current !== null ? anchor.current : i, i);
            }}
            style={at >= 0 ? termColour(at) : undefined}
            className={`px-1 rounded font-arabic text-lg leading-snug cursor-pointer
                        ${inDrag(i) ? 'outline-2 outline-app-brand bg-white' : at >= 0 ? '' : 'text-app-text-primary hover:bg-white'}`}
          >
            {w.surface}
          </button>
        );
      })}
    </div>
  );
}
