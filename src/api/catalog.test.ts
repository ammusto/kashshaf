import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OnlineAPI, catalogUrl } from './online';

/**
 * The catalogue comes from the CDN, at the keyed name /health reports or,
 * from an older server, by its corpus version, and falls back to the API's
 * /books when the file is absent for
 * that version (4.3.0 was published before the catalogue existed), when
 * the CDN fails, or when /health gives no version.
 */

let urls: string[];
let cdnStatus: number;
let healthBody: unknown;

const ROWS = [{ id: 1, title: 'كتاب', author_id: 1, death_ah: 450, genre_id: 2, page_count: 3, token_count: 4, parts: 1 }];

beforeEach(() => {
  urls = [];
  cdnStatus = 200;
  healthBody = { corpus_version: '4.4.0' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/health')) return new Response(JSON.stringify(healthBody), { status: 200 });
      if (url.startsWith('https://cdn.kashshaf.com/')) {
        if (cdnStatus === -1) throw new TypeError('network down');
        return new Response(cdnStatus === 200 ? JSON.stringify(ROWS) : 'no', { status: cdnStatus });
      }
      if (url.endsWith('/books')) return new Response(JSON.stringify(ROWS.map((r) => ({ ...r, from: 'api' }))), { status: 200 });
      return new Response('{}', { status: 404 });
    })
  );
});

afterEach(() => vi.unstubAllGlobals());

const api = () => new OnlineAPI();

describe('the catalogue', () => {
  it('comes from the CDN at the corpus version /health reports, and /books is not asked', async () => {
    const rows = await api().getAllBooks();
    expect(rows).toEqual(ROWS);
    expect(urls.some((u) => u === catalogUrl('4.4.0'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/books'))).toBe(false);
  });

  it('comes from the file /health names by metadata.db hash, when it names one', async () => {
    healthBody = { corpus_version: '4.4.0', catalog: 'catalog/4.4.0/books.33774ec4c0d9.json' };
    expect(await api().getAllBooks()).toEqual(ROWS);
    expect(urls).toContain('https://cdn.kashshaf.com/catalog/4.4.0/books.33774ec4c0d9.json');
    expect(urls).not.toContain(catalogUrl('4.4.0'));
  });

  it('ignores a /health catalogue that is not a keyed catalogue path', async () => {
    healthBody = { corpus_version: '4.4.0', catalog: '../../evil.json' };
    expect(await api().getAllBooks()).toEqual(ROWS);
    expect(urls).toContain(catalogUrl('4.4.0'));
    expect(urls.some((u) => u.includes('evil'))).toBe(false);
  });

  it('falls back to /books when the file is absent for the version', async () => {
    cdnStatus = 404;
    const rows = await api().getAllBooks();
    expect(rows[0]).toMatchObject({ id: 1, from: 'api' });
  });

  it('falls back to /books when the CDN cannot be reached', async () => {
    cdnStatus = -1;
    expect((await api().getAllBooks())[0]).toMatchObject({ from: 'api' });
  });

  it('falls back to /books when /health has no usable version', async () => {
    healthBody = {};
    expect((await api().getAllBooks())[0]).toMatchObject({ from: 'api' });
    expect(urls.some((u) => u.startsWith('https://cdn.kashshaf.com/'))).toBe(false);
    healthBody = { corpus_version: '../x' };
    urls = [];
    expect((await api().getAllBooks())[0]).toMatchObject({ from: 'api' });
    expect(urls.some((u) => u.startsWith('https://cdn.kashshaf.com/'))).toBe(false);
  });
});

/**
 * The persons of a 5.0.0 corpus: the keyed file `/health.persons` names, the
 * API's `/persons` when the CDN fails, and nothing, without asking the CDN,
 * for a server that names no file (a corpus without persons).
 */
describe('the persons', () => {
  const PERSONS = [{ id: 10, name_ar: 'الجاحظ', name_lat_short: 'al-Jāḥiẓ', name_lat_full: null, death_ah: 255, death_uncertain: false }];
  const KEYED = 'catalog/5.0.0/persons.33774ec4c0d9.json';

  function stub(health: unknown, cdn: number) {
    urls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = String(input);
        urls.push(url);
        if (url.endsWith('/health')) return new Response(JSON.stringify(health), { status: 200 });
        if (url.startsWith('https://cdn.kashshaf.com/')) return new Response(cdn === 200 ? JSON.stringify(PERSONS) : 'no', { status: cdn });
        if (url.endsWith('/persons')) return new Response(JSON.stringify(PERSONS.map((p) => ({ ...p, from: 'api' }))), { status: 200 });
        return new Response('{}', { status: 404 });
      })
    );
  }

  it('come from the file /health names, and carry no links: the book rows have their person ids', async () => {
    stub({ corpus_version: '5.0.0', persons: KEYED }, 200);
    expect(await api().getPersons()).toEqual({ persons: PERSONS, links: [] });
    expect(urls).toContain(`https://cdn.kashshaf.com/${KEYED}`);
    expect(urls.some((u) => u.endsWith('/persons'))).toBe(false);
  });

  it('fall back to /persons when the file cannot be had', async () => {
    stub({ corpus_version: '5.0.0', persons: KEYED }, 404);
    expect((await api().getPersons()).persons[0]).toMatchObject({ id: 10, from: 'api' });
  });

  it('are none, and nothing is fetched, when /health names no file or not a keyed one', async () => {
    for (const persons of [undefined, '../../evil.json', 'catalog/5.0.0/books.33774ec4c0d9.json']) {
      stub({ corpus_version: '4.4.0', persons }, 200);
      expect(await api().getPersons()).toEqual({ persons: [], links: [] });
      expect(urls.filter((u) => !u.endsWith('/health'))).toEqual([]);
    }
  });
});
