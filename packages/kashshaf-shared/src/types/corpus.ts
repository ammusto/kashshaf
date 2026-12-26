import type { SecondarySpan } from '../utils/crossPage';
/**
 * Corpus types.
 *
 * These are the TypeScript mirrors of Rust types that the backends return:
 * `Token`/`TokenClitic` and `SearchResult` from `kashshaf-engine`,
 * `BookMetadata` from `metadata.db`, and `CorpusStatus`/`DownloadProgress`
 * from `kashshaf-common`. Changing one without the other breaks the bridge,
 * so they live in one place.
 */

// ---------------------------------------------------------------- tokens ---

export interface TokenClitic {
  type: string;
  display: string;
}

/** A reading that tied with the stored one in the tagger (corpus 5.0.0). */
export interface AltReading {
  lemma: string;
  root?: string | null;
  /** How often the corpus has this lemma for each time it has the stored one. */
  share: number;
}

/**
 * How far a lemma or root term reaches into the readings that tied in the
 * tagger: the stored one only; also the likely ones; also every one. Absent
 * = 'stored'. A corpus before 5.0.0 has no tied readings and every level is
 * the first.
 */
export type ReadingsLevel = 'stored' | 'likely' | 'every';

export interface Token {
  idx: number;
  surface: string;
  noclitic_surface?: string; // Surface without wa/fa/bi/li/ka proclitics
  lemma: string;
  root?: string;
  pos: string;
  features: string[];
  clitics: TokenClitic[];
  /** The word's other readings, likeliest first; absent when it has none. */
  alts?: AltReading[];
}

// ---------------------------------------------------------------- search ---

export interface SearchResult {
  id: number;
  part_index: number;
  page_id: number;
  /** From the index's reading-order column. Author, century and genre are metadata, not on the row. */
  death_ah?: number;
  part_label: string;
  page_number: string;
  /**
   * From `get_page`: the whole page. On a search row (API 0.8.0): the
   * page's snippet around the first highlight, `snippet_start_token` saying
   * which token it starts at; an older server sends the whole page and no
   * `snippet_start_token`.
   */
  body?: string;
  /**
   * The token index the row's `body` snippet starts at. `matched_token_indices`
   * are the page's: subtract this to place them in the snippet.
   */
  snippet_start_token?: number;
  score: number;
  /** Token indices that matched the search query (positions in the token array) */
  matched_token_indices: number[];
  /**
   * The match runs on from this page onto the next, or in from the one
   * before: `matched_token_indices` is this page's share and `secondary`
   * the other page's (corpus 4.3.0's boundary index).
   */
  crosses_page?: boolean;
  secondary?: SecondarySpan;
}

// ----------------------------------------------------------------- books ---

export interface BookMetadata {
  id: number;
  corpus?: string;
  title: string;
  author_id?: number;
  death_ah?: number;
  century_ah?: number;
  genre_id?: number;
  page_count?: number;
  token_count?: number;
  original_id?: string;
  paginated?: boolean;
  tags?: string;       // JSON array as string
  book_meta?: string;  // JSON array as string
  author_meta?: string; // JSON array as string (legacy)
  in_corpus?: boolean; // Whether book is in the corpus
  parts?: number;      // Number of parts/volumes in the book
  metadata_json?: string;  // Structured metadata blob (replaces book_meta for display)
  citation_json?: string;  // Structured citation data for MLA/Chicago formatting

  // Corpus 5.0.0. All absent from a corpus before it.
  /**
   * The book's authors as person ids, in position order. Where it is set,
   * `author_id` is the first of them (the catalogue is keyed by person) and
   * `source_author_id` keeps the id the source gave, for old links.
   */
  persons?: number[];
  /** The authors of the work this one is built on (a commentary, an abridgement), as person ids. */
  original_persons?: number[];
  source_author_id?: number;
  /** The year is an estimate or a floruit: shown as approximate. */
  death_uncertain?: boolean;
  author_canonical_key?: string;
  /** `print_matched`, `not_print_matched`, `machine_cut`, `auto_numbered` or `unknown`. */
  pagination_basis?: string;
  /** The citation in Arabic script, where the source gave one. Never in place of `citation_json`. */
  citation_arabic?: string;
}

/**
 * One person (corpus 5.0.0): `persons` in `metadata.db`, `persons.json` in
 * the catalogue. One row a person, whatever author ids the sources gave them.
 * `death_ah` is signed, negative before the Hijra; null or 0 is unknown.
 */
export interface Person {
  id: number;
  name_ar?: string | null;
  /** The short Arabic name, the one lists show (`ابن الإفليلي`); absent from a corpus built before it. */
  name_ar_short?: string | null;
  name_lat_short?: string | null;
  name_lat_full?: string | null;
  death_ah?: number | null;
  death_uncertain?: boolean | number | null;
}

/** One link of `book_persons`: `role` is `author` or `original_author`. */
export interface BookPerson {
  book_id: number;
  person_id: number;
  role: string;
  position: number;
}

// ------------------------------------------------------------------ tags ---

/** The four dimensions a tag can be in: the only fixed names; the tags themselves come from the corpus. */
export type TagDimension = 'subject' | 'form' | 'affiliation' | 'region';

/** One tag of the vocabulary (`tags` in `metadata.db`). Two levels at most, within one dimension. */
export interface Tag {
  id: number;
  dimension: string;
  slug: string;
  label: string;
  label_ar?: string | null;
  parent_id?: number | null;
  position?: number | null;
}

/** One row of `book_relations`: the book, the relation, then the base work's title, author (a person id) and book id. */
export type BookRelationRow = [number, string, string, number | null, number | null];

/**
 * What the catalogue loads once to filter, count and export by tag. `books`
 * has one row a tagged book: its id, its primary subject (0 for none), then
 * its effective tag ids (its own, its authors', and the parent of each).
 */
export interface TagCatalogData {
  tags: Tag[];
  books: number[][];
  relations: BookRelationRow[];
}

/** One of a book's effective tags: `origin` is `book`, `author` or `implied`. */
export interface EffectiveTag {
  tag_id: number;
  is_primary: boolean;
  origin: string;
}

/** A tag set on a book or a person, with where it came from. */
export interface SourcedTag {
  tag_id: number;
  is_primary: boolean;
  is_override: boolean;
  source?: string | null;
  confidence?: string | null;
  note?: string | null;
}

/** What a book's detail view shows about its tags. */
export interface BookTagDetail {
  effective: EffectiveTag[];
  own: SourcedTag[];
  relations: BookRelationRow[];
}

// ---------------------------------------------------------------- corpus ---

export interface CorpusStatus {
  ready: boolean;
  local_version: string | null;
  remote_version: string | null;
  update_available: boolean;
  update_required: boolean;
  missing_files: string[];
  total_download_size: number;
  /** The remote manifest's `notes` (what changed in remote_version), if any. */
  remote_notes: string | null;
  error: string | null;
}

export type DownloadState =
  | 'starting'
  | 'downloading'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadProgress {
  current_file: string;
  file_bytes_downloaded: number;
  file_total_bytes: number;
  overall_bytes_downloaded: number;
  overall_total_bytes: number;
  files_completed: number;
  files_total: number;
  state: DownloadState;
}
