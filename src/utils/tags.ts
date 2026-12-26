/**
 * Tags, as the catalogue works with them: the vocabulary as a tree, each
 * book's effective tags, and the filter and the counts over them. Nothing
 * here knows a tag: whatever the corpus holds is shown, in its own order.
 * A corpus without tags gives an index that is not `present`, and the app
 * keeps its genre filter.
 */
import type { BookMetadata } from '../types';
import type { BookRelationRow, Tag, TagCatalogData, TagDimension } from '@kashshaf/shared';

/** The four dimensions, in the order the panel shows them. */
export const TAG_DIMENSIONS: readonly TagDimension[] = ['subject', 'form', 'affiliation', 'region'];

/** The dimensions where a book can be asked to carry all the selected tags, not just one of them. */
export const ALL_OF_DIMENSIONS: readonly TagDimension[] = ['subject', 'form'];

/** "No tag in this dimension", as a selectable entry: one id a dimension, never a real tag's. */
export const UNTAGGED: Record<TagDimension, number> = { subject: -1, form: -2, affiliation: -3, region: -4 };

export function isUntagged(id: number): boolean {
  return id < 0;
}

export interface TagNode {
  tag: Tag;
  children: TagNode[];
}

export interface TagIndex {
  /** The corpus has tags. When false everything below is empty. */
  present: boolean;
  tags: Map<number, Tag>;
  /** The top-level tags of each dimension in position order, their children beneath them. */
  roots: Record<TagDimension, TagNode[]>;
  /** A book's effective tags, one array a dimension, in `TAG_DIMENSIONS` order. */
  bookTags: Map<number, number[][]>;
  /** A book's primary subject. */
  primary: Map<number, number>;
  /** Where a tag stands in the vocabulary, for sorting a column by it. */
  order: Map<number, number>;
  relationsByBook: Map<number, BookRelationRow[]>;
  /** The books built on one work, whatever their relation to it, by `baseKey`. */
  booksByBase: Map<string, number[]>;
}

const NO_TAGS: number[][] = [[], [], [], []];

function emptyRoots(): Record<TagDimension, TagNode[]> {
  return { subject: [], form: [], affiliation: [], region: [] };
}

export const EMPTY_TAG_INDEX: TagIndex = {
  present: false,
  tags: new Map(),
  roots: emptyRoots(),
  bookTags: new Map(),
  primary: new Map(),
  order: new Map(),
  relationsByBook: new Map(),
  booksByBase: new Map(),
};

/** What identifies the work a relation points at: its book id where the corpus holds it, else its title and author. */
export function baseKey(relation: BookRelationRow): string {
  const [, , title, person, book] = relation;
  return book != null ? `b:${book}` : `t:${title}|${person ?? ''}`;
}

