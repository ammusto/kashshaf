import type { BookMetadata } from '../types';
import type { SearchAPI } from '../api';
import type { BookPerson, Person } from '@kashshaf/shared';
import { normalizeArabicForSearch } from '@kashshaf/shared';
import { knownYear, type Year } from './years';

export { centuryOf } from './years';

/**
 * The light catalogue (0.8.2): `/books` carries the eight fields the
 * search form, the filters, the browse table and the result rows need —
 * `id`, `title`, `author_id`, `death_ah`, `genre_id`, `page_count`,
 * `token_count`, `parts` — for in-corpus books only. Everything else is
 * fetched for one book when its detail view opens (`getBook`), or for many
 * at once for the metadata export (`getExportFields`). Desktop offline
 * still returns full rows from metadata.db, which are a superset.
 */

/** A row from the light catalogue: the on-open fields have not been fetched. */
export function isLightRow(book: BookMetadata): boolean {
  return book.metadata_json === undefined && book.citation_json === undefined && book.tags === undefined;
}

/** The per-book cache of full rows, by corpus: a row never changes within a corpus version. */
const fullRows = new Map<number, Promise<BookMetadata | null>>();

/** Tests and a corpus change start afresh. */
export function resetFullRowCache(): void {
  fullRows.clear();
}

/** The full row for a book, fetched once; a light row is enough until it arrives. */
export function fetchFullBook(api: SearchAPI, book: BookMetadata): Promise<BookMetadata | null> {
  if (!isLightRow(book)) return Promise.resolve(book);
  let p = fullRows.get(book.id);
  if (!p) {
    p = api.getBook(book.id).catch((err) => {
      fullRows.delete(book.id);
      throw err;
    });
    fullRows.set(book.id, p);
  }
  return p;
}

/**
 * The books with the columns the metadata export writes beyond the
 * catalogue (`citation_json`, `paginated`, `corpus`, `original_id`), fetched
 * in one request for all of them. Rows that already carry them are left as
 * they are; a row the server does not know keeps what it had.
 */
export async function withExportFields(api: SearchAPI, books: BookMetadata[]): Promise<BookMetadata[]> {
  const light = books.filter(isLightRow);
  if (light.length === 0) return books;
  const fields = await api.getExportFields(light.map((b) => b.id));
  const byId = new Map(fields.map((f) => [f.id, f]));
  return books.map((b) => {
    const f = byId.get(b.id);
    if (!f) return b;
    return {
      ...b,
      citation_json: f.citation_json ?? undefined,
      paginated: f.paginated ?? undefined,
      corpus: f.corpus ?? undefined,
      original_id: f.original_id ?? undefined,
    };
  });
}

// ------------------------------------------------- authors by person (5.0.0) ---

/** An author as the catalogue shows one: a person where the corpus has persons, an `authors` row before. */
export interface AuthorEntry {
  id: number;
  /** The name shown in lists: the short Arabic name where there is one, else the full one. */
  name: string;
  /** The full Arabic name, where it is not the name shown. */
  nameFull?: string;
  nameLatShort?: string;
  nameLatFull?: string;
  /** Signed; `undefined` when not known. */
  death_ah?: number;
  /** The year is an estimate or a floruit. */
  death_uncertain: boolean;
  /** Every name, normalised by `normalizeForCatalogSearch`: what a typed query is looked for in. */
  search: string;
}

export interface Catalogue {
  books: BookMetadata[];
  /** `[id, name]` for every author the books name: the shape `getAuthors` has always had. */
  authors: [number, string][];
  entries: Map<number, AuthorEntry>;
  /** The ids are person ids (corpus 5.0.0), not the sources' author ids. */
  byPerson: boolean;
}

/**
 * A query or a name as the catalogue search compares them: the Arabic
 * normalisation, then romanized text without its diacritics, ʿayn, hamza
 * and apostrophes, so `jahiz` finds `al-Jāḥiẓ`.
 */
