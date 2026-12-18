//! The corpus's vocabulary with page counts: what a word form typed into the
//! Variants form is checked against, and completed from.
//!
//! The counts come from the index's term dictionary: one pass over it reads
//! the number of pages of every triple (a surface with one lemma and one
//! root), and the count of a surface, a lemma or a root is the sum over its
//! triples. No postings are read and nothing is searched. A page holding two
//! triples of one lemma is counted twice, so a count made of more than one
//! triple is an upper bound and says so (`exact: false`).
//!
//! Values are cleaned as the index was: vowel marks go, alif forms and the
//! other letters `normalize_arabic` folds are folded for a surface, a root is
//! its radicals with dots between them however it was typed. Lemmas are
//! stored with their hamzas (`أحمد`), so a lemma is looked up as written, but
//! completed with the alif and the yāʾ in any spelling: `احم` offers `أحمد`.

use crate::normalize::{normalize_arabic, normalize_root_query};
use crate::search::SearchMode;
use crate::triples::TripleMaps;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use tantivy::schema::Field;
use tantivy::Searcher;

/// Completions offered at most.
pub const COMPLETIONS: usize = 10;

/// Letters typed before completions are offered.
pub fn completion_min_letters(field: SearchMode) -> usize {
    match field {
        SearchMode::Surface => 3,
        SearchMode::Lemma | SearchMode::Root => 2,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Completion {
    pub value: String,
    pub pages: u64,
}

/// What is known of one typed value, or of one word of it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WordCheck {
    /// The value as it is looked up.
    pub value: String,
    /// Pages it is on; 0 when the corpus does not have it.
    pub pages: u64,
    /// False when `pages` is an upper bound.
    pub exact: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormCheck {
    /// The whole value as it is looked up.
    pub cleaned: String,
    /// One entry a word.
    pub words: Vec<WordCheck>,
    /// More frequent first; for a value of several words, of its last word.
    pub completions: Vec<Completion>,
    pub elapsed_us: u64,
}

/// The three rows of a form, as `fill_in` finds them.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct FilledForm {
    pub surface: Option<String>,
    pub lemma: Option<String>,
    pub root: Option<String>,
}

pub struct Lexicon {
    /// Pages in the corpus: no count exceeds it.
    docs: u64,
    /// Pages by triple id.
    triple_pages: Vec<u32>,
    /// Summed pages by lemma id and by root id.
    lemma_pages: Vec<u32>,
    root_pages: Vec<u32>,
    /// Place in string order by lemma id and by root id.
    lemma_pos: Vec<u32>,
    root_pos: Vec<u32>,
}

const NOWHERE: u32 = u32::MAX;

fn positions(ids: &[u32]) -> Vec<u32> {
    let mut out = vec![NOWHERE; ids.iter().max().map_or(0, |m| *m as usize + 1)];
    for (pos, &id) in ids.iter().enumerate() {
        out[id as usize] = pos as u32;
    }
    out
}

/// Words of a typed value: everything that ends a word in the corpus ends one
/// here, and vowel marks are dropped.
fn words_of(text: &str) -> Vec<String> {
    let mut spaced = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '\u{064B}'..='\u{065F}' | '\u{0670}') {
            continue;
        }
        spaced.push(if crate::snippet::is_word_letter(c) { c } else { ' ' });
    }
    spaced.split_whitespace().filter(|w| w.chars().any(|c| c != '\u{0640}')).map(|w| w.to_string()).collect()
}

/// A value's words, cleaned as the index keeps that field.
pub fn clean(field: SearchMode, value: &str) -> Vec<String> {
    match field {
        SearchMode::Surface => words_of(value).iter().map(|w| normalize_arabic(w)).filter(|w| !w.is_empty()).collect(),
        SearchMode::Lemma => words_of(value).into_iter().map(|w| w.replace('ٱ', "ا")).collect(),
        SearchMode::Root => {
            // Radicals apart (`ق و ل`) are one root; whole words are a root each.
            let words: Vec<String> = value.split_whitespace().map(|w| words_of(w).concat()).filter(|w| !w.is_empty()).collect();
            let apart = words.len() > 1 && words.iter().all(|w| w.chars().count() == 1);
            let words = if apart { vec![words.concat()] } else { words };
            words.iter().map(|w| normalize_root_query(w)).filter(|w| !w.is_empty()).collect()
        }
    }
}

