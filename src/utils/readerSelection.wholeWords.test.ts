import { describe, it, expect, beforeEach } from 'vitest';
import { selectWholeWords } from './readerSelection';

/**
 * The reader marks a partly selected word whole, so copying takes it whole:
 * the selection is widened to the first letter of its first word and the
 * last of its last.
 */
let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  // Four words, the third drawn in two spans, with spaces between them.
  root.innerHTML =
    '<div data-page-index="0">' +
    '<span data-token="0">قال</span> <span data-token="1">الفضيل</span> ' +
    '<span data-token="2">بن</span><span data-token="2">ـه</span> <span data-token="3">عياض</span>' +
    '</div>';
  document.body.appendChild(root);
});

const word = (token: number, nth = 0) => root.querySelectorAll(`[data-token="${token}"]`)[nth].firstChild as Text;

function select(start: Text, startOffset: number, end: Text, endOffset: number) {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
}

describe('copying a selection in the reader', () => {
  it('takes in the whole of a first and last word selected in part', () => {
    select(word(1), 3, word(3), 2);
    expect(selectWholeWords(root)).toBe('الفضيل بنـه عياض');
  });

  it('takes in every span of a word drawn in several', () => {
    select(word(0), 1, word(2, 0), 1);
    expect(selectWholeWords(root)).toBe('قال الفضيل بنـه');
  });

  it('leaves a selection of whole words as it is', () => {
    select(word(0), 0, word(1), 6);
    expect(selectWholeWords(root)).toBe('قال الفضيل');
  });

  it('is nothing without a selection in the reader', () => {
    window.getSelection()!.removeAllRanges();
    expect(selectWholeWords(root)).toBeNull();
  });
});
