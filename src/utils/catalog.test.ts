import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BookMetadata } from '../types';
import type { SearchAPI } from '../api';
import type { BookPerson, Person } from '@kashshaf/shared';
import {
  bookMatchesQuery,
  buildCatalogue,
  centuryOf,
  isLightRow,
  fetchFullBook,
  keyedAs,
  namesOf,
  normalizeBook,
  normalizeForCatalogSearch,
  resetFullRowCache,
  withExportFields,
} from './catalog';

/**
 * The light catalogue's helpers: the century the pipeline would have
 * stamped, what counts as a light row, the once-per-book full fetch, and
 * the export's one-request fill of its extra columns.
 */

const light = (id: number): BookMetadata => ({ id, title: `كتاب ${id}`, author_id: 1, death_ah: 450, genre_id: 2, page_count: 10, token_count: 100, parts: 1 });
const full = (id: number): BookMetadata => ({ ...light(id), corpus: 'shamela', original_id: `s${id}`, paginated: true, tags: '[]', metadata_json: '{}', citation_json: '{"title":"x"}' });

describe('centuryOf', () => {
  it('is the ceiling of the death year over 100, signed, and nothing for a year that is not known', () => {
    expect(centuryOf(450)).toBe(5);
    expect(centuryOf(500)).toBe(5);
    expect(centuryOf(501)).toBe(6);
    expect(centuryOf(1)).toBe(1);
    expect(centuryOf(-972)).toBe(-10);
    // 0 is the sources' "not known" (corpus 5.0.0), not year 0 of century 1.
    expect(centuryOf(0)).toBeUndefined();
    expect(centuryOf(null)).toBeUndefined();
    expect(centuryOf(undefined)).toBeUndefined();
  });
});

describe('isLightRow', () => {
  it('tells a catalogue row from a full one', () => {
    expect(isLightRow(light(1))).toBe(true);
    expect(isLightRow(full(1))).toBe(false);
    // A full row whose optional strings are null is still full.
    expect(isLightRow({ ...light(1), metadata_json: null as unknown as string, citation_json: null as unknown as string, tags: null as unknown as string })).toBe(false);
  });
});

describe('fetchFullBook', () => {
  beforeEach(() => resetFullRowCache());

  it('fetches a light row once and returns a full row as it is', async () => {
    const api = { getBook: vi.fn(async (id: number) => full(id)) } as unknown as SearchAPI;
    const a = await fetchFullBook(api, light(7));
    const b = await fetchFullBook(api, light(7));
    expect(a?.metadata_json).toBe('{}');
    expect(b).toBe(a);
    expect(api.getBook).toHaveBeenCalledTimes(1);
    await fetchFullBook(api, full(8));
    expect(api.getBook).toHaveBeenCalledTimes(1);
  });

  it('forgets a failed fetch so the next try asks again', async () => {
    const getBook = vi.fn<(id: number) => Promise<BookMetadata | null>>().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(full(7));
    const api = { getBook } as unknown as SearchAPI;
    await expect(fetchFullBook(api, light(7))).rejects.toThrow('down');
    expect((await fetchFullBook(api, light(7)))?.id).toBe(7);
    expect(getBook).toHaveBeenCalledTimes(2);
  });
});

describe('withExportFields', () => {
  it('fills the export columns of light rows in one request and leaves full rows alone', async () => {
    const getExportFields = vi.fn(async (ids: number[]) => ids.filter((id) => id !== 3).map((id) => ({ id, citation_json: `{"id":${id}}`, paginated: false, corpus: 'openiti', original_id: `o${id}` })));
    const api = { getExportFields } as unknown as SearchAPI;
    const out = await withExportFields(api, [light(1), full(2), light(3)]);
    expect(getExportFields).toHaveBeenCalledTimes(1);
    expect(getExportFields).toHaveBeenCalledWith([1, 3]);
    expect(out[0]).toMatchObject({ id: 1, citation_json: '{"id":1}', corpus: 'openiti', original_id: 'o1', paginated: false });
    expect(out[1]).toEqual(full(2));
    // Unknown to the server: keeps what it had.
    expect(out[2]).toEqual(light(3));
  });

  it('asks nothing when every row is full', async () => {
    const getExportFields = vi.fn();
    const api = { getExportFields } as unknown as SearchAPI;
    const rows = [full(1), full(2)];
    expect(await withExportFields(api, rows)).toBe(rows);
    expect(getExportFields).not.toHaveBeenCalled();
  });
});

