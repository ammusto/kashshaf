//! `corpus.db` / `metadata.db` version gating and small shared queries.

use anyhow::{anyhow, Result};
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

/// `db_info.schema_version` values this engine can read.
///
/// * 1 — original layout
/// * 2 — `parts` column in `metadata.db` (no change to `corpus.db` reads)
/// * 3 — `page_tokens.encoding`, `WITHOUT ROWID`, `token_codec`, root index
/// * 4 — `triples` table + `token_definitions.triple_id` (compound index)
/// * 5 — `sources` and `token_definitions.source_id` (where a token's analysis came from);
///   read the same way as 4. Corpus 5.0.0 also adds `triple_alts`, which is optional.
/// * 6 — `pages` table (part label and page number per page); everything else
///   read as in 5
pub const MIN_SUPPORTED_DB_SCHEMA: i64 = 5;
pub const MAX_SUPPORTED_DB_SCHEMA: i64 = 6;

/// The oldest corpus this engine reads. From 5.0.0 punctuation, digits and
/// Latin letters end a word, years are signed and authors are persons; an
/// earlier corpus would have its highlights on the wrong words.
pub const MIN_SUPPORTED_CORPUS_MAJOR: u64 = 5;

/// The major number of a corpus version (`5` of `5.0.0` or `v5.1`), if it has one.
pub fn corpus_major(version: &str) -> Option<u64> {
    let v = version.trim();
    let v = v.strip_prefix('v').or_else(|| v.strip_prefix('V')).unwrap_or(v);
    let digits: String = v.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

/// True when a corpus of this version is one this engine reads.
pub fn corpus_version_supported(version: &str) -> bool {
    corpus_major(version).map_or(false, |m| m >= MIN_SUPPORTED_CORPUS_MAJOR)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DbInfo {
    pub corpus_version: String,
    pub schema_version: i64,
}

/// Read `db_info` from a database, or `None` if the table is missing (legacy build).
pub fn read_db_info(path: &Path) -> Result<Option<DbInfo>> {
    let conn = Connection::open(path)?;
    read_db_info_conn(&conn)
}

pub fn read_db_info_conn(conn: &Connection) -> Result<Option<DbInfo>> {
    let table_exists: bool = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='db_info'",
            [],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if !table_exists {
        return Ok(None);
    }
    let row: Option<(String, i64)> = conn
        .query_row(
            "SELECT corpus_version, schema_version FROM db_info LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(row.map(|(corpus_version, schema_version)| DbInfo {
        corpus_version,
        schema_version,
    }))
}

/// Refuse to open a `corpus.db` this build cannot read: one from before
/// corpus 5.0.0 (or with no version at all), or with a newer schema.
pub fn check_corpus_schema_supported(corpus_db: &Path) -> Result<Option<DbInfo>> {
    let info = read_db_info(corpus_db)?;
    match &info {
        None => {
            return Err(anyhow!(
                "corpus.db has no version: it is from before corpus {}.0.0, which this app requires. \
                 Re-download the corpus.",
                MIN_SUPPORTED_CORPUS_MAJOR
            ))
        }
        Some(i) if !corpus_version_supported(&i.corpus_version) => {
            return Err(anyhow!(
                "corpus {} is too old for this app, which requires corpus {}.0.0 or later. \
                 Re-download the corpus.",
                i.corpus_version,
                MIN_SUPPORTED_CORPUS_MAJOR
            ))
        }
        Some(_) => {}
    }
    if let Some(ref i) = info {
        if i.schema_version > MAX_SUPPORTED_DB_SCHEMA {
            return Err(anyhow!(
                "corpus.db schema version {} is newer than this app supports (max {}). \
                 Please update Kashshaf.",
                i.schema_version,
                MAX_SUPPORTED_DB_SCHEMA
            ));
        }
        if i.schema_version < MIN_SUPPORTED_DB_SCHEMA {
            return Err(anyhow!(
                "corpus.db schema version {} is too old for this app (min {}). \
                 Re-download the corpus.",
                i.schema_version,
                MIN_SUPPORTED_DB_SCHEMA
            ));
        }
    }
    Ok(info)
}

/// Verify that corpus.db and metadata.db were built from the same corpus_version.
/// If either DB lacks `db_info`, the check is skipped (legacy build).
pub fn verify_corpus_versions_match(corpus_path: &Path, metadata_path: &Path) -> Result<()> {
    let c = read_db_info(corpus_path)?.map(|i| i.corpus_version);
    let m = read_db_info(metadata_path)?.map(|i| i.corpus_version);
    match (c, m) {
        (Some(c), Some(m)) if c != m => Err(anyhow!(
            "corpus.db and metadata.db are out of sync (corpus={}, metadata={}). \
             Re-download the corpus to restore alignment.",
            c,
            m
        )),
        _ => Ok(()),
    }
}

/// Does `page_tokens` carry the `encoding` column (schema >= 3)?
pub fn page_tokens_has_encoding(conn: &Connection) -> Result<bool> {
    let mut stmt = conn.prepare("PRAGMA table_info(page_tokens)")?;
    let names = stmt.query_map([], |r| r.get::<_, String>(1))?;
    for n in names {
        if n? == "encoding" {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Idempotent: make sure the lookup indexes the engine relies on exist.
/// Schema 3 databases ship with both; older ones get them created here.
pub fn ensure_corpus_indexes(conn: &Connection) -> Result<Vec<&'static str>> {
    let mut created = Vec::new();
    for (name, sql) in [
        (
            "idx_token_def_lemma",
            "CREATE INDEX IF NOT EXISTS idx_token_def_lemma ON token_definitions(lemma_id)",
        ),
        (
            "idx_token_def_root",
            "CREATE INDEX IF NOT EXISTS idx_token_def_root ON token_definitions(root_id)",
        ),
    ] {
        let exists: bool = conn
            .query_row(
                "SELECT 1 FROM sqlite_master WHERE type='index' AND name=?1",
                [name],
                |_| Ok(true),
            )
            .optional()?
            .unwrap_or(false);
        if !exists {
            conn.execute_batch(sql)?;
            created.push(name);
        }
    }
    Ok(created)
}
