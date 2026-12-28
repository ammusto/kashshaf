import * as XLSX from 'xlsx';
import type { BookMetadata, SearchResult } from '../types';
import { centuryOf } from './catalog';
import { isWebTarget } from './platform';
import i18n from '../i18n';
import { TAG_EXPORT_HEADERS, tagExportValues, type TagIndex } from './tags';

/** The tag columns as an object, for a sheet row; empty for a corpus without tags. */
function tagColumns(tagIndex: TagIndex | undefined, bookId: number): Record<string, string> {
  const values = tagExportValues(tagIndex, bookId);
  return Object.fromEntries(values.map((value, i) => [TAG_EXPORT_HEADERS[i], value]));
}

// BOM for UTF-8 Excel compatibility with Arabic
const UTF8_BOM = '\uFEFF';

interface AuthorInfo {
  author: string;
  author_id?: number;
  death_ah?: number;
  bookCount: number;
  totalPages: number;
  genres: Set<string>;
}

/**
 * A value as one TSV cell. Tab-separated text has no quoting, so a tab or a
 * line break inside a value becomes a space; nothing else needs changing,
 * whatever commas and quotation marks the text has.
 */
function tsvCell(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[\t\r\n]+/g, ' ');
}

/**
 * Generate TSV content from books metadata
 */
export function generateBooksTSV(
  books: BookMetadata[],
  authorsMap?: Map<number, string>,
  genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): string {
  const headers = [
    'ID', 'Title', 'Author', 'Author ID', 'Death Year (AH)', 'Century (AH)',
    'Genre', 'Genre ID', 'Page Count', 'Token Count', 'Corpus', 'Original ID',
    'Paginated', 'Citation JSON',
    ...(tagIndex?.present ? TAG_EXPORT_HEADERS : []),
  ];

  const rows = books.map(book => {
    const authorName = book.author_id !== undefined && authorsMap ? authorsMap.get(book.author_id) : undefined;
    const genreName = book.genre_id !== undefined && genresMap ? genresMap.get(book.genre_id) : undefined;
    return [
      tsvCell(book.id),
      tsvCell(book.title),
      tsvCell(authorName),
      tsvCell(book.author_id),
      tsvCell(book.death_ah),
      tsvCell(book.century_ah ?? centuryOf(book.death_ah)),
      tsvCell(genreName),
      tsvCell(book.genre_id),
      tsvCell(book.page_count),
      tsvCell(book.token_count),
      tsvCell(book.corpus),
      tsvCell(book.original_id),
      tsvCell(book.paginated ? 'Yes' : 'No'),
      tsvCell(book.citation_json),
      ...tagExportValues(tagIndex, book.id).map(tsvCell),
    ].join('\t');
  });

  return UTF8_BOM + [headers.join('\t'), ...rows].join('\n');
}

/**
 * Generate TSV content from authors metadata
 */
export function generateAuthorsTSV(authors: AuthorInfo[]): string {
  const headers = [
    'Author', 'Author ID', 'Death Year (AH)', 'Book Count', 'Total Pages', 'Genres'
  ];

  const rows = authors.map(author => [
    tsvCell(author.author),
    tsvCell(author.author_id),
    tsvCell(author.death_ah),
    tsvCell(author.bookCount),
    tsvCell(author.totalPages),
    tsvCell(Array.from(author.genres).join('; '))
  ].join('\t'));

  return UTF8_BOM + [headers.join('\t'), ...rows].join('\n');
}

/**
 * Generate TSV content from search results
 */