/**
 * Corpus 5.0.0: authors are persons. One person may have had several author
 * ids in the sources and one author id several persons; the catalogue is
 * keyed by person, and falls back to the author ids of a corpus without persons.
 */
describe('buildCatalogue', () => {
  const persons: Person[] = [
    { id: 10, name_ar: 'الجاحظ', name_lat_short: 'al-Jāḥiẓ', name_lat_full: 'ʿAmr b. Baḥr al-Jāḥiẓ', death_ah: 255, death_uncertain: 0 },
    { id: 11, name_ar: 'أرسطو', name_lat_short: 'Arisṭū', name_lat_full: null, death_ah: -972, death_uncertain: 1 },
    { id: 12, name_ar: null, name_lat_short: 'Anon.', name_lat_full: null, death_ah: 0, death_uncertain: null },
    { id: 13, name_ar: 'لا كتاب له', name_lat_short: null, name_lat_full: null, death_ah: 300, death_uncertain: false },
  ];
  const authors: [number, string][] = [[1, 'عمرو بن بحر'], [2, 'الجاحظ'], [3, 'أرسطوطاليس']];

  it('shows the short Arabic name and keeps the full one, and finds a person by either', () => {
    const jahiz: Person = { ...persons[0], name_ar: 'عمرو بن بحر بن محبوب الكناني، أبو عثمان الجاحظ', name_ar_short: 'الجاحظ' };
    const c = buildCatalogue([{ ...light(1), persons: [10] }, { ...light(2), persons: [11] }], authors, [jahiz, persons[1]]);
    expect(c.entries.get(10)).toMatchObject({ name: 'الجاحظ', nameFull: 'عمرو بن بحر بن محبوب الكناني، أبو عثمان الجاحظ' });
    expect(c.authors.find(([id]) => id === 10)?.[1]).toBe('الجاحظ');
    expect(c.entries.get(10)?.search).toContain(normalizeForCatalogSearch('محبوب'));
    // Without a short name the full one is shown, and is not repeated as the full name.
    expect(c.entries.get(11)).toMatchObject({ name: 'أرسطو' });
    expect(c.entries.get(11)?.nameFull).toBeUndefined();
  });

  it('leaves a corpus without persons keyed by author id, its years made honest', () => {
    const rows = [light(1), { ...light(2), death_ah: 0 }, { ...light(3), death_ah: null as unknown as number }];
    const c = buildCatalogue(rows, authors);
    expect(c.byPerson).toBe(false);
    expect(c.authors).toBe(authors);
    expect(c.books.map((b) => [b.author_id, b.death_ah])).toEqual([[1, 450], [1, undefined], [1, undefined]]);
    expect(c.books[0].persons).toBeUndefined();
    // An author's year, before persons, is their earliest book's.
    expect(c.entries.get(1)).toMatchObject({ name: 'عمرو بن بحر', death_ah: 450, death_uncertain: false });
    expect(c.entries.get(2)?.death_ah).toBeUndefined();
  });

  it('keys each book by its first person, from the ids on the row (the web catalogue)', () => {
    const rows: BookMetadata[] = [
      { ...light(1), author_id: 1, death_ah: 255, persons: [10] },
      { ...light(2), author_id: 2, death_ah: 255, persons: [10] },
      { ...light(3), author_id: 3, death_ah: -972, persons: [11, 10], original_persons: [10] },
      { ...light(4), author_id: 9, death_ah: 0, persons: [12] },
    ];
    const c = buildCatalogue(rows, authors, persons);
    expect(c.byPerson).toBe(true);
    // Two author ids, one person.
    expect(c.books.map((b) => b.author_id)).toEqual([10, 10, 11, 12]);
    expect(c.books.map((b) => b.source_author_id)).toEqual([1, 2, 3, 9]);
    expect(c.books[2]).toMatchObject({ persons: [11, 10], original_persons: [10], death_ah: -972, death_uncertain: true });
    expect(c.books[0].death_uncertain).toBe(false);
    expect(c.books[3].death_ah).toBeUndefined();
    // The authors are the persons with a book, by their Arabic name, or the romanized one where there is none.
    expect(c.authors).toEqual([[10, 'الجاحظ'], [11, 'أرسطو'], [12, 'Anon.']]);
    expect(c.entries.get(11)).toMatchObject({ death_ah: -972, death_uncertain: true, nameLatShort: 'Arisṭū' });
    expect(c.entries.get(12)?.death_ah).toBeUndefined();
  });

  it('takes the ids from book_persons where the rows carry none (the desktop), in position order', () => {
    const links: BookPerson[] = [
      { book_id: 3, person_id: 10, role: 'author', position: 2 },
      { book_id: 3, person_id: 11, role: 'author', position: 1 },
      { book_id: 3, person_id: 10, role: 'original_author', position: 1 },
      { book_id: 1, person_id: 10, role: 'author', position: 1 },
      { book_id: 1, person_id: 99, role: 'author', position: 2 },
      { book_id: 1, person_id: 10, role: 'translator', position: 1 },
    ];
    const c = buildCatalogue([light(1), light(3), light(5)], authors, persons, links);
    expect(c.books[0]).toMatchObject({ author_id: 10, persons: [10], source_author_id: 1 });
    expect(c.books[0].original_persons).toBeUndefined();
    expect(c.books[1]).toMatchObject({ author_id: 11, persons: [11, 10], original_persons: [10] });
    // A book no person is linked to has no author here, not another person's id.
    expect(c.books[2]).toMatchObject({ persons: [], source_author_id: 1 });
    expect(c.books[2].author_id).toBeUndefined();
    expect(namesOf(c.books[1].persons?.slice(1), c.entries)).toEqual(['الجاحظ']);
  });

  it('keeps the catalogue key on a fetched full row, which knows only the source author id', () => {
    const c = buildCatalogue([{ ...light(1), author_id: 2, persons: [10] }], authors, persons);
    const fetched = { ...full(1), author_id: 2, death_ah: 0 };
    expect(keyedAs(c.books[0], fetched)).toMatchObject({ author_id: 10, source_author_id: 2, persons: [10], citation_json: '{"title":"x"}' });
    expect(keyedAs(c.books[0], fetched).death_ah).toBeUndefined();
    // A corpus without persons: the row as fetched.
    expect(keyedAs(light(1), full(1))).toEqual(full(1));
  });
});

