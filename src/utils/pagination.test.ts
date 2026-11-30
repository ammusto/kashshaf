import { describe, it, expect } from 'vitest';
import { NOT_PRINT_PAGES, paginationBasisLabel, paginationNotice } from './pagination';

/**
 * A book whose `paginated` is false has page numbers that are not a printed
 * edition's (801 books of corpus 5.0.0): the app says so, with the reason
 * `pagination_basis` gives, and says nothing when the corpus does not know.
 */
describe('paginationNotice', () => {
  it('warns only when the corpus says the pages are not a printed edition', () => {
    expect(paginationNotice(true, 'print_matched')).toBeNull();
    expect(paginationNotice(undefined, 'machine_cut')).toBeNull();
    expect(paginationNotice(null)).toBeNull();
    expect(paginationNotice(false)).toBe(`${NOT_PRINT_PAGES}.`);
  });

  it('gives the reason where the corpus has one', () => {
    expect(paginationNotice(false, 'machine_cut')).toBe(`${NOT_PRINT_PAGES}: Kashshāf divided the text into pages.`);
    expect(paginationNotice(false, 'auto_numbered')).toContain('numbered the pages automatically');
    expect(paginationNotice(false, 'not_print_matched')).toContain('does not follow the print');
    expect(paginationNotice(false, 'unknown')).toBe(`${NOT_PRINT_PAGES}.`);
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