export function generateSearchResultsTSV(
  results: SearchResult[],
  booksMap?: Map<number, BookMetadata>,
  authorsMap?: Map<number, string>,
  _genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): string {
  const headers = [
    'Book ID', 'Title', 'Author', 'Death Year (AH)', 'Volume', 'Page', 'Context',
    ...(tagIndex?.present ? TAG_EXPORT_HEADERS : []),
  ];

  const rows = results.map(result => {
    const book = booksMap?.get(result.id);
    const authorName = book?.author_id !== undefined && authorsMap ? authorsMap.get(book.author_id) : undefined;
    // Death year is metadata, not on the result row.
    const death = book?.death_ah;
    return [
      tsvCell(result.id),
      tsvCell(book?.title),
      tsvCell(authorName),
      tsvCell(death),
      tsvCell(result.part_label),
      tsvCell(result.page_number),
      tsvCell(stripHtmlForExport(result.body || '').slice(0, 500)), // Limit context to 500 chars
      ...tagExportValues(tagIndex, result.id).map(tsvCell),
    ].join('\t');
  });

  return UTF8_BOM + [headers.join('\t'), ...rows].join('\n');
}

/**
 * Strip HTML tags for plain text export
 */
function stripHtmlForExport(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Helper to convert workbook to Uint8Array
 */
function workbookToUint8Array(workbook: XLSX.WorkBook): Uint8Array {
  // Use 'array' type which returns ArrayLike<number> in browser
  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  return new Uint8Array(output);
}

/**
 * Generate XLSX workbook from books metadata using SheetJS
 */
export function generateBooksXLSX(
  books: BookMetadata[],
  authorsMap?: Map<number, string>,
  genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): Uint8Array {
  const data = books.map(book => {
    const authorName = book.author_id !== undefined && authorsMap ? authorsMap.get(book.author_id) : undefined;
    const genreName = book.genre_id !== undefined && genresMap ? genresMap.get(book.genre_id) : undefined;
    return {
      'ID': book.id,
      'Title': book.title,
      'Author': authorName ?? '',
      'Author ID': book.author_id ?? '',
      'Death Year (AH)': book.death_ah ?? '',
      'Century (AH)': book.century_ah ?? centuryOf(book.death_ah) ?? '',
      'Genre': genreName ?? '',
      'Genre ID': book.genre_id ?? '',
      'Page Count': book.page_count ?? '',
      'Token Count': book.token_count ?? '',
      'Corpus': book.corpus ?? '',
      'Original ID': book.original_id ?? '',
      'Paginated': book.paginated ? 'Yes' : 'No',
      'Citation JSON': book.citation_json ?? '',
      ...tagColumns(tagIndex, book.id),
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Books');

  return workbookToUint8Array(workbook);
}

/**
 * Generate XLSX workbook for authors using SheetJS
 */
export function generateAuthorsXLSX(authors: AuthorInfo[]): Uint8Array {
  const data = authors.map(author => ({
    'Author': author.author,
    'Author ID': author.author_id ?? '',
    'Death Year (AH)': author.death_ah ?? '',
    'Book Count': author.bookCount,
    'Total Pages': author.totalPages,
    'Genres': Array.from(author.genres).join('; ')
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Authors');

  return workbookToUint8Array(workbook);
}

/**
 * Generate XLSX workbook for search results using SheetJS
 */
export function generateSearchResultsXLSX(
  results: SearchResult[],
  booksMap?: Map<number, BookMetadata>,
  authorsMap?: Map<number, string>,
  _genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): Uint8Array {
  const data = results.map(result => {
    const book = booksMap?.get(result.id);
    const authorName = book?.author_id !== undefined && authorsMap ? authorsMap.get(book.author_id) : undefined;
    // Death year is metadata, not on the result row.
    const death = book?.death_ah;
    return {
      'Book ID': result.id,
      'Title': book?.title ?? '',
      'Author': authorName ?? '',
      'Death Year (AH)': death ?? '',
      'Volume': result.part_label,
      'Page': result.page_number,
      'Context': stripHtmlForExport(result.body || '').slice(0, 500),
      ...tagColumns(tagIndex, result.id),
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Search Results');

  return workbookToUint8Array(workbook);
}

export type ExportFormat = 'tsv' | 'xlsx';

/**
 * Download file in browser
 */
function downloadInBrowser(content: string | Uint8Array, fileName: string, mimeType: string): void {
  const blob = content instanceof Uint8Array
    ? new Blob([content], { type: mimeType })
    : new Blob([content], { type: mimeType });

  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * Show save dialog and export TSV data
 */
async function exportTSVWithDialog(
  content: string,
  defaultFileName: string
): Promise<boolean> {
  if (isWebTarget()) {
    // Web: trigger browser download
    downloadInBrowser(content, defaultFileName, 'text/tab-separated-values;charset=utf-8;');
    return true;
  }

  // Desktop: use Tauri dialog
  const { save } = await import('@tauri-apps/plugin-dialog');
  const { writeTextFile } = await import('@tauri-apps/plugin-fs');

  const filePath = await save({
    filters: [{ name: 'TSV', extensions: ['tsv'] }],
    defaultPath: defaultFileName,
  });

  if (filePath) {
    await writeTextFile(filePath, content);
    return true;
  }

  return false;
}

/**
 * Show save dialog and export XLSX data
 */
async function exportXLSXWithDialog(
  data: Uint8Array,
  defaultFileName: string
): Promise<boolean> {
  if (isWebTarget()) {
    // Web: trigger browser download
    downloadInBrowser(data, defaultFileName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return true;
  }

  // Desktop: use Tauri dialog
  const { save } = await import('@tauri-apps/plugin-dialog');
  const { writeFile } = await import('@tauri-apps/plugin-fs');

  const filePath = await save({
    filters: [{ name: i18n.t('export.excelWorkbook'), extensions: ['xlsx'] }],
    defaultPath: defaultFileName,
  });

  if (filePath) {
    await writeFile(filePath, data);
    return true;
  }

  return false;
}

/**
 * Export books metadata
 */
export async function exportBooks(
  books: BookMetadata[],
  format: ExportFormat,
  authorsMap?: Map<number, string>,
  genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): Promise<boolean> {
  const date = new Date().toISOString().split('T')[0];

  if (format === 'tsv') {
    const fileName = `texts_metadata_${date}.tsv`;
    const content = generateBooksTSV(books, authorsMap, genresMap, tagIndex);
    return exportTSVWithDialog(content, fileName);
  } else {
    const fileName = `texts_metadata_${date}.xlsx`;
    const data = generateBooksXLSX(books, authorsMap, genresMap, tagIndex);
    return exportXLSXWithDialog(data, fileName);
  }
}

/**
 * Export authors metadata
 */
export async function exportAuthors(
  authors: AuthorInfo[],
  format: ExportFormat
): Promise<boolean> {
  const date = new Date().toISOString().split('T')[0];

  if (format === 'tsv') {
    const fileName = `authors_metadata_${date}.tsv`;
    const content = generateAuthorsTSV(authors);
    return exportTSVWithDialog(content, fileName);
  } else {
    const fileName = `authors_metadata_${date}.xlsx`;
    const data = generateAuthorsXLSX(authors);
    return exportXLSXWithDialog(data, fileName);
  }
}

/**
 * Export search results
 */
export async function exportSearchResults(
  results: SearchResult[],
  format: ExportFormat,
  booksMap?: Map<number, BookMetadata>,
  authorsMap?: Map<number, string>,
  genresMap?: Map<number, string>,
  tagIndex?: TagIndex
): Promise<boolean> {
  const date = new Date().toISOString().split('T')[0];

  if (format === 'tsv') {
    const fileName = `search_results_${date}.tsv`;
    const content = generateSearchResultsTSV(results, booksMap, authorsMap, genresMap, tagIndex);
    return exportTSVWithDialog(content, fileName);
  } else {
    const fileName = `search_results_${date}.xlsx`;
    const data = generateSearchResultsXLSX(results, booksMap, authorsMap, genresMap, tagIndex);
    return exportXLSXWithDialog(data, fileName);
  }
}