export function normalizeForCatalogSearch(text: string): string {
  return normalizeArabicForSearch(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[\u02BF\u02BE\u02BB\u02BC'’‘`]/g, '');
}

function entryOf(
  id: number,
  names: (string | null | undefined)[],
  year: Year,
  uncertain: boolean,
  arabicShort?: string | null
): AuthorEntry {
  const [ar, short, full] = names.map((n) => (typeof n === 'string' && n.trim() ? n.trim() : undefined));
  const arShort = typeof arabicShort === 'string' && arabicShort.trim() ? arabicShort.trim() : undefined;
  const name = arShort ?? ar ?? short ?? full ?? `#${id}`;
  return {
    id,
    name,
    nameFull: ar !== undefined && ar !== name ? ar : undefined,
    nameLatShort: short,
    nameLatFull: full,
    death_ah: knownYear(year),
    death_uncertain: uncertain,
    search: normalizeForCatalogSearch([arShort, ar, short, full].filter(Boolean).join(' | ')),
  };
}

/** A year of null or 0 is no year, on a row from any source. */
export function normalizeBook(book: BookMetadata): BookMetadata {
  const death = knownYear(book.death_ah);
  const century = knownYear(book.century_ah);
  if (death === book.death_ah && century === book.century_ah) return book;
  return { ...book, death_ah: death, century_ah: century };
}

/**
 * The catalogue the app works from. With persons (corpus 5.0.0) every book
 * is keyed by its first author's person id: `author_id` becomes that id,
 * the id the source gave moves to `source_author_id`, and the authors are
 * the persons, with their romanized names and their own years. A book's
 * person ids come on its row (the web catalogue) or from `links` (the
 * desktop's `book_persons`). Without persons, the books and `authors` are
 * as they always were.
 */
export function buildCatalogue(
  books: BookMetadata[],
  authors: [number, string][],
  persons: Person[] = [],
  links: BookPerson[] = []
): Catalogue {
  const rows = books.map(normalizeBook);
  if (persons.length === 0) {
    const entries = new Map(authors.map(([id, name]) => [id, entryOf(id, [name], undefined, false)]));
    for (const book of rows) {
      const entry = book.author_id !== undefined ? entries.get(book.author_id) : undefined;
      // An author's year is their earliest book's: the catalogue before persons had no other.
      if (entry && book.death_ah !== undefined && (entry.death_ah === undefined || book.death_ah < entry.death_ah)) {
        entry.death_ah = book.death_ah;
      }
    }
    return { books: rows, authors, entries, byPerson: false };
  }

  const entries = new Map(
    persons.map((p) => [p.id, entryOf(p.id, [p.name_ar, p.name_lat_short, p.name_lat_full], p.death_ah, !!p.death_uncertain, p.name_ar_short)])
  );
  const linked = new Map<number, { author: number[]; original_author: number[] }>();
  for (const link of [...links].sort((a, b) => a.position - b.position)) {
    if (link.role !== 'author' && link.role !== 'original_author') continue;
    let of = linked.get(link.book_id);
    if (!of) linked.set(link.book_id, (of = { author: [], original_author: [] }));
    of[link.role].push(link.person_id);
  }
  const keyed = rows.map((book) => {
    const ids = (book.persons ?? linked.get(book.id)?.author ?? []).filter((id) => entries.has(id));
    const originals = (book.original_persons ?? linked.get(book.id)?.original_author ?? []).filter((id) => entries.has(id));
    const first = ids.length > 0 ? entries.get(ids[0]) : undefined;
    return {
      ...book,
      persons: ids,
      original_persons: originals.length > 0 ? originals : undefined,
      source_author_id: book.source_author_id ?? book.author_id,
      author_id: first?.id,
      death_uncertain: first !== undefined && first.death_uncertain && first.death_ah === book.death_ah,
    };
  });
  const used = new Set(keyed.flatMap((b) => [...(b.persons ?? []), ...(b.original_persons ?? [])]));
  const list: [number, string][] = [...entries.values()].filter((e) => used.has(e.id)).map((e) => [e.id, e.name]);
  return { books: keyed, authors: list, entries, byPerson: true };
}

/** The full row of a book, keyed as its catalogue row is: a fetched row knows the source's author id, not the person. */
export function keyedAs(catalogueRow: BookMetadata, full: BookMetadata): BookMetadata {
  const row = normalizeBook(full);
  if (catalogueRow.persons === undefined) return row;
  return {
    ...row,
    persons: catalogueRow.persons,
    original_persons: catalogueRow.original_persons,
    source_author_id: catalogueRow.source_author_id,
    author_id: catalogueRow.author_id,
    death_uncertain: catalogueRow.death_uncertain,
  };
}

/** The names of some persons, for a line such as "with …" or "on a work by …". */
export function namesOf(ids: number[] | undefined, entries: Map<number, AuthorEntry>): string[] {
  return (ids ?? []).map((id) => entries.get(id)?.name).filter((n): n is string => !!n);
}

/**
 * Whether a book answers a typed query: by its title, or by any name of any
 * of its authors. `query` has been through `normalizeForCatalogSearch`.
 */
export function bookMatchesQuery(book: BookMetadata, query: string, entries: Map<number, AuthorEntry>): boolean {
  if (normalizeForCatalogSearch(book.title).includes(query)) return true;
  const ids = book.persons ?? (book.author_id !== undefined ? [book.author_id] : []);
  return ids.some((id) => entries.get(id)?.search.includes(query));
}
