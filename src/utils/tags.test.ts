import { describe, it, expect } from 'vitest';
import type { TagCatalogData } from '@kashshaf/shared';
import type { BookMetadata } from '../types';
import {
  UNTAGGED, buildTagIndex, comparePrimarySubject, countTags, emptyTagFilter, matchesTags, setAllOf, specificTags,
  tagExportValues, tagLabel, toggleTag, TAG_EXPORT_HEADERS,
} from './tags';
import { generateBooksTSV } from './exportData';

/**
 * Tags are whatever the corpus holds: the ids, slugs and relation values
 * here are made up, and nothing in the code under test names one.
 */
const DATA: TagCatalogData = {
  tags: [
    { id: 21, dimension: 'subject', slug: 'fiqh', label: 'fiqh', label_ar: 'الفقه', parent_id: 20, position: 1 },
    { id: 20, dimension: 'subject', slug: 'law', label: 'Law', label_ar: 'الفقه وأصوله', parent_id: null, position: 2 },
    { id: 10, dimension: 'subject', slug: 'quran', label: 'Qurʾān', label_ar: null, parent_id: null, position: 1 },
    { id: 11, dimension: 'subject', slug: 'tafsir', label: 'tafsīr', label_ar: 'التفسير', parent_id: 10, position: 1 },
    { id: 30, dimension: 'form', slug: 'commentary', label: 'commentary', label_ar: 'شرح', parent_id: null, position: 1 },
    { id: 40, dimension: 'affiliation', slug: 'sunni', label: 'Sunnī', label_ar: 'سني', parent_id: null, position: 1 },
    { id: 41, dimension: 'affiliation', slug: 'hanafi', label: 'Ḥanafī', label_ar: 'حنفي', parent_id: 40, position: 1 },
    { id: 50, dimension: 'region', slug: 'iraq', label: 'Iraq', label_ar: 'العراق', parent_id: null, position: 1 },
    { id: 99, dimension: 'something-new', slug: 'x', label: 'x', parent_id: null, position: 1 },
  ],
  books: [
    [1, 21, 20, 21, 40, 41, 50],
    [2, 21, 20, 21, 30, 40, 41],
    [3, 11, 10, 11, 30],
    [4, 11, 10, 11, 20, 21],
  ],
  relations: [
    [2, 'commentary_on', 'الهداية', 7, 1],
    [3, 'made_up_relation', 'كتاب آخر', null, null],
    [4, 'gloss_on', 'الهداية', 7, 1],
  ],
};
const books: BookMetadata[] = [1, 2, 3, 4, 5].map((id) => ({ id, title: `كتاب ${id}`, token_count: id * 1000 }));
const index = buildTagIndex(DATA);
const select = (...picks: [Parameters<typeof toggleTag>[1], number][]) =>
  picks.reduce((f, [dim, id]) => toggleTag(f, dim, id), emptyTagFilter());
const matching = (filter: ReturnType<typeof emptyTagFilter>) => books.filter((b) => matchesTags(index, b.id, filter)).map((b) => b.id);

describe('the tag index', () => {
  it('is not present for a corpus without tags', () => {
    for (const none of [null, undefined, { tags: [], books: [], relations: [] }]) {
      const empty = buildTagIndex(none);
      expect(empty.present).toBe(false);
      expect(matchesTags(empty, 1, emptyTagFilter())).toBe(true);
      expect(tagExportValues(empty, 1)).toEqual([]);
    }
  });

  it('orders each dimension by position, children under their parent', () => {
    expect(index.roots.subject.map((n) => n.tag.slug)).toEqual(['quran', 'law']);
    expect(index.roots.subject[1].children.map((n) => n.tag.slug)).toEqual(['fiqh']);
    expect(index.roots.affiliation[0].children.map((n) => n.tag.slug)).toEqual(['hanafi']);
    // A dimension the app does not know is left out, not shown wrongly.
    expect([...index.order.keys()]).not.toContain(99);
  });

  it('labels a tag in Arabic in the Arabic interface, and falls back where there is none', () => {
    expect(tagLabel(index.tags.get(21), 'ar')).toBe('الفقه');
    expect(tagLabel(index.tags.get(21), 'en')).toBe('Fiqh');
    expect(tagLabel(index.tags.get(10), 'ar')).toBe('Qurʾān');
  });

  it('groups the books built on one work, whatever the relation', () => {
    expect(index.booksByBase.get('b:1')).toEqual([2, 4]);
    expect(index.booksByBase.get('t:كتاب آخر|')).toEqual([3]);
  });
});