function byPosition(a: Tag, b: Tag): number {
  return (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || a.id - b.id;
}

export function buildTagIndex(data: TagCatalogData | null | undefined): TagIndex {
  if (!data || !Array.isArray(data.tags) || data.tags.length === 0) return EMPTY_TAG_INDEX;
  const tags = new Map(data.tags.map((t) => [t.id, t]));
  const dimIndex = new Map<string, number>(TAG_DIMENSIONS.map((d, i) => [d, i]));
  const roots = emptyRoots();
  const nodes = new Map<number, TagNode>();
  const sorted = [...data.tags].sort(byPosition);
  for (const tag of sorted) {
    if (!dimIndex.has(tag.dimension)) continue;
    if (tag.parent_id == null || !tags.has(tag.parent_id)) {
      const node = { tag, children: [] };
      nodes.set(tag.id, node);
      roots[tag.dimension as TagDimension].push(node);
    }
  }
  for (const tag of sorted) {
    if (tag.parent_id == null) continue;
    nodes.get(tag.parent_id)?.children.push({ tag, children: [] });
  }
  const order = new Map<number, number>();
  for (const dim of TAG_DIMENSIONS) {
    for (const node of roots[dim]) {
      order.set(node.tag.id, order.size);
      for (const child of node.children) order.set(child.tag.id, order.size);
    }
  }

  const bookTags = new Map<number, number[][]>();
  const primary = new Map<number, number>();
  for (const row of data.books ?? []) {
    const [bookId, primaryId] = row;
    const byDim: number[][] = [[], [], [], []];
    for (let i = 2; i < row.length; i++) {
      const at = dimIndex.get(tags.get(row[i])?.dimension ?? '');
      if (at !== undefined) byDim[at].push(row[i]);
    }
    bookTags.set(bookId, byDim);
    if (primaryId && tags.has(primaryId)) primary.set(bookId, primaryId);
  }

  const relationsByBook = new Map<number, BookRelationRow[]>();
  const booksByBase = new Map<string, number[]>();
  for (const relation of data.relations ?? []) {
    const bookId = relation[0];
    const of = relationsByBook.get(bookId);
    if (of) of.push(relation);
    else relationsByBook.set(bookId, [relation]);
    const key = baseKey(relation);
    const built = booksByBase.get(key);
    if (!built) booksByBase.set(key, [bookId]);
    else if (!built.includes(bookId)) built.push(bookId);
  }
  return { present: true, tags, roots, bookTags, primary, order, relationsByBook, booksByBase };
}

/** The tag's name in the interface language: Arabic in the Arabic interface, the romanized one elsewhere. */
export function tagLabel(tag: Tag | undefined, language: string | undefined): string {
  if (!tag) return '';
  if (language?.startsWith('ar') && tag.label_ar) return tag.label_ar;
  // Shown with a capital whatever the vocabulary has; a leading ʿ or ʾ is not the first letter.
  return tag.label.replace(/[\p{Lu}\p{Ll}]/u, (c) => c.toLocaleUpperCase('en'));
}

// ------------------------------------------------------------- the filter ---

export interface TagFilter {
  selected: Record<TagDimension, Set<number>>;
  /** Per dimension of `ALL_OF_DIMENSIONS`: a book must carry every selected tag. */
  allOf: Partial<Record<TagDimension, boolean>>;
}

export function emptyTagFilter(): TagFilter {
  return { selected: { subject: new Set(), form: new Set(), affiliation: new Set(), region: new Set() }, allOf: {} };
}

export function tagFilterSize(filter: TagFilter): number {
  return TAG_DIMENSIONS.reduce((n, d) => n + filter.selected[d].size, 0);
}

export function toggleTag(filter: TagFilter, dimension: TagDimension, id: number): TagFilter {
  const next = new Set(filter.selected[dimension]);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return { ...filter, selected: { ...filter.selected, [dimension]: next } };
}

export function setAllOf(filter: TagFilter, dimension: TagDimension, all: boolean): TagFilter {
  return { ...filter, allOf: { ...filter.allOf, [dimension]: all } };
}

/** A stable text for a filter, for a React key or a dependency. */
export function tagFilterKey(filter: TagFilter): string {
  return TAG_DIMENSIONS.map((d) => `${filter.allOf[d] ? '&' : '|'}${[...filter.selected[d]].sort((a, b) => a - b).join(',')}`).join(';');
}

function passes(tags: number[], selected: Set<number>, all: boolean, untagged: number): boolean {
  if (selected.size === 0) return true;
  if (all) {
    for (const id of selected) {
      if (id === untagged ? tags.length !== 0 : !tags.includes(id)) return false;
    }
    return true;
  }
  if (tags.length === 0) return selected.has(untagged);
  for (const id of tags) if (selected.has(id)) return true;
  return false;
}

/**
 * Whether a book answers the filter: within a dimension the selected tags
 * are alternatives (or, where `allOf` says so, all required); across
 * dimensions every one must be answered. A parent tag is on every book
 * that has one of its children, so selecting it finds all beneath it.
 */
export function matchesTags(index: TagIndex, bookId: number, filter: TagFilter): boolean {
  const tags = index.bookTags.get(bookId) ?? NO_TAGS;
  for (let i = 0; i < TAG_DIMENSIONS.length; i++) {
    const dim = TAG_DIMENSIONS[i];
    if (!passes(tags[i], filter.selected[dim], !!filter.allOf[dim], UNTAGGED[dim])) return false;
  }
  return true;
}

/**
 * The number beside each tag: how many of `books` (already through every
 * filter that is not a tag) would match with that tag selected, given the
 * selection in the other dimensions; and, in a dimension set to "all", given
 * the tags already selected in its own. Keyed by tag id, `UNTAGGED` included.
 */
export function countTags(index: TagIndex, books: BookMetadata[], filter: TagFilter): Map<number, number> {
  const counts = new Map<number, number>();
  const n = TAG_DIMENSIONS.length;
  const pass = new Array<boolean>(n);
  for (const book of books) {
    const tags = index.bookTags.get(book.id) ?? NO_TAGS;
    let failed = 0;
    for (let i = 0; i < n; i++) {
      const dim = TAG_DIMENSIONS[i];
      pass[i] = passes(tags[i], filter.selected[dim], !!filter.allOf[dim], UNTAGGED[dim]);
      if (!pass[i]) failed++;
    }
    if (failed > 1) continue;
    for (let i = 0; i < n; i++) {
      // The other dimensions must all be answered.
      if (failed === 1 && pass[i]) continue;
      const dim = TAG_DIMENSIONS[i];
      if (filter.allOf[dim] && !pass[i]) continue;
      const mine = tags[i];
      if (mine.length === 0) {
        counts.set(UNTAGGED[dim], (counts.get(UNTAGGED[dim]) ?? 0) + 1);
      } else {
        for (const id of mine) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/** A book's tags in one dimension, without the parents its other tags imply: what a list or an export names. */
export function specificTags(index: TagIndex, bookId: number, dimension: TagDimension): Tag[] {
  const ids = (index.bookTags.get(bookId) ?? NO_TAGS)[TAG_DIMENSIONS.indexOf(dimension)];
  const parents = new Set(ids.map((id) => index.tags.get(id)?.parent_id).filter((p): p is number => p != null));
  return ids
    .filter((id) => !parents.has(id))
    .map((id) => index.tags.get(id))
    .filter((t): t is Tag => !!t)
    .sort((a, b) => (index.order.get(a.id) ?? 0) - (index.order.get(b.id) ?? 0));
}

/** Comparing two books by primary subject, in the vocabulary's order; a book without one comes last either way. */
export function comparePrimarySubject(index: TagIndex, a: number, b: number, dir: 'asc' | 'desc'): number {
  const x = index.order.get(index.primary.get(a) ?? NaN);
  const y = index.order.get(index.primary.get(b) ?? NaN);
  if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1;
  return dir === 'asc' ? x - y : y - x;
}

/** The export's tag columns, in order. */
export const TAG_EXPORT_HEADERS = ['Primary Subject', 'Subjects', 'Forms', 'Affiliations', 'Regions', 'Base Texts'] as const;

/**
 * A book's tags for an export, under `TAG_EXPORT_HEADERS`: the romanized
 * labels, several joined by "; ", and each base text as "relation: title".
 * Nothing for a corpus without tags: its exports keep the columns they had.
 */
export function tagExportValues(index: TagIndex | undefined, bookId: number): string[] {
  if (!index?.present) return [];
  const names = (dimension: TagDimension) => specificTags(index, bookId, dimension).map((t) => t.label).join('; ');
  const bases = (index.relationsByBook.get(bookId) ?? []).map(([, relation, title]) => `${relation}: ${title}`).join('; ');
  return [
    index.tags.get(index.primary.get(bookId) ?? NaN)?.label ?? '',
    names('subject'),
    names('form'),
    names('affiliation'),
    names('region'),
    bases,
  ];
}