describe('normalizeBook', () => {
  it('makes a year of null or 0 no year and leaves a good row as it is', () => {
    const good = light(1);
    expect(normalizeBook(good)).toBe(good);
    expect(normalizeBook({ ...good, death_ah: 0, century_ah: 0 })).toMatchObject({ death_ah: undefined, century_ah: undefined });
    expect(normalizeBook({ ...good, death_ah: -972, century_ah: -10 })).toMatchObject({ death_ah: -972, century_ah: -10 });
  });
});

describe('the catalogue search', () => {
  const persons: Person[] = [{ id: 10, name_ar: 'الجاحِظ', name_lat_short: 'al-Jāḥiẓ', name_lat_full: 'ʿAmr b. Baḥr al-Jāḥiẓ', death_ah: 255 }];
  const c = buildCatalogue([{ ...light(1), title: 'البيان والتبيين', persons: [10] }], [], persons);
  const found = (q: string) => bookMatchesQuery(c.books[0], normalizeForCatalogSearch(q), c.entries);

  it('folds romanized text: no diacritics, no ʿayn or hamza, any case', () => {
    expect(normalizeForCatalogSearch('ʿAmr b. Baḥr al-Jāḥiẓ')).toBe('amr b. bahr al-jahiz');
    expect(normalizeForCatalogSearch("Qur'ān")).toBe('quran');
  });

  it('leaves Arabic as the Arabic search has it', () => {
    expect(normalizeForCatalogSearch('الجاحِظ')).toBe('الجاحظ');
    expect(normalizeForCatalogSearch('إحياء')).toBe('احياء');
    expect(normalizeForCatalogSearch('مؤمن')).toBe('مومن');
  });

  it('finds a book by its title or by any name of its author, Arabic or romanized', () => {
    expect(found('البيان')).toBe(true);
    expect(found('الجاحظ')).toBe(true);
    expect(found('jahiz')).toBe(true);
    expect(found('Jāḥiẓ')).toBe(true);
    expect(found('amr b. bahr')).toBe(true);
    expect(found('ghazali')).toBe(false);
  });
});
