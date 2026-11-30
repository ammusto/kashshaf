//! Token types and field matching

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenClitic {
    #[serde(rename = "type")]
    pub clitic_type: String,
    pub display: String,
}

/// A reading that tied with the stored one in the tagger (corpus 5.0.0,
/// `triple_alts`): its lemma and root, and how often the corpus has that
/// lemma for each time it has the stored one.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AltReading {
    pub lemma: String,
    pub root: Option<String>,
    pub share: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Token {
    pub idx: usize,
    pub surface: String,
    pub noclitic_surface: Option<String>,
    pub lemma: String,
    pub root: Option<String>,
    pub pos: String,
    pub features: Vec<String>,
    pub clitics: Vec<TokenClitic>,
    /// The other readings of the word, likeliest first. Absent when it has
    /// none, and from any corpus before 5.0.0.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alts: Vec<AltReading>,
}

/// Cache key for a page: the full `page_tokens` primary key.
///
/// `page_id` is **not** unique within a book — 45 books in corpus 3.0.0 restart
/// page numbering per part (28,846 colliding `(book_id, page_id)` pairs), so
/// `part_index` is required to address a page.
#[derive(Debug, Clone, Copy, Hash, PartialEq, Eq, PartialOrd, Ord)]
pub struct PageKey {
    pub id: u64,
    pub part_index: u64,
    pub page_id: u64,
}

impl PageKey {
    pub fn new(id: u64, part_index: u64, page_id: u64) -> Self {
        Self { id, part_index, page_id }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TokenField {
    Surface,
    Lemma,
    Root,
}

impl TokenField {
    pub fn matches(&self, token: &Token, value: &str) -> bool {
        match self {
            TokenField::Surface => token.surface == value,
            TokenField::Lemma => token.lemma == value,
            TokenField::Root => token.root.as_deref() == Some(value),
        }
    }

    pub fn get_value<'a>(&self, token: &'a Token) -> Option<&'a str> {
        match self {
            TokenField::Surface => Some(&token.surface),
            TokenField::Lemma => Some(&token.lemma),
            TokenField::Root => token.root.as_deref(),
        }
    }
}