describe('filtering by tag', () => {
  it('takes alternatives within a dimension and requires every dimension', () => {
    expect(matching(select(['subject', 21], ['subject', 11]))).toEqual([1, 2, 3, 4]);
    expect(matching(select(['subject', 21], ['form', 30]))).toEqual([2]);
    expect(matching(select(['subject', 21], ['form', 30], ['region', 50]))).toEqual([]);
  });

  it('finds everything beneath a parent', () => {
    expect(matching(select(['subject', 20]))).toEqual([1, 2, 4]);
    expect(matching(select(['affiliation', 40]))).toEqual([1, 2]);
  });

  it('can require all of the selected subjects or forms', () => {
    const both = setAllOf(select(['subject', 21], ['subject', 11]), 'subject', true);
    expect(matching(both)).toEqual([4]);
  });

  it('finds the books with no tag in a dimension', () => {
    expect(matching(select(['region', UNTAGGED.region]))).toEqual([2, 3, 4, 5]);
    expect(matching(select(['region', UNTAGGED.region], ['region', 50]))).toEqual([1, 2, 3, 4, 5]);
    expect(matching(select(['subject', UNTAGGED.subject]))).toEqual([5]);
  });
});

describe('the counts beside the tags', () => {
  it('count what a tag would give, under the selection in the other dimensions', () => {
    const none = countTags(index, books, emptyTagFilter());
    expect([none.get(20), none.get(21), none.get(11), none.get(30), none.get(UNTAGGED.form)]).toEqual([3, 3, 2, 2, 3]);
    // A selected form narrows the subjects, not the forms.
    const withForm = countTags(index, books, select(['form', 30]));
    expect([withForm.get(21), withForm.get(11), withForm.get(30)]).toEqual([1, 1, 2]);
    expect(withForm.get(50)).toBeUndefined();
  });

  it('in a dimension set to all, count under the tags already selected there', () => {
    const any = countTags(index, books, select(['subject', 21]));
    expect(any.get(11)).toBe(2);
    const all = countTags(index, books, setAllOf(select(['subject', 21]), 'subject', true));
    expect(all.get(11)).toBe(1);
  });

  it('count only the books the other filters leave', () => {
    expect(countTags(index, books.slice(0, 1), emptyTagFilter()).get(21)).toBe(1);
  });
});

describe('a book in a list and an export', () => {
  it('names its tags without the parents they imply', () => {
    expect(specificTags(index, 4, 'subject').map((t) => t.slug)).toEqual(['tafsir', 'fiqh']);
    expect(specificTags(index, 1, 'affiliation').map((t) => t.slug)).toEqual(['hanafi']);
  });

  it('sorts by primary subject in the vocabulary order, a book without one last', () => {
    const sorted = (dir: 'asc' | 'desc') => [5, 1, 3].sort((a, b) => comparePrimarySubject(index, a, b, dir));
    expect(sorted('asc')).toEqual([3, 1, 5]);
    expect(sorted('desc')).toEqual([1, 3, 5]);
  });

  it('adds tag columns to an export, and none without tags', () => {
    expect(tagExportValues(index, 2)).toEqual(['fiqh', 'fiqh', 'commentary', 'Ḥanafī', '', 'commentary_on: الهداية']);
    const tagged = generateBooksTSV(books.slice(1, 2), undefined, undefined, index).split('\n');
    expect(tagged[0]).toContain(`Genre\tGenre ID`);
    expect(tagged[0].endsWith(TAG_EXPORT_HEADERS.join('\t'))).toBe(true);
    expect(tagged[1].endsWith('fiqh\tfiqh\tcommentary\tḤanafī\t\tcommentary_on: الهداية')).toBe(true);
    const plain = generateBooksTSV(books.slice(1, 2), undefined, undefined, buildTagIndex(null)).split('\n');
    expect(plain[0].endsWith('Citation JSON')).toBe(true);
  });
});
