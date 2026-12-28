import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { buildCharToTokenMap, readBody } from '@kashshaf/shared';
import { PageView, toRuns } from './PageView';
import { markCodes } from '../../utils/editorMarks';
import { FONT_SIZE_DEFAULTS, applyFontSizes, type EditorMarks } from '../../utils/fontSizes';
import type { Token } from '../../types';

/**
 * The reader draws the editors' marks small, leaves them out, or shows them
 * as the source has them. Whichever it is, the words are the same words
 * with the same token indices: only what stands between them is drawn
 * differently.
 */
const BODY = 'قال الشيخ (1) ثم ذكر مجاهد٢، وزاد.\nـــــــــــــــ\nوقال آخر';

function tokensOf(body: string): Token[] {
  const { plain } = readBody(body);
  const map = buildCharToTokenMap(plain);
  const out: Token[] = [];
  for (let i = 0; i < plain.length; i++) {
    const idx = map[i];
    if (idx === null) continue;
    if (!out[idx]) out[idx] = { idx, surface: '', lemma: '', root: null, pos: 'noun' } as unknown as Token;
    out[idx].surface += plain[i];
  }
  return out;
}

function page(mode: EditorMarks, matched: number[] = []) {
  act(() => applyFontSizes({ ...FONT_SIZE_DEFAULTS, editorMarks: mode }));
  return render(
    <PageView
      index={0}
      body={BODY}
      tokens={tokensOf(BODY)}
      matched={matched}
      label="1"
      startsPart={false}
      partLabel=""
      onWordClick={() => {}}
      onMeasure={() => {}}
      onMount={() => {}}
    />
  );
}

const text = () => screen.getByTestId('page-text');
const words = () => [...text().querySelectorAll('[data-token]')].map((el) => `${el.getAttribute('data-token')}:${el.textContent}`);

beforeEach(() => {
  applyFontSizes(FONT_SIZE_DEFAULTS);
});

describe('the editors\' marks in the reader', () => {
  it('small, the default: markers are superscripts and a rule is marked, the text all there', () => {
    page('small');
    expect([...text().querySelectorAll('sup[data-mark="note"]')].map((el) => el.textContent)).toEqual(['1', '٢']);
    expect(text().querySelectorAll('[data-mark="rule"]')).toHaveLength(1);
    // A marker is raised onto its word: neither the space that stood between them nor its brackets are drawn.
    expect(text().textContent).toBe(BODY.replace('الشيخ (1)', 'الشيخ1'));
  });

  it('hidden: the marks are not drawn, and no space or empty line is left for them', () => {
    page('hidden');
    expect(text().querySelector('[data-mark]')).toBeNull();
    expect(text().textContent).toBe('قال الشيخ ثم ذكر مجاهد، وزاد.\nوقال آخر');
  });

  it('as in the source: nothing is marked', () => {
    page('source');
    expect(text().querySelector('[data-mark]')).toBeNull();
    expect(text().textContent).toBe(BODY);
  });

  it('the words and their token indices are the same in all three modes', () => {
    const seen = (['small', 'hidden', 'source'] as const).map((mode) => {
      const { unmount } = page(mode);
      const w = words();
      unmount();
      return w;
    });
    expect(seen[0]).toEqual(seen[2]);
    expect(seen[1]).toEqual(seen[2]);
    expect(seen[2]).toHaveLength(8);
  });

  it('a highlight is on the same words in all three modes', () => {
    const highlighted = (mode: EditorMarks) => {
      const { unmount } = page(mode, [1, 4]);
      const out = [...text().querySelectorAll('[data-highlight="true"]')].map((el) => el.textContent);
      unmount();
      return out;
    };
    expect(highlighted('small')).toEqual(['الشيخ', 'مجاهد']);
    expect(highlighted('hidden')).toEqual(['الشيخ', 'مجاهد']);
    expect(highlighted('source')).toEqual(['الشيخ', 'مجاهد']);
  });

  it('changing the setting redraws an open page', () => {
    page('small');
    expect(text().querySelectorAll('sup[data-mark="note"]')).toHaveLength(2);
    act(() => applyFontSizes({ ...FONT_SIZE_DEFAULTS, editorMarks: 'hidden' }));
    expect(text().querySelector('[data-mark]')).toBeNull();
  });

  it('a range that holds a word is refused, whatever the rule found', () => {
    const plain = 'كلمة (1) كلمة';
    const map = buildCharToTokenMap(plain);
    // Pretend the marker's characters belonged to a word.
    const lying = map.map((t, i) => (i >= 5 && i < 8 ? 0 : t));
    expect(markCodes(plain, lying, [], 'small')?.some((c) => c !== 0)).toBe(false);
    expect(toRuns(plain, map, new Set(), new Set(), [], markCodes(plain, map, [], 'small')).filter((r) => r.mark === 'note').map((r) => r.text)).toEqual(['1']);
  });
});

describe('a marker in brackets, drawn small', () => {
  it('is drawn without them, whatever they are', () => {
    const plain = 'كلمة (1) كلمة [2] كلمة «3» كلمة ( 4 ) كلمة (*) كلمة';
    const map = buildCharToTokenMap(plain);
    const runs = toRuns(plain, map, new Set(), new Set(), [], markCodes(plain, map, [], 'small'));
    expect(runs.filter((r) => r.mark === 'note').map((r) => r.text)).toEqual(['1', '2', '3', '4', '*']);
    expect(runs.filter((r) => r.mark !== 'hidden').map((r) => r.text).join('')).toBe('كلمة1 كلمة2 كلمة3 كلمة4 كلمة* كلمة');
  });

  it('a folio is left as written: its letter is a word of the corpus, and a mark never takes a word', () => {
    const plain = 'كلمة [49 و] كلمة';
    const map = buildCharToTokenMap(plain);
    expect(markCodes(plain, map, [], 'small')?.some((c) => c !== 0)).toBe(false);
    expect(markCodes(plain, map, [], 'hidden')?.some((c) => c !== 0)).toBe(false);
  });
});
