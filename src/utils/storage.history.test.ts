import { beforeEach, describe, expect, it } from 'vitest';
import { webAddToHistory as add, webGetSearchHistory as get } from './storage';

describe('the search history', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the last 100 Variants searches apart from the last 100 others', async () => {
    for (let i = 0; i < 105; i++) await add('variants', `v${i}`, `v${i}`, 0, null);
    for (let i = 0; i < 105; i++) await add('boolean', `b${i}`, `b${i}`, 0, null);
    const variants = await get(100, 'variants');
    expect(variants).toHaveLength(100);
    expect([variants[0].query_data, variants[99].query_data]).toEqual(['v104', 'v5']);
    const all = await get();
    expect(all).toHaveLength(200);
    expect(all[99].query_data).toBe('b5');
  });

  it('lists a Variants search run again once, at the front; others as before', async () => {
    for (const q of ['a', 'b', 'a']) await add('variants', q, q, 0, null);
    expect((await get(100, 'variants')).map((e) => e.query_data)).toEqual(['a', 'b']);
    for (const q of ['a', 'b', 'a']) await add('boolean', q, q, 0, null);
    expect((await get(100, 'boolean')).map((e) => e.query_data)).toEqual(['a', 'b', 'a']);
  });
});
