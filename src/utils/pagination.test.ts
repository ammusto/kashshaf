import { describe, it, expect } from 'vitest';
import { notPrintPages, paginationBasisLabel, paginationNotice } from './pagination';

/**
 * A book whose `paginated` is false has page numbers that are not a printed
 * edition's (801 books of corpus 5.0.0): the app says so in one sentence,
 * whatever the reason, and says nothing when the corpus does not know.
 */
describe('paginationNotice', () => {
  it('warns only when the corpus says the pages are not a printed edition', () => {
    expect(paginationNotice(true)).toBeNull();
    expect(paginationNotice(undefined)).toBeNull();
    expect(paginationNotice(null)).toBeNull();
    expect(paginationNotice(false)).toBe(`${notPrintPages()}.`);
    expect(paginationNotice(false)).toBe('Page numbers do not match printed edition.');
  });
});

describe('paginationBasisLabel', () => {
  it('labels the five bases, and shows an unknown term as words', () => {
    expect(paginationBasisLabel('print_matched')).toBe('Follows the printed edition');
    expect(paginationBasisLabel('machine_cut')).toBe('Divided into pages by Kashshāf');
    expect(paginationBasisLabel('some_new_basis')).toBe('some new basis');
    expect(paginationBasisLabel(undefined)).toBeUndefined();
    expect(paginationBasisLabel(null)).toBeUndefined();
  });
});
