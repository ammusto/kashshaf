/**
 * Offline API Implementation
 *
 * Uses Tauri commands to access local corpus data.
 */

import type { SearchAPI, CombinedSearchQuery, SearchTerm, NameSearchForm, PageBundle, PageBundleRequest, BookExportFields, PersonsData } from './index';
import type { ProximitySearchQuery } from '../types/search';
import type { FilledForm, FormCheck, PassagePageMatches, PassageQuery, PassageResults, WordField } from '../types/passage';
import type {
  SearchMode,
  SearchFilters,
  SearchResults,
  BookMetadata,
  SearchResult,
  Token,
  EngineCapabilities,
  WalkStatus,

  PageEntry,
  TocNode,
} from '../types';
import * as tauri from './tauri';
import type { BookTagDetail, SourcedTag, TagCatalogData } from '@kashshaf/shared';

/**
 * Offline API implementation using Tauri commands
 */
export class OfflineAPI implements SearchAPI {
  async search(
    query: string,
    mode: SearchMode,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults> {
    return tauri.search(query, mode, filters, limit, offset);
  }

  async combinedSearch(
    combined: CombinedSearchQuery,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults> {
    // Convert to the format expected by tauri.combinedSearch
    return tauri.combinedSearch(combined, filters, limit, offset);
  }

  async getVariants(
    query: string,
    mode: SearchMode,
    filters: SearchFilters,
  ) {
    return tauri.getVariants(query, mode, filters);
  }

  async proximitySearch(
    query: ProximitySearchQuery,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults> {
    return tauri.proximitySearch(query, filters, limit, offset);
  }

  async passageSearch(query: PassageQuery, filters: SearchFilters, book: number | null, limit: number, offset: number): Promise<PassageResults> {
    return tauri.passageSearch(query, filters, book, limit, offset);
  }

  async passagePageMatches(query: PassageQuery, filters: SearchFilters, id: number, partIndex: number, pageId: number): Promise<PassagePageMatches> {
    return tauri.getPassagePageMatches(query, filters, id, partIndex, pageId);
  }

  async checkWordForm(field: WordField, value: string, complete: boolean): Promise<FormCheck> {
    return tauri.checkWordForm(field, value, complete);
  }

  async fillWordForm(field: WordField, value: string): Promise<FilledForm> {
    return tauri.fillWordForm(field, value);
  }

  async nameSearch(
    forms: NameSearchForm[],
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults> {
    return tauri.nameSearch(forms, filters, limit, offset);
  }

  async wildcardSearch(
    query: string,
    filters: SearchFilters,
    limit: number,
    offset: number
  ): Promise<SearchResults> {
    return tauri.wildcardSearch(query, filters, limit, offset);
  }

  async getCapabilities(): Promise<EngineCapabilities> {
    return tauri.getCapabilities();
  }

  async getWalkStatus(key: string): Promise<WalkStatus | null> {
    return tauri.getWalkStatus(key);
  }

  async getPage(
    id: number,
    partIndex: number,
    pageId: number
  ): Promise<SearchResult | null> {
    const result = await tauri.getPage(id, partIndex, pageId);
    return result;
  }

  async listBookPages(id: number): Promise<PageEntry[]> {
    return tauri.listBookPages(id);
  }

  async getPageBundle(
    id: number,
    partIndex: number,
    pageId: number,
    request: PageBundleRequest
  ): Promise<PageBundle | null> {
    return tauri.getPageBundle(id, partIndex, pageId, request);
  }

  async getBookToc(id: number): Promise<TocNode[] | null> {
    return tauri.getBookToc(id);
  }

  async getPageByLabel(
    id: number,
    partLabel: string,
    pageNumber: string
  ): Promise<SearchResult | null> {
    return tauri.getPageByLabel(id, partLabel, pageNumber);
  }

  async getPageTokens(
    id: number,
    partIndex: number,
    pageId: number
  ): Promise<Token[]> {
    return tauri.getPageTokens(id, partIndex, pageId);
  }

  async getMatchPositions(
    id: number,
    partIndex: number,
    pageId: number,
    query: string,
    mode: SearchMode
  ): Promise<number[]> {
    return tauri.getMatchPositions(id, partIndex, pageId, query, mode);
  }

  async getMatchPositionsCombined(
    id: number,
    partIndex: number,
    pageId: number,
    terms: SearchTerm[]
  ): Promise<number[]> {
    return tauri.getMatchPositionsCombined(id, partIndex, pageId, terms);
  }

  async getNameMatchPositions(id: number, partIndex: number, pageId: number, patterns: string[], expand = false): Promise<number[]> {
    return tauri.getNameMatchPositions(id, partIndex, pageId, patterns, expand);
  }

  async getAllBooks(): Promise<BookMetadata[]> {
    return tauri.getAllBooks();
  }

  async getBook(id: number): Promise<BookMetadata | null> {
    return tauri.getBook(id);
  }

  async getExportFields(ids: number[]): Promise<BookExportFields[]> {
    if (ids.length === 0) return [];
    return tauri.getCitations(ids);
  }

  async getAuthors(): Promise<[number, string][]> {
    return tauri.getAuthors();
  }

  async getGenres(): Promise<[number, string][]> {
    return tauri.getGenres();
  }

  async getPersons(): Promise<PersonsData> {
    const [persons, links] = await Promise.all([tauri.getPersons(), tauri.getBookPersons()]);
    return { persons, links };
  }

  async getTagCatalog(): Promise<TagCatalogData> {
    return tauri.getTagCatalog();
  }

  async getBookTagDetail(bookId: number): Promise<BookTagDetail> {
    return tauri.getBookTagDetail(bookId);
  }

  async getPersonTags(personId: number): Promise<SourcedTag[]> {
    return tauri.getPersonTags(personId);
  }
}

// Singleton instance
let offlineAPIInstance: OfflineAPI | null = null;

export function getOfflineAPI(): OfflineAPI {
  if (!offlineAPIInstance) {
    offlineAPIInstance = new OfflineAPI();
  }
  return offlineAPIInstance;
}
