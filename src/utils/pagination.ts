/**
 * What the app says about a book's page numbers. `paginated` is the
 * corpus's verdict: false when the numbers are not those of a printed
 * edition (801 books of 5.0.0), in which case a citation leaves the volume
 * and page out. `pagination_basis` (5.0.0) says why.
 */

/** Shown wherever a book whose `paginated` is false has its pages cited or listed. */
export const NOT_PRINT_PAGES = 'Page numbers are not those of a printed edition';

const REASONS: Record<string, string> = {
  not_print_matched: 'the source says its numbering does not follow the print',
  machine_cut: 'Kashshāf divided the text into pages',
  auto_numbered: 'the source numbered the pages automatically',
};

const BASIS_LABELS: Record<string, string> = {
  print_matched: 'Follows the printed edition',
  not_print_matched: 'Does not follow the printed edition',
  machine_cut: 'Divided into pages by Kashshāf',
  auto_numbered: 'Numbered automatically by the source',
  unknown: 'Not recorded',
};

/** The notice for a book whose page numbers are not a printed edition's; `null` when there is nothing to warn of. */
export function paginationNotice(paginated: boolean | null | undefined, basis?: string | null): string | null {
  if (paginated !== false) return null;
  const reason = basis ? REASONS[basis] : undefined;
  return reason ? `${NOT_PRINT_PAGES}: ${reason}.` : `${NOT_PRINT_PAGES}.`;
}

/** A label for `pagination_basis`; `undefined` when the corpus gives none. */
export function paginationBasisLabel(basis?: string | null): string | undefined {
  if (!basis) return undefined;
  return BASIS_LABELS[basis] ?? basis.replace(/_/g, ' ');
}
