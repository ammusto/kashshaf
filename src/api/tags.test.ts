import { describe, it, expect, vi, afterEach } from 'vitest';
import { OnlineAPI } from './online';

/**
 * The web app asks the API for the tags once. A server from before tags
 * answers 404: that is a corpus without tags, never an error the user sees.
 */
function respond(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })));
}

afterEach(() => vi.unstubAllGlobals());

describe('the tag catalogue over the API', () => {
  it('is what /tags sends', async () => {
    respond(200, { tags: [{ id: 1, dimension: 'form', slug: 'a', label: 'A' }], books: [[5, 0, 1]], relations: [] });
    const data = await new OnlineAPI().getTagCatalog();
    expect(data.tags).toHaveLength(1);
    expect(data.books).toEqual([[5, 0, 1]]);
  });

  it.each([
    [404, { error: 'not found' }],
    [500, { error: 'boom' }],
    [200, []],
    [200, { tags: 'nonsense' }],
  ])('is empty when the server answers %s %j', async (status, body) => {
    respond(status, body);
    expect(await new OnlineAPI().getTagCatalog()).toEqual({ tags: [], books: [], relations: [] });
  });
});
