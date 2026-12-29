//! Tauri commands for frontend communication

use anyhow;
use kashshaf_lib::error::KashshafError;
use kashshaf_engine::metadata::{self, BookPerson, Person};
use kashshaf_engine::tags::{self, BookTagDetail, SourcedTag, TagCatalog};
use kashshaf_engine::{process_memory, WalkStatus};
use kashshaf_lib::search::{
    validate_wildcard_query, EngineCapabilities, PageWithMatches, SearchFilters, SearchMode,
    SearchResult, SearchResults, SearchTerm,
};
use kashshaf_lib::state::AppState;
use kashshaf_lib::tokens::{Token, TokenField};
use kashshaf_lib::variants::{compute_variants, VariantsResponse};
use rusqlite::{OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, RwLock};
use tauri::menu::{ContextMenu, MenuBuilder, MenuItemBuilder};
use tauri::{AppHandle, Manager, State};

/// Type alias for managed app state (allows hot-reloading after corpus download)
pub type ManagedAppState = Arc<RwLock<Option<Arc<AppState>>>>;

/// Helper to get AppState or return error if not ready
fn require_state(state: &ManagedAppState) -> Result<Arc<AppState>, KashshafError> {
    let guard = state
        .read()
        .map_err(|_| KashshafError::Other("Failed to acquire state lock".to_string()))?;
    guard.clone().ok_or_else(|| {
        KashshafError::CorpusNotReady(
            "Corpus data not downloaded. Please download the corpus first.".to_string(),
        )
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookMetadata {
    pub id: i64,
    pub corpus: Option<String>,
    pub title: String,
    pub author_id: Option<i64>,
    pub death_ah: Option<i64>,
    pub century_ah: Option<i64>,
    pub genre_id: Option<i64>,
    pub page_count: Option<i64>,
    pub token_count: Option<i64>,
    pub original_id: Option<String>,
    pub paginated: Option<bool>,
    pub tags: Option<String>,        // JSON array as string
    pub book_meta: Option<String>,   // JSON array as string (legacy; superseded by metadata_json)
    pub author_meta: Option<String>, // JSON array as string (legacy)
    pub in_corpus: Option<bool>,     // Whether book is in the corpus
    pub parts: Option<i64>,          // Number of parts/volumes in the book
    pub metadata_json: Option<String>,  // Structured metadata blob (replaces book_meta for display)
    pub citation_json: Option<String>,  // Structured citation data for MLA/Chicago formatting
    // Corpus 5.0.0; None from a metadata.db before it.
    pub author_canonical_key: Option<String>,
    pub pagination_basis: Option<String>,
    pub citation_arabic: Option<String>,
}

/// What the metadata export needs beyond the light catalogue.
#[derive(Debug, Clone, Serialize)]
pub struct BookExportFields {
    pub id: i64,
    pub citation_json: Option<String>,
    pub paginated: Option<bool>,
    pub corpus: Option<String>,
    pub original_id: Option<String>,
}

/// The select list `row_to_book` reads by position: the columns every
/// metadata.db has, then those of 5.0.0 (NULL from a file before it).
fn book_columns(conn: &rusqlite::Connection) -> Result<String, KashshafError> {
    metadata::book_columns(conn).map_err(|e| KashshafError::Database(e.to_string()))
}

fn row_to_book(row: &Row) -> rusqlite::Result<BookMetadata> {
    Ok(BookMetadata {
        id: row.get(0)?,
        corpus: row.get(1)?,
        title: row.get(2)?,
        author_id: row.get(3)?,
        // Signed from 5.0.0 (negative: before the Hijra); 0 is the sources' "not known".
        death_ah: metadata::known_year(row.get(4)?),
        century_ah: metadata::known_year(row.get(5)?),
        genre_id: row.get(6)?,
        page_count: row.get(7)?,
        token_count: row.get(8)?,
        original_id: row.get(9)?,
        paginated: row.get::<_, Option<i64>>(10)?.map(|v| v != 0),
        tags: row.get(11)?,
        book_meta: row.get(12)?,
        author_meta: row.get(13)?,
        in_corpus: row.get::<_, Option<i64>>(14)?.map(|v| v != 0),
        parts: row.get(15)?,
        metadata_json: row.get(16)?,
        citation_json: row.get(17)?,
        author_canonical_key: row.get(18)?,
        pagination_basis: row.get(19)?,
        citation_arabic: row.get(20)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CountAllHitsResponse {
    /// Number of triples produced by AllDocsCollector.
    pub all_docs_count: usize,
    /// total_hits from the Count collector. Should equal all_docs_count.
    pub count_collector_total: usize,
    /// First few hit triples for spot-checking.
    pub sample: Vec<(u64, u64, u64)>,
    /// Wall-clock time for the collection.
    pub elapsed_ms: u64,
}

/// Compute variants: distribution of surface forms matching a lemma or root
/// query, scoped to the user's current filters. See [`kashshaf_lib::variants`]
/// for the algorithm. Surface mode is rejected; the caller should disable the
/// Variants UI in surface mode.
#[tauri::command]
pub async fn get_variants(
    state: State<'_, ManagedAppState>,
    query: String,
    mode: Option<SearchMode>,
    filters: Option<SearchFilters>,
) -> Result<VariantsResponse, KashshafError> {
    let app_state = require_state(&state)?;
    let mode = mode.unwrap_or_default();
    let filters = filters.unwrap_or_default();
    let search_engine = app_state.search_engine.clone();
    let token_cache = app_state.token_cache.clone();

    tokio::task::spawn_blocking(move || {
        compute_variants(&search_engine, &token_cache, &query, mode, &filters)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

/// Debug command — runs the unscored hit collector and returns parity info.
/// Used during the variants feature spike to confirm AllDocsCollector and the
/// Count collector report the same total. Safe to leave shipped; small CPU cost
/// only when explicitly invoked from the frontend devtools.
#[tauri::command]
pub async fn count_all_hits(
    state: State<'_, ManagedAppState>,
    query: String,
    mode: Option<SearchMode>,
    filters: Option<SearchFilters>,
) -> Result<CountAllHitsResponse, KashshafError> {
    let app_state = require_state(&state)?;
    let mode = mode.unwrap_or_default();
    let filters = filters.unwrap_or_default();
    let search_engine = app_state.search_engine.clone();

    tokio::task::spawn_blocking(move || {
        let start = std::time::Instant::now();
        let (triples, count_total) = search_engine
            .collect_all_hits(&query, mode, &filters)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))?;
        let elapsed_ms = start.elapsed().as_millis() as u64;
        let sample: Vec<(u64, u64, u64)> = triples.iter().take(5).copied().collect();
        Ok(CountAllHitsResponse {
            all_docs_count: triples.len(),
            count_collector_total: count_total,
            sample,
            elapsed_ms,
        })
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

#[tauri::command]
pub async fn search(
    state: State<'_, ManagedAppState>,
    query: String,
    mode: Option<SearchMode>,
    filters: Option<SearchFilters>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<SearchResults, KashshafError> {
    let app_state = require_state(&state)?;
    let mode = mode.unwrap_or_default();
    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);

    // Clone what we need for the blocking task
    let search_engine = app_state.search_engine.clone();

    // Run CPU-intensive search on blocking thread pool to keep UI responsive
    tokio::task::spawn_blocking(move || {
        search_engine
            .search(&query, mode, &filters, limit, offset)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

#[tauri::command]
pub fn get_page(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
) -> Result<Option<SearchResult>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_page(id, part_index, page_id)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

/// Every page of one book in reading order, with the labels it prints.
///
/// The reader's continuous scroll pages through this: it gives adjacency
/// across part boundaries (which `page_id + 1` does not, because 45 books
/// restart their page ids per part), the part boundaries themselves, and
/// jump-to-page, from one call per book.
#[tauri::command]
pub async fn list_book_pages(
    state: State<'_, ManagedAppState>,
    id: u64,
) -> Result<Vec<kashshaf_engine::PageEntry>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .book_pages(id)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

/// The book's table of contents as a tree, or `None` when this corpus has no
/// `toc.db` (it ships with corpus 4.2.0). A book that has no headings is
/// `Some(vec![])`: the two are different things and the pane says so.
#[tauri::command]
pub async fn get_book_toc(
    state: State<'_, ManagedAppState>,
    id: u64,
) -> Result<Option<Vec<kashshaf_engine::TocNode>>, KashshafError> {
    let app_state = require_state(&state)?;
    match &app_state.toc {
        None => Ok(None),
        Some(toc) => toc
            .tree(id)
            .map(Some)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string())),
    }
}

#[tauri::command]
pub fn get_page_by_label(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_label: String,
    page_number: String,
) -> Result<Option<SearchResult>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_page_by_label(id, &part_label, &page_number)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

fn normalize_arabic_for_search(text: &str) -> String {
    text.chars()
        .filter_map(|c| match c {
            '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0671}' => None,
            'أ' | 'إ' | 'آ' => Some('ا'),
            'ؤ' => Some('و'),
            'ئ' | 'ى' => Some('ي'),
            'ک' | 'گ' | 'ڭ' => Some('ك'),
            'ی' | 'ے' => Some('ي'),
            'ۀ' | 'ە' => Some('ه'),
            'ۃ' => Some('ة'),
            'ٹ' => Some('ت'),
            'پ' => Some('ب'),
            'چ' => Some('ج'),
            'ژ' => Some('ز'),
            'ڤ' => Some('ف'),
            'ڨ' => Some('ق'),
            _ => Some(c),
        })
        .collect()
}

/// Load all book metadata at once - for caching in frontend
/// Returns ~850KB for 4,336 books (~200 bytes each)
///
/// `async`: reading and serialising the whole list takes long enough that on
/// the main thread it holds the window (no clicks, no typing) while it runs.
#[tauri::command(async)]
pub fn get_all_books(
    state: State<'_, ManagedAppState>,
) -> Result<Vec<BookMetadata>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    let mut stmt = conn
        .prepare(&format!(
            "SELECT {} FROM books ORDER BY death_ah ASC NULLS LAST, id ASC",
            book_columns(&conn)?
        ))
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let books = stmt
        .query_map([], row_to_book)
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(books)
}

/// The persons who have a book in the corpus (5.0.0): the desktop twin of the
/// catalogue's `persons.json`. Empty from a metadata.db before persons.
#[tauri::command]
pub fn get_persons(state: State<'_, ManagedAppState>) -> Result<Vec<Person>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    metadata::persons(&conn).map_err(|e| KashshafError::Database(e.to_string()))
}

/// Who wrote each book (`author`) and whose work it is built on
/// (`original_author`), in book, role and position order. Empty before 5.0.0.
#[tauri::command]
pub fn get_book_persons(state: State<'_, ManagedAppState>) -> Result<Vec<BookPerson>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    metadata::book_persons(&conn).map_err(|e| KashshafError::Database(e.to_string()))
}

/// The tag vocabulary, each book's effective tags and the works books are
/// built on: the desktop twin of the API's `/tags`. All empty from a
/// metadata.db without the tag tables.
#[tauri::command]
pub fn get_tag_catalog(state: State<'_, ManagedAppState>) -> Result<TagCatalog, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    tags::catalog(&conn).map_err(|e| KashshafError::Database(e.to_string()))
}

/// One book's tags with their origin and evidence, and what it is built on.
#[tauri::command]
pub fn get_book_tag_detail(state: State<'_, ManagedAppState>, book_id: i64) -> Result<BookTagDetail, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    tags::book_detail(&conn, book_id).map_err(|e| KashshafError::Database(e.to_string()))
}

/// One person's affiliation and region tags with their evidence.
#[tauri::command]
pub fn get_person_tags(state: State<'_, ManagedAppState>, person_id: i64) -> Result<Vec<SourcedTag>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    tags::person_tags(&conn, person_id).map_err(|e| KashshafError::Database(e.to_string()))
}

/// The export's columns for many books: the desktop twin of the API's
/// `POST /books/citations`, so the metadata export is one call on both hosts.
#[tauri::command]
pub fn get_citations(
    state: State<'_, ManagedAppState>,
    ids: Vec<i64>,
) -> Result<Vec<BookExportFields>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    let json = serde_json::to_string(&ids).map_err(|e| KashshafError::Database(e.to_string()))?;
    let mut stmt = conn
        .prepare(
            "SELECT id, citation_json, paginated, corpus, original_id FROM books
             WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id",
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    let rows = stmt
        .query_map([json], |row| {
            Ok(BookExportFields {
                id: row.get(0)?,
                citation_json: row.get(1)?,
                paginated: row.get::<_, Option<i64>>(2)?.map(|v| v != 0),
                corpus: row.get(3)?,
                original_id: row.get(4)?,
            })
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    Ok(rows)
}

#[tauri::command]
pub fn list_books(
    state: State<'_, ManagedAppState>,
    genre_id: Option<i64>,
    corpus: Option<String>,
    century_ah: Option<i64>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<BookMetadata>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    let limit = limit.unwrap_or(100);
    let offset = offset.unwrap_or(0);

    let mut sql = format!("SELECT {} FROM books WHERE 1=1", book_columns(&conn)?);

    if genre_id.is_some() {
        sql.push_str(" AND genre_id = ?1");
    }
    if corpus.is_some() {
        sql.push_str(" AND corpus = ?2");
    }
    if century_ah.is_some() {
        sql.push_str(" AND century_ah = ?3");
    }

    sql.push_str(" ORDER BY id LIMIT ?4 OFFSET ?5");

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let books = stmt
        .query_map(
            rusqlite::params![
                genre_id,
                corpus.as_deref(),
                century_ah,
                limit,
                offset
            ],
            row_to_book,
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(books)
}

#[tauri::command]
pub fn list_books_filtered(
    state: State<'_, ManagedAppState>,
    death_ah_min: Option<i64>,
    death_ah_max: Option<i64>,
    genre_ids: Option<Vec<i64>>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<BookMetadata>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    let limit = limit.unwrap_or(10000);
    let offset = offset.unwrap_or(0);

    // Build query dynamically
    let mut sql = format!("SELECT {} FROM books WHERE 1=1", book_columns(&conn)?);
    let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
    let mut param_idx = 1;

    // Date range filter
    if let Some(min) = death_ah_min {
        sql.push_str(&format!(" AND death_ah >= ?{}", param_idx));
        params.push(Box::new(min));
        param_idx += 1;
    }
    if let Some(max) = death_ah_max {
        sql.push_str(&format!(" AND death_ah <= ?{}", param_idx));
        params.push(Box::new(max));
        param_idx += 1;
    }

    // Genre filter (multiple genre IDs with OR)
    if let Some(ref genre_id_list) = genre_ids {
        if !genre_id_list.is_empty() {
            let placeholders: Vec<String> = genre_id_list
                .iter()
                .enumerate()
                .map(|(i, _)| format!("?{}", param_idx + i))
                .collect();
            sql.push_str(&format!(" AND genre_id IN ({})", placeholders.join(",")));
            for g in genre_id_list {
                params.push(Box::new(*g));
            }
            param_idx += genre_id_list.len();
        }
    }

    sql.push_str(&format!(
        " ORDER BY death_ah ASC NULLS LAST, id ASC LIMIT ?{} OFFSET ?{}",
        param_idx,
        param_idx + 1
    ));
    params.push(Box::new(limit));
    params.push(Box::new(offset));

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let param_refs: Vec<&dyn rusqlite::ToSql> = params.iter().map(|p| p.as_ref()).collect();

    let books = stmt
        .query_map(param_refs.as_slice(), row_to_book)
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(books)
}

#[tauri::command]
pub fn search_authors(
    state: State<'_, ManagedAppState>,
    query: String,
) -> Result<Vec<(i64, String, i64, i64)>, KashshafError> {
    let app_state = require_state(&state)?;
    if query.len() < 3 {
        return Ok(Vec::new());
    }

    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    // Join authors with books to get death_ah and book_count
    let mut stmt = conn
        .prepare(
            "SELECT a.id, a.author, MIN(b.death_ah) as earliest_death, COUNT(b.id) as book_count
             FROM authors a
             LEFT JOIN books b ON b.author_id = a.id
             GROUP BY a.id, a.author
             ORDER BY earliest_death ASC NULLS LAST"
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let normalized_query = normalize_arabic_for_search(&query).to_lowercase();

    let authors: Vec<(i64, String, i64, i64)> = stmt
        .query_map([], |row: &Row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<i64>>(2)?.unwrap_or(0),
                row.get::<_, i64>(3)?,
            ))
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .filter_map(|r| r.ok())
        .filter(|(_, author, _, _)| {
            let normalized_author = normalize_arabic_for_search(author).to_lowercase();
            normalized_author.contains(&normalized_query)
        })
        .take(50)
        .collect();

    Ok(authors)
}

#[tauri::command]
pub fn get_book(
    state: State<'_, ManagedAppState>,
    id: i64,
) -> Result<Option<BookMetadata>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    let mut stmt = conn
        .prepare(&format!("SELECT {} FROM books WHERE id = ?", book_columns(&conn)?))
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let book = stmt
        .query_row([id], row_to_book)
        .optional()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(book)
}

#[tauri::command]
pub fn get_genres(state: State<'_, ManagedAppState>) -> Result<Vec<(i64, String)>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    let mut stmt = conn
        .prepare("SELECT id, genre FROM genres ORDER BY id")
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let genres = stmt
        .query_map([], |row: &Row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(genres)
}

#[tauri::command]
pub fn get_authors(state: State<'_, ManagedAppState>) -> Result<Vec<(i64, String)>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    let mut stmt = conn
        .prepare("SELECT id, author FROM authors ORDER BY id")
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let authors = stmt
        .query_map([], |row: &Row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(authors)
}

#[tauri::command]
pub fn get_centuries(state: State<'_, ManagedAppState>) -> Result<Vec<(i64, i64)>, KashshafError> {
    let app_state = require_state(&state)?;
    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;

    let mut stmt = conn
        .prepare("SELECT century_ah, COUNT(*) as count FROM books WHERE century_ah IS NOT NULL GROUP BY century_ah ORDER BY century_ah")
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let centuries = stmt
        .query_map([], |row: &Row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(centuries)
}

#[tauri::command]
pub fn get_stats(state: State<'_, ManagedAppState>) -> Result<serde_json::Value, KashshafError> {
    let app_state = require_state(&state)?;
    let doc_count = app_state
        .search_engine
        .doc_count()
        .map_err(|e: anyhow::Error| KashshafError::Index(e.to_string()))?;

    let conn = app_state
        .get_metadata_db_connection()
        .map_err(|e: anyhow::Error| KashshafError::Database(e.to_string()))?;
    let book_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM books", [], |row: &Row| row.get(0))
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let (cache_size, cache_capacity) = app_state.token_cache.stats();
    let ws = app_state.search_engine.walk_stats();
    let mem = process_memory();

    Ok(serde_json::json!({
        "indexed_pages": doc_count,
        "total_books": book_count,
        "token_cache_size": cache_size,
        "token_cache_capacity": cache_capacity,
        "walks_active": ws.walks_active,
        "walks_queued": ws.walks_queued,
        "max_concurrent_walks": ws.max_concurrent_walks,
        "prefix_cache_entries": ws.prefix_cache_entries,
        "prefix_cache_bytes": ws.prefix_cache_bytes,
        "exact_counts": app_state.search_engine.exact_counts(),
        "rss_mb": mem.rss_mb(),
        "peak_rss_mb": mem.peak_rss_mb(),
        "private_mb": mem.private_mb(),
    }))
}

/// Progress of a walk-backed search (`SearchResults.walk_key`): `None` once
/// the walk has left the prefix cache.
#[tauri::command]
pub fn get_walk_status(state: State<'_, ManagedAppState>, key: String) -> Result<Option<WalkStatus>, KashshafError> {
    let app_state = require_state(&state)?;
    Ok(app_state.search_engine.walk_status(&key))
}

fn token_field_to_search_mode(field: TokenField) -> SearchMode {
    match field {
        TokenField::Surface => SearchMode::Surface,
        TokenField::Lemma => SearchMode::Lemma,
        TokenField::Root => SearchMode::Root,
    }
}

#[tauri::command]
/// A proximity chain (0.7.0): `terms` (two or three), `distances` (one per
/// link), `ordered`, `and_terms` (up to two page-level terms). The old
/// two-term arguments are still read when `terms` is absent.
#[allow(clippy::too_many_arguments)]
pub async fn proximity_search(
    state: State<'_, ManagedAppState>,
    terms: Option<Vec<SearchTerm>>,
    distances: Option<Vec<usize>>,
    ordered: Option<bool>,
    and_terms: Option<Vec<SearchTerm>>,
    term1: Option<String>,
    field1: Option<TokenField>,
    term2: Option<String>,
    field2: Option<TokenField>,
    distance: Option<usize>,
    filters: Option<SearchFilters>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<SearchResults, KashshafError> {
    let app_state = require_state(&state)?;
    let query = match terms {
        Some(terms) if !terms.is_empty() => kashshaf_engine::ProximityQuery {
            terms,
            distances: distances.unwrap_or_default(),
            ordered: ordered.unwrap_or(false),
            and_terms: and_terms.unwrap_or_default(),
        },
        _ => {
            let (Some(term1), Some(term2), Some(distance)) = (term1, term2, distance) else {
                return Err(KashshafError::Search("a proximity search needs terms and distances".to_string()));
            };
            kashshaf_engine::ProximityQuery::pair(
                &SearchTerm { query: term1, mode: token_field_to_search_mode(field1.unwrap_or(TokenField::Surface)), clitics: false, readings: Default::default() },
                &SearchTerm { query: term2, mode: token_field_to_search_mode(field2.unwrap_or(TokenField::Surface)), clitics: false, readings: Default::default() },
                distance,
            )
        }
    };
    query.validate().map_err(|e| KashshafError::Search(e.to_string()))?;

    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);

    let search_engine = app_state.search_engine.clone();

    tokio::task::spawn_blocking(move || {
        search_engine
            .proximity_chain_search(&query, &filters, limit, offset)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

/// Run engine work away from the interface thread.
async fn off_thread<T: Send + 'static>(
    state: &State<'_, ManagedAppState>,
    work: impl FnOnce(&kashshaf_engine::SearchEngine) -> anyhow::Result<T> + Send + 'static,
) -> Result<T, KashshafError> {
    let engine = require_state(state)?.search_engine.clone();
    tokio::task::spawn_blocking(move || work(&engine).map_err(|e| KashshafError::Search(e.to_string())))
        .await
        .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

/// Variants search: passages that hold several terms close together. One
/// row a book, or, with `book`, a row for each of that book's places.
#[tauri::command]
pub async fn passage_search(
    state: State<'_, ManagedAppState>,
    query: kashshaf_engine::PassageQuery,
    filters: Option<SearchFilters>,
    book: Option<u64>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<kashshaf_engine::PassageResults, KashshafError> {
    off_thread(&state, move |e| e.passage_search(&query, &filters.unwrap_or_default(), book, limit.unwrap_or(50), offset.unwrap_or(0))).await
}

/// A page's matched words for a variants search.
#[tauri::command]
pub async fn get_passage_page_matches(
    state: State<'_, ManagedAppState>,
    query: kashshaf_engine::PassageQuery,
    filters: Option<SearchFilters>,
    id: u64,
    part_index: u64,
    page_id: u64,
) -> Result<kashshaf_engine::PassagePageMatches, KashshafError> {
    off_thread(&state, move |e| e.passage_page_matches(&query, &filters.unwrap_or_default(), id, part_index, page_id)).await
}

/// Whether a typed surface, lemma or root is in the corpus and on how many
/// pages, and what it may be the start of. The term dictionary, not a search.
#[tauri::command]
pub async fn check_word_form(
    state: State<'_, ManagedAppState>,
    field: SearchMode,
    value: String,
    complete: bool,
) -> Result<kashshaf_engine::FormCheck, KashshafError> {
    off_thread(&state, move |e| e.check_form(field, &value, complete)).await
}

/// The lemma and root of a typed word, for the other rows of its form.
#[tauri::command]
pub async fn fill_word_form(
    state: State<'_, ManagedAppState>,
    field: SearchMode,
    value: String,
) -> Result<kashshaf_engine::FilledForm, KashshafError> {
    off_thread(&state, move |e| e.fill_form(field, &value)).await
}

#[tauri::command]
pub fn get_page_tokens(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
) -> Result<Vec<Token>, KashshafError> {
    use kashshaf_lib::tokens::PageKey;
    let app_state = require_state(&state)?;
    let key = PageKey::new(id, part_index, page_id);
    let tokens = app_state
        .token_cache
        .get(&key)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))?;
    Ok((*tokens).clone())
}

#[tauri::command]
pub fn get_token_at(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    idx: usize,
) -> Result<Option<Token>, KashshafError> {
    use kashshaf_lib::tokens::PageKey;
    let app_state = require_state(&state)?;
    let key = PageKey::new(id, part_index, page_id);
    app_state
        .token_cache
        .get_token_at(&key, idx)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, ManagedAppState>) -> Result<(usize, usize), KashshafError> {
    let app_state = require_state(&state)?;
    Ok(app_state.token_cache.stats())
}

#[tauri::command]
pub fn clear_token_cache(state: State<'_, ManagedAppState>) -> Result<(), KashshafError> {
    let app_state = require_state(&state)?;
    app_state.token_cache.clear();
    Ok(())
}

#[tauri::command]
pub fn get_match_positions(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    query: String,
    mode: SearchMode,
) -> Result<Vec<u32>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_match_positions(id, part_index, page_id, &query, mode)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

#[tauri::command]
pub fn get_match_positions_combined(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    terms: Vec<SearchTerm>,
) -> Result<Vec<u32>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_match_positions_combined(id, part_index, page_id, &terms)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

/// A page's highlights for the running search, with whether a match runs in
/// from the page before or out onto the next (corpus 4.3.0's boundary index).
#[tauri::command]
pub fn get_page_matches(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    terms: Vec<SearchTerm>,
) -> Result<kashshaf_engine::PageMatches, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_page_matches(id, part_index, page_id, &terms)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

#[tauri::command]
pub fn get_page_with_matches(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    query: String,
    mode: SearchMode,
) -> Result<Option<PageWithMatches>, KashshafError> {
    let app_state = require_state(&state)?;
    app_state
        .search_engine
        .get_page_with_matches(id, part_index, page_id, &query, mode)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

#[tauri::command]
pub async fn combined_search(
    state: State<'_, ManagedAppState>,
    and_terms: Vec<SearchTerm>,
    or_terms: Vec<SearchTerm>,
    filters: Option<SearchFilters>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<SearchResults, KashshafError> {
    let app_state = require_state(&state)?;
    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);

    let search_engine = app_state.search_engine.clone();

    tokio::task::spawn_blocking(move || {
        search_engine
            .combined_search(&and_terms, &or_terms, &filters, limit, offset)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NameSearchForm {
    pub patterns: Vec<String>,
    /// The form's displayed patterns, expanded here with the search's rule.
    #[serde(default)]
    pub expand: bool,
}

#[tauri::command]
pub async fn name_search(
    state: State<'_, ManagedAppState>,
    forms: Vec<NameSearchForm>,
    filters: Option<SearchFilters>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<SearchResults, KashshafError> {
    let app_state = require_state(&state)?;
    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);

    // Convert forms to the format expected by the search engine, expanding
    // displayed patterns the same way the API does.
    let patterns_by_form: Vec<Vec<String>> = forms
        .into_iter()
        .map(|f| if f.expand { kashshaf_engine::expand_name_patterns(&f.patterns) } else { f.patterns })
        .collect();

    let search_engine = app_state.search_engine.clone();

    tokio::task::spawn_blocking(move || {
        search_engine
            .name_search(&patterns_by_form, &filters, limit, offset)
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}

#[tauri::command]
pub fn get_name_match_positions(
    state: State<'_, ManagedAppState>,
    id: u64,
    part_index: u64,
    page_id: u64,
    patterns: Vec<String>,
    expand: Option<bool>,
) -> Result<Vec<u32>, KashshafError> {
    let app_state = require_state(&state)?;
    let patterns = if expand.unwrap_or(false) { kashshaf_engine::expand_name_patterns(&patterns) } else { patterns };
    app_state
        .search_engine
        .get_name_match_positions(id, part_index, page_id, &patterns)
        .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
}

/// Wildcard search - searches for Arabic text with * wildcards
/// Only works in Surface mode
/// Rules:
/// - One * per search input
/// - * cannot be at start of word
/// - Internal * requires 2+ chars before it
#[tauri::command]
pub async fn wildcard_search(
    state: State<'_, ManagedAppState>,
    query: String,
    filters: Option<SearchFilters>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<SearchResults, KashshafError> {
    let app_state = require_state(&state)?;
    let filters = filters.unwrap_or_default();
    let limit = limit.unwrap_or(50);
    let offset = offset.unwrap_or(0);

    let search_engine = app_state.search_engine.clone();
    let token_cache = app_state.token_cache.clone();

    // Validate the query first, under the grammar of the open index.
    if let Err(e) = validate_wildcard_query(&query, SearchMode::Surface, search_engine.wildcard_grammar()) {
        return Err(KashshafError::Search(e.message));
    }

    // The engine verifies adjacency itself (RegexPhraseQuery) and computes
    // exact highlight positions from the token cache in one batched pass.
    tokio::task::spawn_blocking(move || {
        search_engine
            .wildcard_search_with_cache(&query, &filters, limit, offset, Some(&token_cache))
            .map_err(|e: anyhow::Error| KashshafError::Search(e.to_string()))
    })
    .await
    .map_err(|e| KashshafError::Search(format!("Task join error: {}", e)))?
}


/// The Tools menu's labels, in the interface language. The frontend holds
/// the translations and sends them with each call; a caller that sends none
/// gets English.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(default)]
pub struct AppMenuLabels {
    settings: Option<String>,
    check_for_updates: Option<String>,
    delete_local_data: Option<String>,
    about: Option<String>,
    quit: Option<String>,
}

#[tauri::command]
pub async fn show_app_menu(
    app: AppHandle,
    x: f64,
    y: f64,
    labels: Option<AppMenuLabels>,
) -> Result<String, KashshafError> {
    let labels = labels.unwrap_or_default();
    let label = |given: &Option<String>, english: &str| -> String {
        given
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(english)
            .to_string()
    };
    // Check if local data exists to determine if delete option should be enabled
    let data_dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;
    let has_local_data = data_dir.join("corpus.db").exists()
        || data_dir.join("tantivy_index").exists()
        || data_dir.join("manifest.local.json").exists();

    let settings_item = MenuItemBuilder::with_id("settings", label(&labels.settings, "Settings"))
        .build(&app)
        .map_err(|e| KashshafError::Other(format!("Failed to create settings menu item: {}", e)))?;

    let check_updates_item = MenuItemBuilder::with_id("check_for_updates", label(&labels.check_for_updates, "Check for Updates"))
        .build(&app)
        .map_err(|e| {
            KashshafError::Other(format!(
                "Failed to create check for updates menu item: {}",
                e
            ))
        })?;

    let delete_data_item = MenuItemBuilder::with_id("delete_local_data", label(&labels.delete_local_data, "Delete Local Data"))
        .enabled(has_local_data)
        .build(&app)
        .map_err(|e| {
            KashshafError::Other(format!(
                "Failed to create delete local data menu item: {}",
                e
            ))
        })?;

    let about_item = MenuItemBuilder::with_id("about", label(&labels.about, "About"))
        .build(&app)
        .map_err(|e| KashshafError::Other(format!("Failed to create about menu item: {}", e)))?;

    let quit_item = MenuItemBuilder::with_id("quit", label(&labels.quit, "Quit"))
        .build(&app)
        .map_err(|e| KashshafError::Other(format!("Failed to create quit menu item: {}", e)))?;

    let menu = MenuBuilder::new(&app)
        .item(&settings_item)
        .item(&check_updates_item)
        .item(&delete_data_item)
        .item(&about_item)
        .item(&quit_item)
        .build()
        .map_err(|e| KashshafError::Other(format!("Failed to build menu: {}", e)))?;

    let webview_window = app
        .get_webview_window("main")
        .ok_or_else(|| KashshafError::Other("Main window not found".to_string()))?;

    // Get the underlying Window from WebviewWindow for the popup
    let window = webview_window.as_ref().window();

    // Position is relative to the window's top-left corner
    let position = tauri::PhysicalPosition::new(x as i32, y as i32);
    menu.popup_at(window.clone(), position)
        .map_err(|e| KashshafError::Other(format!("Failed to show menu: {}", e)))?;

    Ok("Menu shown".to_string())
}

// ============ Search History & Saved Searches ============

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHistoryEntry {
    pub id: i64,
    pub search_type: String,
    pub query_data: String,
    pub display_label: String,
    pub book_filter_count: i64,
    pub book_ids: Option<String>,
    pub created_at: String,
    pub is_saved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedSearchEntry {
    pub id: i64,
    pub history_id: Option<i64>,
    pub search_type: String,
    pub query_data: String,
    pub display_label: String,
    pub book_filter_count: i64,
    pub book_ids: Option<String>,
    pub created_at: String,
}

// Re-export AppUpdateStatus from kashshaf-common
pub use kashshaf_common::AppUpdateStatus;

/// Helper to get settings DB connection with table initialization
/// Works independently of AppState (before corpus is downloaded)
fn get_settings_connection() -> Result<rusqlite::Connection, KashshafError> {
    use kashshaf_common::get_settings_db_path;

    let settings_path = get_settings_db_path().map_err(|e| KashshafError::Other(e.to_string()))?;

    // Ensure parent directory exists
    if let Some(parent) = settings_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            KashshafError::Database(format!("Failed to create data directory: {}", e))
        })?;
    }

    let conn = rusqlite::Connection::open(&settings_path)
        .map_err(|e| KashshafError::Database(format!("unable to open database file: {}", e)))?;

    // Ensure tables exist
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS search_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            search_type TEXT NOT NULL,
            query_data TEXT NOT NULL,
            display_label TEXT NOT NULL,
            book_filter_count INTEGER DEFAULT 0,
            book_ids TEXT,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS saved_searches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            history_id INTEGER,
            search_type TEXT NOT NULL,
            query_data TEXT NOT NULL,
            display_label TEXT NOT NULL,
            book_filter_count INTEGER DEFAULT 0,
            book_ids TEXT,
            created_at TEXT NOT NULL,
            UNIQUE(query_data)
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_search_history_created
        ON search_history(created_at DESC);

        CREATE INDEX IF NOT EXISTS idx_saved_searches_created
        ON saved_searches(created_at DESC);
        "#,
    )
    .map_err(|e| KashshafError::Database(e.to_string()))?;

    Ok(conn)
}

// ============ Search History Commands ============

#[tauri::command]
pub fn add_to_history(
    search_type: String,
    query_data: String,
    display_label: String,
    book_filter_count: i64,
    book_ids: Option<String>,
) -> Result<i64, KashshafError> {
    let conn = get_settings_connection()?;
    let now = chrono::Utc::now().to_rfc3339();

    // A Variants search run again moves to the front of its list.
    conn.execute(
        "DELETE FROM search_history
         WHERE search_type = 'variants' AND ?1 = 'variants' AND query_data = ?2 AND book_ids IS ?3",
        rusqlite::params![search_type, query_data, book_ids],
    )
    .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    conn.execute(
        "INSERT INTO search_history (search_type, query_data, display_label, book_filter_count, book_ids, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![search_type, query_data, display_label, book_filter_count, book_ids, now],
    ).map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let id = conn.last_insert_rowid();

    // Rotate history: the last 100 Variants searches are kept, and the last
    // 100 of all the others, so neither pushes the other out.
    conn.execute(
        "DELETE FROM search_history
         WHERE (search_type = 'variants') = (?1 = 'variants') AND id NOT IN (
            SELECT id FROM search_history
            WHERE (search_type = 'variants') = (?1 = 'variants')
            ORDER BY created_at DESC LIMIT 100
        )",
        [&search_type],
    )
    .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(id)
}

#[tauri::command]
pub fn get_search_history(
    limit: Option<i64>,
    search_type: Option<String>,
) -> Result<Vec<SearchHistoryEntry>, KashshafError> {
    let conn = get_settings_connection()?;
    let limit = limit.unwrap_or(100);

    let mut stmt = conn.prepare(
        "SELECT h.id, h.search_type, h.query_data, h.display_label, h.book_filter_count, h.book_ids, h.created_at,
                CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END as is_saved
         FROM search_history h
         LEFT JOIN saved_searches s ON h.query_data = s.query_data
         WHERE ?2 IS NULL OR h.search_type = ?2
         ORDER BY h.created_at DESC
         LIMIT ?1"
    ).map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let entries = stmt
        .query_map(rusqlite::params![limit, search_type], |row: &Row| {
            Ok(SearchHistoryEntry {
                id: row.get(0)?,
                search_type: row.get(1)?,
                query_data: row.get(2)?,
                display_label: row.get(3)?,
                book_filter_count: row.get::<_, Option<i64>>(4)?.unwrap_or(0),
                book_ids: row.get(5)?,
                created_at: row.get(6)?,
                is_saved: row.get::<_, i64>(7)? == 1,
            })
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(entries)
}

#[tauri::command]
pub fn clear_history() -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    conn.execute("DELETE FROM search_history", [])
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    Ok(())
}

// ============ Saved Searches Commands ============

#[tauri::command]
pub fn save_search(
    history_id: Option<i64>,
    search_type: String,
    query_data: String,
    display_label: String,
    book_filter_count: i64,
    book_ids: Option<String>,
) -> Result<i64, KashshafError> {
    let conn = get_settings_connection()?;
    let now = chrono::Utc::now().to_rfc3339();

    // Use INSERT OR IGNORE to prevent duplicates (based on UNIQUE query_data)
    conn.execute(
        "INSERT OR IGNORE INTO saved_searches (history_id, search_type, query_data, display_label, book_filter_count, book_ids, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![history_id, search_type, query_data, display_label, book_filter_count, book_ids, now],
    ).map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    // Get the ID (either newly inserted or existing)
    let id: i64 = conn
        .query_row(
            "SELECT id FROM saved_searches WHERE query_data = ?1",
            [&query_data],
            |row| row.get(0),
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(id)
}

#[tauri::command]
pub fn unsave_search(id: i64) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    conn.execute("DELETE FROM saved_searches WHERE id = ?1", [id])
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    Ok(())
}

#[tauri::command]
pub fn unsave_search_by_query(query_data: String) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    conn.execute(
        "DELETE FROM saved_searches WHERE query_data = ?1",
        [query_data],
    )
    .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    Ok(())
}

#[tauri::command]
pub fn is_search_saved(query_data: String) -> Result<bool, KashshafError> {
    let conn = get_settings_connection()?;
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM saved_searches WHERE query_data = ?1",
            [&query_data],
            |row| row.get(0),
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;
    Ok(count > 0)
}

#[tauri::command]
pub fn get_saved_searches(limit: Option<i64>) -> Result<Vec<SavedSearchEntry>, KashshafError> {
    let conn = get_settings_connection()?;
    let limit = limit.unwrap_or(100);

    let mut stmt = conn.prepare(
        "SELECT id, history_id, search_type, query_data, display_label, book_filter_count, book_ids, created_at
         FROM saved_searches
         ORDER BY created_at DESC
         LIMIT ?1"
    ).map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let entries = stmt
        .query_map([limit], |row: &Row| {
            Ok(SavedSearchEntry {
                id: row.get(0)?,
                history_id: row.get(1)?,
                search_type: row.get(2)?,
                query_data: row.get(3)?,
                display_label: row.get(4)?,
                book_filter_count: row.get::<_, Option<i64>>(5)?.unwrap_or(0),
                book_ids: row.get(6)?,
                created_at: row.get(7)?,
            })
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(entries)
}

// ============ App Settings Commands ============

#[tauri::command]
pub fn get_app_setting(key: String) -> Result<Option<String>, KashshafError> {
    let conn = get_settings_connection()?;

    let result: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = ?1",
            [&key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| KashshafError::Database(e.to_string()))?;

    Ok(result)
}

#[tauri::command]
pub fn set_app_setting(key: String, value: String) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;

    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?1, ?2)",
        rusqlite::params![key, value],
    )
    .map_err(|e| KashshafError::Database(e.to_string()))?;

    Ok(())
}

// ============ App Update Check Command ============

#[tauri::command]
pub async fn check_app_update() -> Result<AppUpdateStatus, KashshafError> {
    use kashshaf_common::{check_app_update as check_update, fetch_app_manifest};

    let current_version = env!("CARGO_PKG_VERSION");

    match fetch_app_manifest().await {
        Ok(manifest) => Ok(check_update(current_version, &manifest)),
        Err(_e) => {
            // Return status indicating we couldn't check
            Ok(AppUpdateStatus {
                current_version: current_version.to_string(),
                latest_version: current_version.to_string(),
                min_supported_version: current_version.to_string(),
                update_required: false,
                update_available: false,
                release_notes: None,
                download_url: None,
            })
        }
    }
}

// ============ Corpus Download Commands ============

use kashshaf_common::{
    get_app_data_directory, get_corpus_data_directory, CorpusStatus, DownloadProgress,
};
use std::sync::Mutex;
use tauri::Emitter;

/// Global state for download cancellation
static DOWNLOAD_CANCEL_TX: Mutex<Option<tokio::sync::watch::Sender<bool>>> = Mutex::new(None);

/// Check corpus status - can be called before AppState is initialized
#[tauri::command]
pub async fn check_corpus_status() -> Result<CorpusStatus, KashshafError> {
    let data_dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;

    // The manifest's `min_app_version` is held against this build.
    Ok(kashshaf_lib::check_corpus_status(&data_dir, env!("CARGO_PKG_VERSION")).await)
}

/// Start corpus download - emits "download-progress" events
#[tauri::command]
pub async fn start_corpus_download(
    window: tauri::Window,
    skip_verify: Option<bool>,
) -> Result<(), KashshafError> {
    let skip_verify = skip_verify.unwrap_or(false);
    let data_dir =
        get_corpus_data_directory().map_err(|e| KashshafError::Download(e.to_string()))?;

    // Create data directory if it doesn't exist
    std::fs::create_dir_all(&data_dir)
        .map_err(|e| KashshafError::Download(format!("Failed to create data directory: {}", e)))?;

    // Fetch remote manifest
    let remote = kashshaf_lib::fetch_remote_manifest()
        .await
        .map_err(|e| KashshafError::Download(e.to_string()))?;

    // Load local manifest if exists
    let local = kashshaf_lib::load_local_manifest(&data_dir);

    // Create progress channel
    let (progress_tx, mut progress_rx) = tokio::sync::mpsc::channel::<DownloadProgress>(100);

    // Create cancellation channel
    let (cancel_tx, mut cancel_rx) = tokio::sync::watch::channel(false);

    // Store cancel sender globally
    {
        let mut guard = DOWNLOAD_CANCEL_TX.lock().unwrap();
        *guard = Some(cancel_tx);
    }

    // Spawn task to forward progress to window events
    let window_clone = window.clone();
    tokio::spawn(async move {
        while let Some(progress) = progress_rx.recv().await {
            let _ = window_clone.emit("download-progress", &progress);
        }
    });

    // Start download
    let result = kashshaf_lib::download_corpus(
        &data_dir,
        &remote,
        local.as_ref(),
        progress_tx,
        &mut cancel_rx,
        skip_verify,
    )
    .await;

    // Give the progress receiver task time to process the final message
    tokio::time::sleep(tokio::time::Duration::from_millis(100)).await;

    // Clear cancel sender
    {
        let mut guard = DOWNLOAD_CANCEL_TX.lock().unwrap();
        *guard = None;
    }

    result.map_err(|e| KashshafError::Download(e.to_string()))
}

/// Cancel ongoing download
#[tauri::command]
pub fn cancel_corpus_download() -> Result<(), KashshafError> {
    let guard = DOWNLOAD_CANCEL_TX.lock().unwrap();
    if let Some(ref tx) = *guard {
        let _ = tx.send(true);
        Ok(())
    } else {
        Err(KashshafError::Download(
            "No download in progress".to_string(),
        ))
    }
}

/// Get the application data directory
#[tauri::command]
pub fn get_data_directory() -> Result<String, KashshafError> {
    let dir = get_app_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;
    Ok(dir.to_string_lossy().to_string())
}

/// Where the corpus lives (or will live), whether it is writable, the free
/// and total space of its volume, and — when `required_bytes` is given —
/// whether a download of that size fits with the 1 GB margin. The download
/// and settings modals render this; the resolution logic stays in Rust.
/// The operating system and its version, for a bug report's details block:
/// "Windows 11 (10.0.26200)", "macOS 15.1", "Ubuntu 24.04".
#[tauri::command]
pub fn get_os_info() -> String {
    let info = os_info::get();
    let version = info.version().to_string();
    let name = info.os_type().to_string();
    match info.edition() {
        Some(edition) if !edition.is_empty() && edition != name => format!("{edition} ({version})"),
        _ if version.is_empty() || version == "Unknown" => name,
        _ => format!("{name} {version}"),
    }
}

// ============ MCP server (kashshaf-mcp) ============

/// The MCP server the installer put beside this executable, if it is there
/// and is a real program (a development build may hold an empty stand-in).
pub fn mcp_program() -> Option<std::path::PathBuf> {
    let name = if cfg!(windows) { "kashshaf-mcp.exe" } else { "kashshaf-mcp" };
    let path = std::env::current_exe().ok()?.parent()?.join(name);
    path.metadata().ok().filter(|m| m.is_file() && m.len() > 0).map(|_| path)
}

/// `kashshaf --mcp [options]`: hand over to the MCP server beside this
/// executable, on this process's stdin and stdout, and end with its exit code.
/// It is how an AppImage is connected: the program inside the image has a new
/// path at every mount, the image itself does not.
pub fn run_mcp_if_asked() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() != Some(std::ffi::OsStr::new("--mcp")) {
        return;
    }
    let code = match mcp_program() {
        Some(program) => match std::process::Command::new(&program).args(args).status() {
            Ok(status) => status.code().unwrap_or(1),
            Err(e) => {
                eprintln!("kashshaf --mcp: could not start {}: {e}", program.display());
                1
            }
        },
        None => {
            eprintln!("kashshaf --mcp: kashshaf-mcp is not beside this program");
            1
        }
    };
    std::process::exit(code);
}

/// What an MCP client is told to run to reach the MCP server on this computer.
#[derive(Debug, Serialize, PartialEq)]
pub struct McpSetup {
    /// "windows", "macos" or "linux".
    pub os: &'static str,
    /// The program, absent when there is nothing stable to point at.
    pub command: Option<String>,
    pub args: Vec<String>,
    /// Why there is no command: "missing" (not installed beside the app) or
    /// "translocated" (macOS is running the app from a temporary copy because
    /// it was not moved to Applications).
    pub problem: Option<&'static str>,
}

/// `program` is the server beside the app; `appimage` is the AppImage this
/// process was started from, if it was.
fn mcp_setup_from(os: &'static str, program: Option<std::path::PathBuf>, appimage: Option<String>) -> McpSetup {
    let none = |problem| McpSetup { os, command: None, args: Vec::new(), problem: Some(problem) };
    let Some(program) = program else { return none("missing") };
    if let Some(image) = appimage.filter(|a| !a.is_empty()) {
        return McpSetup { os, command: Some(image), args: vec!["--mcp".to_string()], problem: None };
    }
    let path = program.display().to_string();
    if os == "macos" && path.contains("/AppTranslocation/") {
        return none("translocated");
    }
    McpSetup { os, command: Some(path), args: Vec::new(), problem: None }
}

#[tauri::command]
pub fn get_mcp_setup() -> McpSetup {
    let os = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" };
    mcp_setup_from(os, mcp_program(), std::env::var("APPIMAGE").ok())
}

#[cfg(test)]
mod mcp_setup_tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn a_client_is_pointed_at_the_program_beside_the_app() {
        let s = mcp_setup_from("windows", Some(PathBuf::from(r"C:\Program Files\Kashshaf\kashshaf-mcp.exe")), None);
        assert_eq!(s.command.as_deref(), Some(r"C:\Program Files\Kashshaf\kashshaf-mcp.exe"));
        assert!(s.args.is_empty() && s.problem.is_none());
    }

    #[test]
    fn an_appimage_is_pointed_at_itself_with_the_flag() {
        let s = mcp_setup_from("linux", Some(PathBuf::from("/tmp/.mount_KashXy/usr/bin/kashshaf-mcp")), Some("/home/u/Kashshaf.AppImage".into()));
        assert_eq!(s.command.as_deref(), Some("/home/u/Kashshaf.AppImage"));
        assert_eq!(s.args, vec!["--mcp"]);
    }

    #[test]
    fn nothing_is_offered_where_the_path_would_not_last() {
        let moved = mcp_setup_from("macos", Some(PathBuf::from("/private/var/folders/x/AppTranslocation/1-2/d/Kashshaf.app/Contents/MacOS/kashshaf-mcp")), None);
        assert_eq!((moved.command, moved.problem), (None, Some("translocated")));
        assert_eq!(mcp_setup_from("linux", None, Some("/home/u/Kashshaf.AppImage".into())).problem, Some("missing"));
    }
}

#[tauri::command]
pub fn get_data_directory_info(required_bytes: Option<u64>) -> Result<kashshaf_common::DataDirInfo, KashshafError> {
    kashshaf_common::data_dir_info(required_bytes).map_err(|e| KashshafError::Other(e.to_string()))
}

/// Open the data directory in the system file manager.
#[tauri::command]
pub fn open_data_directory() -> Result<(), KashshafError> {
    let dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;
    std::fs::create_dir_all(&dir).map_err(|e| KashshafError::Other(format!("Cannot create {}: {}", dir.display(), e)))?;
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("explorer").arg(&dir).status();
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(&dir).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(&dir).status();
    match status {
        // explorer.exe returns 1 even when it opens the folder; only a spawn failure is an error.
        Ok(_) => Ok(()),
        Err(e) => Err(KashshafError::Other(format!("Could not open {}: {}", dir.display(), e))),
    }
}

/// Archive old corpus before update
#[tauri::command]
pub fn archive_old_corpus(version: String) -> Result<String, KashshafError> {
    let app_data_dir = get_app_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;

    let archive_path = kashshaf_lib::archive_old_corpus(&app_data_dir, &version)
        .map_err(|e| KashshafError::Other(e.to_string()))?;

    Ok(archive_path.to_string_lossy().to_string())
}

/// Reload AppState after download completes
/// Returns true if successful, false if data still not ready
#[tauri::command]
pub async fn reload_app_state(state: State<'_, ManagedAppState>) -> Result<bool, KashshafError> {
    let data_dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;

    // Try to create new AppState
    match AppState::new(data_dir) {
        Ok(new_state) => {
            // Swap the state inside the RwLock
            let mut guard = state.write().map_err(|_| {
                KashshafError::Other("Failed to acquire state write lock".to_string())
            })?;
            *guard = Some(Arc::new(new_state));
            println!("AppState reloaded successfully after corpus download");
            Ok(true)
        }
        Err(e) => {
            eprintln!("Failed to reload AppState: {}", e);
            Ok(false)
        }
    }
}

// ============ Engine capabilities / exact counts ============

/// What the frontend needs to know about the open index: wildcard grammar,
/// exact-counts state, walk cap.
#[tauri::command]
pub fn get_capabilities(state: State<'_, ManagedAppState>) -> Result<EngineCapabilities, KashshafError> {
    let app_state = require_state(&state)?;
    Ok(app_state.search_engine.capabilities())
}

/// Apply the "Exact counts" setting to the running engine (no restart) and
/// persist it in `user_settings.exact_counts`.
#[tauri::command]
pub fn set_exact_counts(state: State<'_, ManagedAppState>, enabled: bool) -> Result<EngineCapabilities, KashshafError> {
    set_user_setting("exact_counts".to_string(), if enabled { "true".to_string() } else { "false".to_string() })?;
    let app_state = require_state(&state)?;
    app_state.search_engine.set_exact_counts(enabled);
    Ok(app_state.search_engine.capabilities())
}

// ============ User Settings Commands ============

/// Mode, download prompt and announcement state: readable before AppState
/// exists, so these go straight to `settings.db` rather than through it.
const USER_SETTINGS_TABLE: &str = "user_settings";

/// `settings.db` with `user_settings` present. On the first run the data
/// directory itself may be missing; `open_settings_db` creates it.
fn open_user_settings() -> Result<rusqlite::Connection, KashshafError> {
    let path = kashshaf_common::get_settings_db_path().map_err(|e| KashshafError::Other(e.to_string()))?;
    let conn = kashshaf_common::open_settings_db(&path).map_err(|e| KashshafError::Database(e.to_string()))?;
    kashshaf_common::ensure_kv_table(&conn, USER_SETTINGS_TABLE)
        .map_err(|e| KashshafError::Database(e.to_string()))?;
    Ok(conn)
}

/// Get a user setting by key
/// Can be called before AppState is initialized (uses settings.db directly)
#[tauri::command]
pub fn get_user_setting(key: String) -> Result<Option<String>, KashshafError> {
    let conn = open_user_settings()?;
    kashshaf_common::get_kv(&conn, USER_SETTINGS_TABLE, &key)
        .map_err(|e| KashshafError::Database(e.to_string()))
}

/// Set a user setting
/// Can be called before AppState is initialized (uses settings.db directly)
#[tauri::command]
pub fn set_user_setting(key: String, value: String) -> Result<(), KashshafError> {
    let conn = open_user_settings()?;
    kashshaf_common::set_kv(&conn, USER_SETTINGS_TABLE, &key, &value)
        .map_err(|e| KashshafError::Database(e.to_string()))
}

/// Check if corpus files exist (tantivy_index + corpus.db)
/// Returns true if both exist, false otherwise
#[tauri::command]
pub fn corpus_exists() -> Result<bool, KashshafError> {
    let data_dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;

    let index_path = data_dir.join("tantivy_index");
    let db_path = data_dir.join("corpus.db");

    // triples.bin is deliberately not required: it is an optional startup
    // accelerator and a corpus without it works exactly the same.
    let exists = index_path.exists() && db_path.exists();
    Ok(exists)
}

/// Delete local corpus data (corpus.db, triples.bin, tantivy_index, boundary_index, manifest.local.json)
/// Preserves settings.db (search history, saved searches, user preferences)
/// Returns the number of items deleted
#[tauri::command]
pub fn delete_local_data(state: State<'_, ManagedAppState>) -> Result<u32, KashshafError> {
    let data_dir = get_corpus_data_directory().map_err(|e| KashshafError::Other(e.to_string()))?;

    // First, clear the AppState to release any file handles
    {
        let mut guard = state.write().map_err(|_| {
            KashshafError::Other("Failed to acquire state write lock".to_string())
        })?;
        *guard = None;
        println!("AppState cleared before deleting local data");
    }

    let mut deleted_count: u32 = 0;

    // Delete corpus.db
    let db_path = data_dir.join("corpus.db");
    if db_path.exists() {
        std::fs::remove_file(&db_path)
            .map_err(|e| KashshafError::Other(format!("Failed to delete corpus.db: {}", e)))?;
        println!("Deleted: {:?}", db_path);
        deleted_count += 1;
    }

    // Delete the triples.bin sidecar (optional file: absent on older corpora)
    let sidecar_path = data_dir.join(kashshaf_engine::TRIPLES_SIDECAR_NAME);
    if sidecar_path.exists() {
        std::fs::remove_file(&sidecar_path).map_err(|e| {
            KashshafError::Other(format!("Failed to delete {}: {}", kashshaf_engine::TRIPLES_SIDECAR_NAME, e))
        })?;
        println!("Deleted: {:?}", sidecar_path);
        deleted_count += 1;
    }

    // Delete tantivy_index directory
    let index_path = data_dir.join("tantivy_index");
    if index_path.exists() {
        std::fs::remove_dir_all(&index_path)
            .map_err(|e| KashshafError::Other(format!("Failed to delete tantivy_index: {}", e)))?;
        println!("Deleted: {:?}", index_path);
        deleted_count += 1;
    }

    // Delete the boundary index. A search still running can hold its files
    // open, and Windows then refuses; that is not an error here, because
    // the next download keeps whatever is left and still whole.
    let boundary_path = data_dir.join("boundary_index");
    if boundary_path.exists() {
        match std::fs::remove_dir_all(&boundary_path) {
            Ok(()) => {
                println!("Deleted: {:?}", boundary_path);
                deleted_count += 1;
            }
            Err(e) => eprintln!("Could not delete boundary_index (in use?): {}", e),
        }
    }

    // Delete manifest.local.json (download tracking file)
    let manifest_path = data_dir.join("manifest.local.json");
    if manifest_path.exists() {
        std::fs::remove_file(&manifest_path)
            .map_err(|e| KashshafError::Other(format!("Failed to delete manifest.local.json: {}", e)))?;
        println!("Deleted: {:?}", manifest_path);
        deleted_count += 1;
    }

    println!("Local data deletion complete. {} items deleted.", deleted_count);
    Ok(deleted_count)
}

// ============ Announcements Commands ============

/// Announcements manifest structure from CDN
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnnouncementsManifest {
    pub schema_version: i64,
    pub announcements: Vec<Announcement>,
    /// Retired announcements, kept as a history.
    #[serde(default)]
    pub archived: Vec<Announcement>,
}

/// Announcement entry
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Announcement {
    pub id: String,
    pub title: String,
    pub body: String,
    pub body_format: String,
    #[serde(rename = "type")]
    pub announcement_type: String,
    pub priority: String,
    pub target: String,
    pub min_app_version: Option<String>,
    pub max_app_version: Option<String>,
    pub starts_at: String,
    pub expires_at: Option<String>,
    pub dismissible: bool,
    pub show_once: bool,
    pub action: Option<AnnouncementAction>,
    /// Other languages, keyed by language code; the main text is English.
    #[serde(default)]
    pub translations: Option<std::collections::HashMap<String, AnnouncementTranslation>>,
}

/// An announcement's text in one other language. A missing part falls
/// back to the main text.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnnouncementTranslation {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub action_label: Option<String>,
}

/// Announcement action button
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnnouncementAction {
    pub label: String,
    pub url: String,
}

const ANNOUNCEMENTS_URL: &str = "https://cdn.kashshaf.com/announcements.json";
const SUPPORTED_ANNOUNCEMENTS_SCHEMA: i64 = 1;

// ============ Collections Commands ============

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    pub book_ids: Vec<i64>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ensure collections table exists in settings DB
fn ensure_collections_table(conn: &rusqlite::Connection) -> Result<(), KashshafError> {
    conn.execute(
        "CREATE TABLE IF NOT EXISTS collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            description TEXT,
            book_ids TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )",
        [],
    )
    .map_err(|e| KashshafError::Database(e.to_string()))?;
    Ok(())
}

/// Create a new collection
#[tauri::command]
pub fn create_collection(
    name: String,
    book_ids: Vec<i64>,
    description: Option<String>,
) -> Result<Collection, KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    let now = chrono::Utc::now().to_rfc3339();
    let book_ids_json = serde_json::to_string(&book_ids)
        .map_err(|e| KashshafError::Other(format!("Failed to serialize book_ids: {}", e)))?;

    // Truncate description to 150 chars
    let desc = description.map(|d| d.chars().take(150).collect::<String>());

    conn.execute(
        "INSERT INTO collections (name, description, book_ids, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![name, desc, book_ids_json, now, now],
    )
    .map_err(|e: rusqlite::Error| {
        if e.to_string().contains("UNIQUE constraint failed") {
            KashshafError::Database(format!("Collection \"{}\" already exists", name))
        } else {
            KashshafError::Database(e.to_string())
        }
    })?;

    let id = conn.last_insert_rowid();

    Ok(Collection {
        id,
        name,
        description: desc,
        book_ids,
        created_at: now.clone(),
        updated_at: now,
    })
}

/// Get all collections
#[tauri::command]
pub fn get_collections() -> Result<Vec<Collection>, KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    let mut stmt = conn
        .prepare(
            "SELECT id, name, description, book_ids, created_at, updated_at
             FROM collections
             ORDER BY created_at DESC",
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    let collections = stmt
        .query_map([], |row: &Row| {
            let book_ids_json: String = row.get(3)?;
            let book_ids: Vec<i64> = serde_json::from_str(&book_ids_json).unwrap_or_default();
            Ok(Collection {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                book_ids,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(collections)
}

/// Update collection's book IDs
#[tauri::command]
pub fn update_collection_books(id: i64, book_ids: Vec<i64>) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    let now = chrono::Utc::now().to_rfc3339();
    let book_ids_json = serde_json::to_string(&book_ids)
        .map_err(|e| KashshafError::Other(format!("Failed to serialize book_ids: {}", e)))?;

    let rows_affected = conn
        .execute(
            "UPDATE collections SET book_ids = ?1, updated_at = ?2 WHERE id = ?3",
            rusqlite::params![book_ids_json, now, id],
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    if rows_affected == 0 {
        return Err(KashshafError::Database(format!(
            "Collection with id {} not found",
            id
        )));
    }

    Ok(())
}

/// Update collection's description
#[tauri::command]
pub fn update_collection_description(
    id: i64,
    description: Option<String>,
) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    let now = chrono::Utc::now().to_rfc3339();
    let desc = description.map(|d| d.chars().take(150).collect::<String>());

    let rows_affected = conn
        .execute(
            "UPDATE collections SET description = ?1, updated_at = ?2 WHERE id = ?3",
            rusqlite::params![desc, now, id],
        )
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    if rows_affected == 0 {
        return Err(KashshafError::Database(format!(
            "Collection with id {} not found",
            id
        )));
    }

    Ok(())
}

/// Rename a collection
#[tauri::command]
pub fn rename_collection(id: i64, name: String) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    let now = chrono::Utc::now().to_rfc3339();

    let rows_affected = conn
        .execute(
            "UPDATE collections SET name = ?1, updated_at = ?2 WHERE id = ?3",
            rusqlite::params![name, now, id],
        )
        .map_err(|e: rusqlite::Error| {
            if e.to_string().contains("UNIQUE constraint failed") {
                KashshafError::Database(format!("Collection \"{}\" already exists", name))
            } else {
                KashshafError::Database(e.to_string())
            }
        })?;

    if rows_affected == 0 {
        return Err(KashshafError::Database(format!(
            "Collection with id {} not found",
            id
        )));
    }

    Ok(())
}

/// Delete a collection
#[tauri::command]
pub fn delete_collection(id: i64) -> Result<(), KashshafError> {
    let conn = get_settings_connection()?;
    ensure_collections_table(&conn)?;

    conn.execute("DELETE FROM collections WHERE id = ?1", [id])
        .map_err(|e: rusqlite::Error| KashshafError::Database(e.to_string()))?;

    Ok(())
}

/// Fetch announcements from CDN using reqwest (no CORS restrictions)
/// Returns the manifest or an error
#[tauri::command]
pub async fn fetch_announcements() -> Result<AnnouncementsManifest, KashshafError> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| KashshafError::Network(format!("Failed to create HTTP client: {}", e)))?;

    let response = client
        .get(ANNOUNCEMENTS_URL)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| KashshafError::Network(format!("Failed to fetch announcements: {}", e)))?;

    if !response.status().is_success() {
        return Err(KashshafError::Network(format!(
            "Failed to fetch announcements: HTTP {}",
            response.status()
        )));
    }

    let manifest: AnnouncementsManifest = response
        .json()
        .await
        .map_err(|e| KashshafError::Network(format!("Failed to parse announcements JSON: {}", e)))?;

    // Validate schema version
    if manifest.schema_version != SUPPORTED_ANNOUNCEMENTS_SCHEMA {
        return Err(KashshafError::Other(format!(
            "Unsupported announcements schema version: {}",
            manifest.schema_version
        )));
    }

    Ok(manifest)
}
