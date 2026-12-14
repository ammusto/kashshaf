/**
 * What the app says about a book's page numbers. `paginated` is the
 * corpus's verdict: false when the numbers are not those of a printed
 * edition (801 books of 5.0.0), in which case a citation leaves the volume
 * and page out. `pagination_basis` (5.0.0) says why.
 */

import i18n from '../i18n';

/** Shown wherever a book whose `paginated` is false has its pages cited or listed. */
export function notPrintPages(): string {
  return i18n.t('app:pagination.notPrintPages');
}

/** Why the numbers are not a printed edition's, by `pagination_basis`; read when the text is built. */
const REASONS: Record<string, () => string> = {
  not_print_matched: () => i18n.t('app:pagination.reasons.notPrintMatched'),
  machine_cut: () => i18n.t('app:pagination.reasons.machineCut'),
  auto_numbered: () => i18n.t('app:pagination.reasons.autoNumbered'),
};

const BASIS_LABELS: Record<string, () => string> = {
  print_matched: () => i18n.t('app:pagination.basis.printMatched'),
  not_print_matched: () => i18n.t('app:pagination.basis.notPrintMatched'),
  machine_cut: () => i18n.t('app:pagination.basis.machineCut'),
  auto_numbered: () => i18n.t('app:pagination.basis.autoNumbered'),
  unknown: () => i18n.t('app:pagination.basis.unknown'),
};

/** The notice for a book whose page numbers are not a printed edition's; `null` when there is nothing to warn of. */
export function paginationNotice(paginated: boolean | null | undefined, basis?: string | null): string | null {
  if (paginated !== false) return null;
  const reason = basis ? REASONS[basis]?.() : undefined;
  return reason
    ? i18n.t('app:pagination.noticeWithReason', { reason })
    : i18n.t('app:pagination.notice');
}

/** A label for `pagination_basis`; `undefined` when the corpus gives none. */
export function paginationBasisLabel(basis?: string | null): string | undefined {
  if (!basis) return undefined;
  return BASIS_LABELS[basis]?.() ?? basis.replace(/_/g, ' ');
}
