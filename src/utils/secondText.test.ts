import { describe, it, expect } from 'vitest';
import { NO_SECOND, backSecond, clampShare, openSecond, type SecondText } from './secondText';

const text = (bookId: number, page: number): SecondText => ({
  bookId,
  anchor: { part_index: 0, page_id: page },
  clickedMatches: null,
  highlight: null,
});

describe('the second text', () => {
  it('opens with nothing to go back to', () => {
    const s = openSecond(NO_SECOND, text(7, 1), null);
    expect(s.current?.bookId).toBe(7);
    expect(s.previous).toBeNull();
  });

  it('keeps the text it replaces at the volume and page it was on, not where it was opened', () => {
    const first = openSecond(NO_SECOND, text(7, 1), null);
    const s = openSecond(first, text(8, 1), { part_index: 3, page_id: 240 });
    expect(s.current?.bookId).toBe(8);
    expect(s.previous).toEqual({ ...text(7, 1), anchor: { part_index: 3, page_id: 240 } });
  });

  it('goes back, and the text left becomes the one to come back to, at its page', () => {
    const two = openSecond(openSecond(NO_SECOND, text(7, 1), null), text(8, 1), { part_index: 0, page_id: 50 });
    const back = backSecond(two, { part_index: 1, page_id: 9 });
    expect(back.current).toEqual({ ...text(7, 1), anchor: { part_index: 0, page_id: 50 } });
    expect(back.previous).toEqual({ ...text(8, 1), anchor: { part_index: 1, page_id: 9 } });
    // With nothing before it, Back changes nothing.
    const one = openSecond(NO_SECOND, text(7, 1), null);
    expect(backSecond(one, null)).toBe(one);
  });

  it('keeps the pane between a quarter and three quarters of the width', () => {
    expect(clampShare(0.1)).toBe(0.25);
    expect(clampShare(0.9)).toBe(0.75);
    expect(clampShare(0.4)).toBe(0.4);
    expect(clampShare(NaN)).toBe(0.5);
  });
});
