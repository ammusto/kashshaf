import type { SearchResult } from '../types';

/**
 * One row a page.
 *
 * A match that runs over a page break comes as a row of its own, on the
 * page it begins on. When that page also has a match inside it, the engine
 * sends two rows for the one page: `أبو منصور معمر بن أحمد` at its foot,
 * and `معمر بن أحمد بن | محمد` running on to the next, which is the same
 * name read twice. The two are drawn as one: the row that crosses the
 * break, with the other's highlights added to its own.
 *
 * The rows as fetched are left as they are (paging counts them); this is
 * for drawing. A merged row is made once and kept, so it is the same object
 * every time the list is drawn.
 */
const merged = new WeakMap<SearchResult, { with: SearchResult; row: SearchResult }>();

const pageOf = (r: SearchResult) => `${r.id}|${r.part_index}|${r.page_id}`;

export function mergeCrossRows(rows: readonly SearchResult[]): SearchResult[] {
  // The page each crossing row begins on, and the row inside that page, where there is one.
  const crossing = new Map<string, SearchResult>();
  for (const r of rows) if (r.crosses_page && !crossing.has(pageOf(r))) crossing.set(pageOf(r), r);
  if (crossing.size === 0) return rows as SearchResult[];
  const inside = new Map<string, SearchResult>();
  for (const r of rows) if (!r.crosses_page && crossing.has(pageOf(r)) && !inside.has(pageOf(r))) inside.set(pageOf(r), r);
  if (inside.size === 0) return rows as SearchResult[];

  const out: SearchResult[] = [];
  const drawn = new Set<string>();
  for (const r of rows) {
    const key = pageOf(r);
    const other = inside.get(key);
    if (!other) {
      out.push(r);
      continue;
    }
    // The first of the page's rows stands for both.
    if (drawn.has(key)) continue;
    drawn.add(key);
    const cross = crossing.get(key)!;
    const kept = merged.get(cross);
    if (kept && kept.with === other) {
      out.push(kept.row);
      continue;
    }
    const indices = [...new Set([...(cross.matched_token_indices ?? []), ...(other.matched_token_indices ?? [])])].sort((a, b) => a - b);
    const row = { ...cross, matched_token_indices: indices };
    merged.set(cross, { with: other, row });
    out.push(row);
  }
  return out;
}
