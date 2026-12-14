//! The `pages` table of corpus 6.0.0 against the index it replaces as the
//! source of a book's page list.
//!
//! Both are written from the same source, so for any book the table must
//! give what the index gives: the same pages, in the same order, with the
//! same strings. Gated on `KASHSHAF_SAMPLE_DIR`; skipped without it, and
//! for a corpus that has no such table (schema 5).
//!
//! ```text
//! KASHSHAF_SAMPLE_DIR="<a corpus at schema 6>" cargo test --release --test pages_table -- --nocapture
//! ```

use kashshaf_engine::{EngineConfig, SearchEngine, TokenCache};
use std::path::PathBuf;
use std::sync::Arc;

fn open() -> Option<(SearchEngine, PathBuf)> {
    let dir = PathBuf::from(std::env::var_os("KASHSHAF_SAMPLE_DIR")?);
    let db = dir.join("corpus.db");
    let mut engine = SearchEngine::open_with_corpus(&dir.join("tantivy_index"), Some(&db), EngineConfig::default()).expect("open the index");
    let cache = TokenCache::new(db.clone(), 100).expect("open corpus.db");
    if !cache.has_pages_table() {
        eprintln!("this corpus has no pages table: skipped");
        return None;
    }
    engine.set_token_cache(Arc::new(cache));
    Some((engine, db))
}

/// The longest books, a few short ones, and the first by id.
fn books(db: &PathBuf) -> Vec<u64> {
    let conn = rusqlite::Connection::open(db).expect("open");
    let mut ids: Vec<u64> = Vec::new();
    for sql in [
        "SELECT book_id FROM pages GROUP BY book_id ORDER BY COUNT(*) DESC LIMIT 3",
        "SELECT book_id FROM pages GROUP BY book_id ORDER BY COUNT(*) ASC LIMIT 3",
        "SELECT DISTINCT book_id FROM pages ORDER BY book_id LIMIT 3",
        "SELECT DISTINCT book_id FROM pages WHERE page_number = '' LIMIT 2",
    ] {
        let mut stmt = conn.prepare(sql).expect("prepare");
        for id in stmt.query_map([], |r| r.get::<_, i64>(0)).expect("query").filter_map(|r| r.ok()) {
            if !ids.contains(&(id as u64)) {
                ids.push(id as u64);
            }
        }
    }
    ids
}

#[test]
fn the_table_gives_what_the_index_gives() {
    let Some((engine, db)) = open() else { return };
    let books = books(&db);
    assert!(!books.is_empty(), "the corpus has no pages");
    for book in books {
        let from_table = engine.book_page_labels(book).expect("from the table");
        let from_index = engine.book_page_labels_from_index(book).expect("from the index");
        assert!(!from_table.is_empty(), "book {book} has no pages");
        assert_eq!(from_table.len(), from_index.len(), "book {book}: page count");
        assert_eq!(from_table, from_index, "book {book}: the lists differ");
    }
}

#[test]
fn a_page_is_found_by_its_label_first_in_reading_order() {
    let Some((engine, db)) = open() else { return };
    for book in books(&db) {
        let pages = engine.book_page_labels(book).expect("pages");
        // Every label the book has, at its first page in reading order.
        let mut first: std::collections::HashMap<(&str, &str), (u64, u64)> = std::collections::HashMap::new();
        for (part, page, label, number) in &pages {
            first.entry((label.as_str(), number.as_str())).or_insert((*part, *page));
        }
        for ((label, number), (part, page)) in first.into_iter().take(40) {
            let found = engine.get_page_by_label(book, label, number).expect("lookup").unwrap_or_else(|| panic!("book {book} {label}:{number} not found"));
            assert_eq!((found.part_index, found.page_id), (part, page), "book {book} {label}:{number}");
        }
        assert!(engine.get_page_by_label(book, "no such volume", "no such page").expect("lookup").is_none());
    }
}
