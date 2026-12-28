import type { ReactNode } from 'react';
import { findPageMarks, hiddenRanges, attachRanges, type HeadingRange } from '@kashshaf/shared';
import type { EditorMarks } from './fontSizes';

/**
 * The editors' marks as the reader and the result rows draw them.
 *
 * `markCodes` gives a code a character: 0 none, 1 note, 2 rule, 3 not
 * drawn. A range that holds any character of a word is refused whole: a
 * mark never takes a word with it, so no token index can move.
 *
 *   small    a note is raised onto its word (the space between them is not
 *            drawn, nor the brackets around it), a rule is muted;
 *   hidden   neither is drawn, nor the space that stood only for them;
 *   source   everything as written.
 */
const CLOSER: Record<string, string> = { '(': ')', '[': ']', '«': '»' };

export function markCodes(plain: string, charToToken: (number | null)[], headings: HeadingRange[], mode: EditorMarks): Uint8Array | null {
  if (mode === 'source') return null;
  const marks = findPageMarks(plain, headings);
  if (marks.length === 0) return null;
  const codes = new Uint8Array(plain.length);
  const holdsWord = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (charToToken[i] !== null) return true;
    return false;
  };
  if (mode === 'hidden') {
    for (const { start, end } of hiddenRanges(plain, marks)) {
      if (!holdsWord(start, end)) codes.fill(3, start, end);
    }
    return codes;
  }
  // Small: each mark, and for a note the space before it. A mark that is
  // refused keeps its space.
  const taken = marks.filter((m) => !holdsWord(m.start, m.end));
  for (const m of taken) {
    codes.fill(m.kind === 'note' ? 1 : 2, m.start, m.end);
    // A marker in brackets is drawn without them: (1), [1] and «1» are all a raised 1.
    if (m.kind === 'note' && CLOSER[plain[m.start]] === plain[m.end - 1]) {
      let inner = m.start + 1;
      while (inner < m.end - 1 && plain[inner] === ' ') inner++;
      let innerEnd = m.end - 1;
      while (innerEnd > inner && plain[innerEnd - 1] === ' ') innerEnd--;
      codes.fill(3, m.start, inner);
      codes.fill(3, innerEnd, m.end);
    }
  }
  for (const { start, end } of attachRanges(plain, taken)) {
    if (!holdsWord(start, end)) codes.fill(3, start, end);
  }
  return codes;
}

/** `text[from, to)` with its marks drawn: for text that is not drawn word by word. */
export function markedText(text: string, from: number, to: number, codes: Uint8Array | null, key: string): ReactNode[] {
  if (codes === null) return from < to ? [text.slice(from, to)] : [];
  const out: ReactNode[] = [];
  let start = from;
  for (let i = from + 1; i <= to; i++) {
    if (i < to && codes[i] === codes[start]) continue;
    const piece = text.slice(start, i);
    const code = codes[start];
    if (code === 0) out.push(piece);
    else if (code === 1) out.push(<sup key={`${key}-${start}`} data-mark="note">{piece}</sup>);
    else if (code === 2) out.push(<span key={`${key}-${start}`} data-mark="rule">{piece}</span>);
    start = i;
  }
  return out;
}