/// The spellings a lemma's prefix may be stored under: an alif in any of its
/// forms, a final yāʾ with or without dots.
fn lemma_spellings(prefix: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    for c in prefix.chars() {
        let forms: &[char] = match c {
            'ا' => &['ا', 'أ', 'إ', 'آ'],
            'ي' => &['ي', 'ى'],
            'ى' => &['ى', 'ي'],
            _ => &[],
        };
        if forms.is_empty() || out.len() > 64 {
            out.iter_mut().for_each(|s| s.push(c));
            continue;
        }
        out = out.iter().flat_map(|s| forms.iter().map(move |f| format!("{s}{f}"))).collect();
    }
    out
}

/// The ten most frequent of a stream of candidates.
struct Best(Vec<(u64, String)>);

impl Best {
    fn offer(&mut self, pages: u64, value: &str) {
        if pages == 0 || (self.0.len() == COMPLETIONS && self.0[COMPLETIONS - 1].0 >= pages) {
            return;
        }
        let at = self.0.partition_point(|(p, _)| *p >= pages);
        self.0.insert(at, (pages, value.to_string()));
        self.0.truncate(COMPLETIONS);
    }
}

impl Lexicon {
    /// One pass over the term dictionary of the `tokens` field.
    pub fn read(searcher: &Searcher, tokens: Field, t: &TripleMaps) -> Result<Self> {
        let mut triple_pages: Vec<u32> = vec![0; t.triple_count() + 1];
        for seg in searcher.segment_readers() {
            let inverted = seg.inverted_index(tokens)?;
            let mut terms = inverted.terms().stream()?;
            while terms.advance() {
                let Some(id) = std::str::from_utf8(terms.key()).ok().and_then(|s| s.parse::<usize>().ok()) else { continue };
                if id >= triple_pages.len() {
                    triple_pages.resize(id + 1, 0);
                }
                triple_pages[id] = triple_pages[id].saturating_add(terms.value().doc_freq);
            }
        }
        let lemma_pos = positions(t.lemma_ids());
        let root_pos = positions(t.root_ids());
        let mut lemma_pages = vec![0u32; lemma_pos.len()];
        let mut root_pages = vec![0u32; root_pos.len()];
        for (triple, &n) in triple_pages.iter().enumerate() {
            if n == 0 {
                continue;
            }
            if let Some(p) = lemma_pages.get_mut(t.lemma_of_triple(triple as u32) as usize) {
                *p = p.saturating_add(n);
            }
            if let Some(p) = root_pages.get_mut(t.root_of_triple(triple as u32) as usize) {
                *p = p.saturating_add(n);
            }
        }
        Ok(Self { docs: searcher.num_docs(), triple_pages, lemma_pages, root_pages, lemma_pos, root_pos })
    }

    pub fn docs(&self) -> u64 {
        self.docs
    }

    /// Pages holding this triple.
    pub fn pages_of_triple(&self, triple: u32) -> u64 {
        self.triple_pages.get(triple as usize).copied().unwrap_or(0) as u64
    }

    /// Pages of a set of triples: exact for one, an upper bound for more.
    pub fn pages_of(&self, triples: &[u32]) -> u64 {
        triples.iter().map(|&t| self.pages_of_triple(t)).sum::<u64>().min(self.docs)
    }

