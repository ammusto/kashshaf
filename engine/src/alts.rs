//! Tied readings (corpus 5.0.0): `corpus.db`'s `triple_alts`.
//!
//! The tagger scores every analysis the morphological database offers for a
//! word against its prediction, and several often share the top score. It
//! stores one; the others are kept per triple, each with a `share`: how often
//! the corpus has that reading's lemma for each time it has the stored one.
//! `يكون` is stored under ك.و.ن and also reads و.ك.ي; `سنة` under س.ن.و and
//! also س.ن.ن.
//!
//! A lemma or root search chooses how far into them it reaches
//! ([`Readings`]): the stored reading only, as before 5.0.0; the likely ones
//! ([`LIKELY_SHARE`]); or every one. A corpus without the table has no
//! alternates and every level is the first.

use anyhow::{Context, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// How far a lemma or root term reaches into the readings that tied.
/// Absent in a request = `Stored`, what every client before 0.9.0 means.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Readings {
    /// The reading the tagger stored.
    #[default]
    Stored,
    /// Also a word whose tied reading has a share of at least [`LIKELY_SHARE`].
    Likely,
    /// Also a word with the lemma or root among its tied readings at all.
    Every,
}

/// A tied reading is likely when its lemma is at least this common beside the
/// stored one: one occurrence for every twenty.
pub const LIKELY_SHARE: f32 = 0.05;

impl Readings {
    /// The least share a tied reading needs, or `None` when none is added.
    pub fn min_share(self) -> Option<f32> {
        match self {
            Readings::Stored => None,
            Readings::Likely => Some(LIKELY_SHARE),
            Readings::Every => Some(0.0),
        }
    }
}

/// `(lemma or root id, triple id, share)`, sorted by the id.
type Rows = Vec<(u32, u32, f32)>;

pub struct Alternates {
    by_lemma: Rows,
    by_root: Rows,
}

impl Alternates {
    /// Load from `corpus.db`; `Ok(None)` when it has no `triple_alts` rows.
    pub fn load(corpus_db: &Path) -> Result<Option<Self>> {
        let conn = Connection::open(corpus_db).with_context(|| format!("opening {:?}", corpus_db))?;
        let has: bool = conn
            .query_row("SELECT 1 FROM sqlite_master WHERE type='table' AND name='triple_alts'", [], |_| Ok(true))
            .unwrap_or(false);
        if !has {
            return Ok(None);
        }
        let mut by_lemma: Rows = Vec::new();
        let mut by_root: Rows = Vec::new();
        let mut stmt = conn.prepare("SELECT triple_id, lemma_id, root_id, share FROM triple_alts")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, f64>(3)?))
        })?;
        for row in rows {
            let (triple, lemma, root, share) = row?;
            by_lemma.push((lemma as u32, triple as u32, share as f32));
            // Root id 0 or NULL: the tied reading has no root.
            if let Some(root) = root.filter(|r| *r > 0) {
                by_root.push((root as u32, triple as u32, share as f32));
            }
        }
        if by_lemma.is_empty() {
            return Ok(None);
        }
        by_lemma.sort_unstable_by_key(|r| (r.0, r.1));
        by_root.sort_unstable_by_key(|r| (r.0, r.1));
        Ok(Some(Self { by_lemma, by_root }))
    }

    pub fn len(&self) -> usize {
        self.by_lemma.len()
    }

    pub fn is_empty(&self) -> bool {
        self.by_lemma.is_empty()
    }

    fn of(rows: &Rows, id: u32, min_share: f32) -> impl Iterator<Item = u32> + '_ {
        let from = rows.partition_point(|r| r.0 < id);
        rows[from..].iter().take_while(move |r| r.0 == id).filter(move |r| r.2 >= min_share).map(|r| r.1)
    }

    /// Triples stored under another reading that also read as this lemma.
    pub fn triples_reading_lemma(&self, lemma_id: u32, min_share: f32) -> impl Iterator<Item = u32> + '_ {
        Self::of(&self.by_lemma, lemma_id, min_share)
    }

    /// Triples stored under another reading that also read as of this root.
    pub fn triples_reading_root(&self, root_id: u32, min_share: f32) -> impl Iterator<Item = u32> + '_ {
        Self::of(&self.by_root, root_id, min_share)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A scratch database under the system's temporary folder, removed on drop.
    struct Scratch(std::path::PathBuf);
    impl Scratch {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("kashshaf-alts-{}-{}.db", name, std::process::id()));
            let _ = std::fs::remove_file(&path);
            Scratch(path)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    fn db(name: &str, rows: &[(i64, i64, Option<i64>, f64)]) -> Scratch {
        let scratch = Scratch::new(name);
        let conn = Connection::open(&scratch.0).unwrap();
        conn.execute_batch(
            "CREATE TABLE triple_alts (triple_id INTEGER NOT NULL, lemma_id INTEGER NOT NULL, root_id INTEGER, tokens INTEGER NOT NULL, share REAL NOT NULL)",
        )
        .unwrap();
        for (t, l, r, s) in rows {
            conn.execute("INSERT INTO triple_alts VALUES (?1, ?2, ?3, 1, ?4)", rusqlite::params![t, l, r, s]).unwrap();
        }
        scratch
    }

    #[test]
    fn a_level_is_a_least_share() {
        assert_eq!(Readings::Stored.min_share(), None);
        assert_eq!(Readings::Likely.min_share(), Some(LIKELY_SHARE));
        assert_eq!(Readings::Every.min_share(), Some(0.0));
        assert_eq!(serde_json::to_string(&Readings::Likely).unwrap(), "\"likely\"");
        assert_eq!(serde_json::from_str::<Readings>("\"every\"").unwrap(), Readings::Every);
    }

    #[test]
    fn readings_are_found_by_lemma_and_by_root_down_to_a_share() {
        // Triple 10 also reads lemma 7 root 3 (rarely) and lemma 8 with no root;
        // triple 11 also reads lemma 7 root 3 (often).
        let scratch = db("found", &[(10, 7, Some(3), 0.002), (10, 8, None, 0.5), (11, 7, Some(3), 1.14)]);
        let a = Alternates::load(&scratch.0).unwrap().unwrap();
        assert_eq!(a.len(), 3);
        assert_eq!(a.triples_reading_lemma(7, 0.0).collect::<Vec<_>>(), vec![10, 11]);
        assert_eq!(a.triples_reading_lemma(7, LIKELY_SHARE).collect::<Vec<_>>(), vec![11]);
        assert_eq!(a.triples_reading_root(3, 0.0).collect::<Vec<_>>(), vec![10, 11]);
        assert_eq!(a.triples_reading_root(3, LIKELY_SHARE).collect::<Vec<_>>(), vec![11]);
        assert_eq!(a.triples_reading_lemma(8, 0.0).collect::<Vec<_>>(), vec![10]);
        assert!(a.triples_reading_root(9, 0.0).next().is_none());
    }

    #[test]
    fn a_corpus_without_the_table_has_none() {
        let bare = Scratch::new("bare");
        Connection::open(&bare.0).unwrap().execute_batch("CREATE TABLE x (y)").unwrap();
        assert!(Alternates::load(&bare.0).unwrap().is_none());
        let empty = db("empty", &[]);
        assert!(Alternates::load(&empty.0).unwrap().is_none());
    }
}
