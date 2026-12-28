import { describe, it, expect } from 'vitest';
import type { SearchResult } from '../types';
import { mergeCrossRows } from './crossRows';

/**
 * A page with a match inside it and a match running on to the next page
 * comes as two rows; they are drawn as one.
 */
const row = (page: number, matched: number[], crosses = false): SearchResult =>
  ({ id: 7, part_index: 0, page_id: page, part_label: '1', page_number: String(page), score: 1, body: 'نص', matched_token_indices: matched, crosses_page: crosses || undefined }) as unknown as SearchResult;

describe('one row a page', () => {
  it('merges a page\'s inside row and its crossing row, keeping the crossing one with both highlights', () => {
    const rows = [row(1, [3]), row(5, [40, 41, 42, 43, 44]), row(5, [42, 43, 44, 45], true), row(9, [2])];
    const out = mergeCrossRows(rows);
    expect(out.map((r) => r.page_id)).toEqual([1, 5, 9]);
    expect(out[1].crosses_page).toBe(true);
    expect(out[1].matched_token_indices).toEqual([40, 41, 42, 43, 44, 45]);
  });

  it('takes the place of whichever of the two came first', () => {
    const out = mergeCrossRows([row(5, [42, 43], true), row(5, [40, 41]), row(6, [1])]);
    expect(out.map((r) => [r.page_id, !!r.crosses_page])).toEqual([[5, true], [6, false]]);
  });

  it('leaves the rows as they are when no page has both', () => {
    const rows = [row(1, [3]), row(5, [42], true), row(6, [1])];
    expect(mergeCrossRows(rows)).toBe(rows);
  });

  it('gives the same merged row each time, so a list drawn again keeps it', () => {
    const rows = [row(5, [40]), row(5, [42], true)];
    expect(mergeCrossRows(rows)[0]).toBe(mergeCrossRows(rows)[0]);
  });
});