    fn lemma_str<'a>(&self, t: &'a TripleMaps, id: u32) -> Option<&'a str> {
        self.lemma_pos.get(id as usize).filter(|p| **p != NOWHERE).map(|p| t.lemma_key(*p as usize))
    }

    fn root_str<'a>(&self, t: &'a TripleMaps, id: u32) -> Option<&'a str> {
        if id == 0 {
            return None;
        }
        self.root_pos.get(id as usize).filter(|p| **p != NOWHERE).map(|p| t.root_key(*p as usize))
    }

    /// The triples of one cleaned word.
    pub fn triples_of(t: &TripleMaps, field: SearchMode, word: &str) -> Vec<u32> {
        match field {
            SearchMode::Surface => t.triples_for_surface(word),
            SearchMode::Lemma => t.triples_for_lemma(word),
            SearchMode::Root => t.triples_for_root(word),
        }
    }

    fn check_word(&self, t: &TripleMaps, field: SearchMode, word: &str) -> WordCheck {
        let triples = Self::triples_of(t, field, word);
        let held = triples.iter().filter(|&&x| self.pages_of_triple(x) > 0).count();
        WordCheck { value: word.to_string(), pages: self.pages_of(&triples), exact: held <= 1 }
    }

    /// The most frequent values that begin with `prefix` and are not it.
    fn complete(&self, t: &TripleMaps, field: SearchMode, prefix: &str) -> Vec<Completion> {
        let mut best = Best(Vec::with_capacity(COMPLETIONS + 1));
        match field {
            SearchMode::Surface => {
                // One surface's triples stand together: sum them as they pass.
                let mut current: (&str, u64) = ("", 0);
                for pos in t.surface_lower_bound(prefix)..t.surface_count() {
                    let (surface, triple) = t.surface_entry(pos);
                    if !surface.starts_with(prefix) {
                        break;
                    }
                    if surface != current.0 {
                        if current.0 != prefix {
                            best.offer(current.1, current.0);
                        }
                        current = (surface, 0);
                    }
                    current.1 += self.pages_of_triple(triple);
                }
                if current.0 != prefix {
                    best.offer(current.1, current.0);
                }
            }
            SearchMode::Lemma => {
                for spelling in lemma_spellings(prefix) {
                    self.complete_keys(t.lemma_ids(), |i| t.lemma_key(i), &self.lemma_pages, &spelling, prefix, &mut best);
                }
            }
            SearchMode::Root => self.complete_keys(t.root_ids(), |i| t.root_key(i), &self.root_pages, prefix, prefix, &mut best),
        }
        best.0.into_iter().map(|(pages, value)| Completion { value, pages: pages.min(self.docs) }).collect()
    }

    fn complete_keys<'a>(&self, ids: &[u32], key: impl Fn(usize) -> &'a str, pages: &[u32], prefix: &str, typed: &str, best: &mut Best) {
        let (mut lo, mut hi) = (0usize, ids.len());
        while lo < hi {
            let mid = (lo + hi) / 2;
            if key(mid) < prefix {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        while lo < ids.len() {
            let k = key(lo);
            if !k.starts_with(prefix) {
                break;
            }
            if k != typed {
                best.offer(pages.get(ids[lo] as usize).copied().unwrap_or(0) as u64, k);
            }
            lo += 1;
        }
    }

    /// Whether a typed value is in the corpus and on how many pages, with
    /// completions once enough letters are there.
    pub fn check(&self, t: &TripleMaps, field: SearchMode, value: &str, complete: bool) -> FormCheck {
        let start = std::time::Instant::now();
        let cleaned = clean(field, value);
        let words: Vec<WordCheck> = cleaned.iter().map(|w| self.check_word(t, field, w)).collect();
        let mut completions = Vec::new();
        if let (true, Some(last)) = (complete, cleaned.last()) {
            if last.chars().filter(|c| *c != '.').count() >= completion_min_letters(field) {
                completions = self.complete(t, field, last);
                if cleaned.len() > 1 {
                    let before = cleaned[..cleaned.len() - 1].join(" ");
                    completions.iter_mut().for_each(|c| c.value = format!("{before} {}", c.value));
                }
            }
        }
        FormCheck { cleaned: cleaned.join(" "), words, completions, elapsed_us: start.elapsed().as_micros() as u64 }
    }

    /// The other two rows for what was typed in one: the most frequent
    /// reading of each word. A row one of the words has no value for is left out.
    pub fn fill_in(&self, t: &TripleMaps, field: SearchMode, value: &str) -> FilledForm {
        let words = clean(field, value);
        if words.is_empty() {
            return FilledForm::default();
        }
        let mut surfaces: Vec<Option<String>> = Vec::new();
        let mut lemmas: Vec<Option<String>> = Vec::new();
        let mut roots: Vec<Option<String>> = Vec::new();
        for w in &words {
            let triples = Self::triples_of(t, field, w);
            // Pages by (lemma, root): the commonest pair is the word's reading.
            let mut readings: std::collections::HashMap<(u32, u32), u64> = Default::default();
            for &x in &triples {
                let n = self.pages_of_triple(x);
                if n > 0 {
                    *readings.entry((t.lemma_of_triple(x), t.root_of_triple(x))).or_default() += n;
                }
            }
            let reading = readings.into_iter().max_by_key(|(k, n)| (*n, std::cmp::Reverse(*k))).map(|(k, _)| k);
            let lemma = reading.and_then(|(l, _)| self.lemma_str(t, l)).map(str::to_string);
            let root = reading.and_then(|(_, r)| self.root_str(t, r)).map(str::to_string);
            surfaces.push(match field {
                SearchMode::Surface => Some(w.clone()),
                // The dictionary form is the surface to start from, where texts have it.
                _ => lemma.clone().filter(|l| !t.triples_for_surface(&normalize_arabic(l)).is_empty()),
            });
            lemmas.push(if field == SearchMode::Lemma { Some(w.clone()) } else { lemma });
            roots.push(if field == SearchMode::Root { Some(w.clone()) } else { root });
        }
        let join = |v: Vec<Option<String>>| v.into_iter().collect::<Option<Vec<String>>>().map(|v| v.join(" "));
        FilledForm { surface: join(surfaces), lemma: join(lemmas), root: join(roots) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_cleaned_as_the_index_keeps_each_field() {
        assert_eq!(clean(SearchMode::Surface, " أَحْمَدُ، "), vec!["احمد"]);
        assert_eq!(clean(SearchMode::Surface, "رسول الله"), vec!["رسول", "الله"]);
        assert_eq!(clean(SearchMode::Lemma, "أَحْمَد"), vec!["أحمد"]);
        for typed in ["قول", "ق.و.ل", "ق و ل", "ق.و.ل."] {
            assert_eq!(clean(SearchMode::Root, typed), vec!["ق.و.ل"], "{typed}");
        }
        assert_eq!(clean(SearchMode::Root, "رسل اله"), vec!["ر.س.ل", "أ.ل.ه"]);
        assert!(clean(SearchMode::Root, " . ").is_empty());
        assert!(clean(SearchMode::Surface, "abc 12 ـ").is_empty());
    }

    #[test]
    fn a_lemma_prefix_is_tried_in_every_spelling_of_alif() {
        let s = lemma_spellings("احم");
        assert_eq!(s.len(), 4);
        assert!(s.contains(&"أحم".to_string()) && s.contains(&"احم".to_string()));
        // A hamza that was typed is meant.
        assert_eq!(lemma_spellings("أحم"), vec!["أحم".to_string()]);
    }

    #[test]
    fn the_ten_most_frequent_are_kept_in_order() {
        let mut b = Best(Vec::new());
        for n in [5u64, 1, 9, 0, 7, 3, 2, 8, 4, 6, 10, 11] {
            b.offer(n, &n.to_string());
        }
        let got: Vec<u64> = b.0.iter().map(|(p, _)| *p).collect();
        assert_eq!(got, vec![11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    }
}
