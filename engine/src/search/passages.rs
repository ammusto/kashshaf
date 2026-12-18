//! Passage search: places that hold several terms close together.
//!
//! The reader marks a passage, makes terms of some of its words and asks
//! where else they occur near each other. A term is a word or a phrase in any
//! of several forms (a surface, a lemma, a root, a synonym); a place matches
//! when it has at least `min_terms` of the terms, and every required one,
//! within a number of words or on one page.
//!
//! The index holds one document a page, in reading order, so two pages that
//! follow each other in a book are two documents that follow each other. The
//! search reads a run of such documents as one text, which is how a place
//! that crosses a page break is found like any other, whatever its length:
//! the boundary index, with twenty words either side of a break, would be too
//! short for a passage.
//!
//!  1. Every page gets a bit for each slot (a word of a term, in all its
//!     forms) it holds, from the postings of the slot's triples.
//!  2. A page that, with the pages a window from it can reach, holds enough
//!     terms is a candidate with them: the next page as a rule, and more
//!     where pages are short (one in seven has no more than fifty words).
//!     Positions are read for the candidates only.
//!  3. Within each run of candidates the best windows are taken, the most
//!     terms first, none overlapping another.
//!
//! Positions restart on every page, so a window across a break needs the
//! length of the page before it. The index keeps lengths rounded down; they
//! serve to rule windows out, and the exact length (the boundary index has
//! it, or else the corpus database) is read for the pages where one is left.

use super::{segment_columns, SearchEngine, SearchFilters, SearchMode, SearchResult, SecondarySpan, SegmentColumns};
use crate::lexicon::{clean, FilledForm, FormCheck, Lexicon};
use crate::snippet::{char_to_token, strip_html, SNIPPET_MAX_FROM_START, SNIPPET_TOKENS};
use crate::tokens::PageKey;
use crate::triples::triple_term;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;
use tantivy::fieldnorm::FieldNormReader;
use tantivy::postings::Postings;
use tantivy::schema::{IndexRecordOption, Term};
use tantivy::{DocAddress, DocId, DocSet, Searcher, TantivyDocument, TERMINATED};

pub const MIN_TERMS: usize = 2;
pub const MAX_TERMS: usize = 12;
/// The word and its two synonyms.
pub const MAX_FORMS: usize = 3;
pub const MAX_PHRASE_WORDS: usize = 10;
/// Distinct slots of a query: one bit each in a page's mask.
const MAX_SLOTS: usize = 64;
/// The distance when a query names none: this many words, or twice the
/// highlighted passage if that is more. And the most a window may be.
pub const PASSAGE_WORDS: u32 = 50;
pub const PASSAGE_WORDS_MAX: u32 = 400;
/// Candidate stretches looked into. Past it the ones with the most terms are kept.
const MAX_STRETCHES: usize = 60_000;
/// Threads a search reads its candidates with, and the fewest runs worth one.
const THREADS: usize = 4;
const RUNS_A_THREAD: usize = 2_000;
pub(super) const OUTCOMES_KEPT: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PassageDistance {
    /// All the matched words within `window` words.
    #[default]
    Words,
    /// Anywhere on one page, or within `window` words across a page break.
    Page,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PassageSort {
    /// Most terms first, rarer terms before commoner ones.
    #[default]
    Best,
    /// The order of the authors' death years.
    Earliest,
}

/// One way a term may be written: the rows that are ticked, joined with OR.
/// A row of several words is a phrase.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageForm {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lemma: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageTerm {
    /// The word or phrase, then its synonyms. Any one of them is the term.
    pub forms: Vec<PassageForm>,
    #[serde(default)]
    pub required: bool,
}

/// Words `[from, to)` of one page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageSpan {
    pub id: u64,
    pub part_index: u64,
    pub page_id: u64,
    pub from: u32,
    pub to: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageQuery {
    pub terms: Vec<PassageTerm>,
    /// How many of the terms a place needs; all of them when absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_terms: Option<usize>,
    #[serde(default)]
    pub distance: PassageDistance,
    /// How many words a place may stretch over.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window: Option<u32>,
    /// The terms must follow each other in the order they are given.
    #[serde(default)]
    pub ordered: bool,
    #[serde(default)]
    pub sort: PassageSort,
    /// The highlighted passage, page by page: its words answer to nothing.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub source: Vec<PassageSpan>,
}

impl PassageQuery {
    /// How many words a place may stretch over in this query.
    pub fn window(&self) -> u32 {
        if let Some(n) = self.window {
            return n.clamp(1, PASSAGE_WORDS_MAX);
        }
        let words: u32 = self.source.iter().map(|s| s.to.saturating_sub(s.from)).sum();
        words.saturating_mul(2).clamp(PASSAGE_WORDS, PASSAGE_WORDS_MAX)
    }

    pub fn validate(&self) -> Result<()> {
        if !(MIN_TERMS..=MAX_TERMS).contains(&self.terms.len()) {
            bail!("a passage search takes {MIN_TERMS} to {MAX_TERMS} terms, not {}", self.terms.len());
        }
        for (i, t) in self.terms.iter().enumerate() {
            if t.forms.len() > MAX_FORMS {
                bail!("term {} has more than two synonyms", i + 1);
            }
        }
        if let Some(n) = self.min_terms {
            if n == 0 || n > self.terms.len() {
                bail!("at least {n} of {} terms is not possible", self.terms.len());
            }
        }
        Ok(())
    }
}

/// A piece of a hit's text, cut around its matched words, with the words.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageFragment {
    /// The page the text is on: not always the row's, for a place across a break.
    pub part_index: u64,
    pub page_id: u64,
    /// The word of its page the text begins at.
    pub start_token: u32,
    pub text: String,
    /// The matched words in it, as words of its page.
    pub words: Vec<u32>,
    /// Which term (from 0) each of them answers to.
    pub terms: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PassageHit {
    /// The page with the most of the matched words, without its body;
    /// `matched_token_indices` are the ones on it, and `secondary` the
    /// next fullest page's, for a place across a break.
    #[serde(flatten)]
    pub page: SearchResult,
    pub terms_matched: u32,
    /// Places in this book, this one included.
    pub places_in_book: u32,
    /// In reading order; between them they hold every matched word.
    pub fragments: Vec<PassageFragment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PassageResults {
    pub results: Vec<PassageHit>,
    /// Rows there are to page through: books, or the places of one book.
    pub total_rows: usize,
    pub total_places: usize,
    pub total_books: usize,
    pub terms_total: usize,
    /// Words a place may stretch over.
    pub window: u32,
    /// More places match than were looked into.
    pub was_capped: bool,
    pub elapsed_ms: u64,
}

/// A page's matched words for a passage search.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct PassagePageMatches {
    pub indices: Vec<u32>,
    /// The term (from 0) each of them answers to.
    pub terms: Vec<u8>,
    pub continues_prev: bool,
    pub continues_next: bool,
}

/// A word that answers to a term.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Mark {
    doc: DocId,
    pos: u32,
    term: u8,
}

#[derive(Debug, Clone)]
struct Place {
    book: u64,
    count: u32,
    /// The summed rarity of the terms it has.
    weight: f32,
    /// Words from the first matched to the last.
    span: u32,
    marks: Vec<Mark>,
}

impl Place {
    fn doc(&self) -> DocId {
        self.marks[0].doc
    }

    /// Best first.
    fn rank(&self, other: &Self) -> Ordering {
        other
            .count
            .cmp(&self.count)
            .then_with(|| other.weight.partial_cmp(&self.weight).unwrap_or(Ordering::Equal))
            .then_with(|| self.span.cmp(&other.span))
            .then_with(|| self.marks[0].cmp(&other.marks[0]))
    }
}

/// A finished search: every place, best first within its book, and the books in order.
pub struct Outcome {
    places: Vec<Place>,
    /// Each book's places, as indices into `places`.
    books: Vec<Vec<u32>>,
    /// Each book's place in `books`.
    book_at: HashMap<u64, usize>,
    capped: bool,
}

// ----------------------------------------------------------------- the query

/// One way to match a term: its slots in order, one word each.
type Pattern = Vec<usize>;

struct Compiled {
    /// The triples of each slot.
    slots: Vec<Vec<u32>>,
    terms: Vec<Vec<Pattern>>,
    required: Vec<bool>,
    weights: Vec<f32>,
    min_terms: usize,
    /// A pattern has more than one word.
    phrases: bool,
}

impl Compiled {
    /// Each pattern's slots as bits, term by term.
    fn masks(&self) -> Vec<Vec<u64>> {
        self.terms.iter().map(|ps| ps.iter().map(|p| p.iter().fold(0, |m, s| m | 1 << s)).collect()).collect()
    }

    /// The most terms pages with these slots can have, or `None` when that is not enough.
    fn possible(&self, mask: u64, patterns: &[Vec<u64>]) -> Option<u32> {
        let mut n = 0;
        for (k, masks) in patterns.iter().enumerate() {
            if masks.iter().any(|m| mask & m == *m) {
                n += 1;
            } else if self.required[k] {
                return None;
            }
        }
        (n as usize >= self.min_terms).then_some(n)
    }
}

// --------------------------------------------------------- a run of the text

/// A term found in a run: its first word, in words from the run's start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Item {
    start: u32,
    len: u32,
    term: u8,
    /// The page of the run it starts on.
    page: u32,
}

impl Item {
    fn end(&self) -> u32 {
        self.start + self.len
    }

    fn apart(&self, other: &Self) -> bool {
        self.end() <= other.start || other.end() <= self.start
    }
}

/// How far apart the words of a window may be.
#[derive(Clone, Copy)]
struct Reach {
    window: u32,
    whole_page: bool,
}

impl Reach {
    /// Whether `b` may be in a window that begins with `a`, whose page ends at `page_end`.
    fn holds(&self, a: &Item, b: &Item, page_end: u32) -> bool {
        if self.whole_page && b.end() <= page_end {
            return true;
        }
        b.end() - a.start <= self.window
    }
}

/// A window of a run: the items that stand for the terms it has.
#[derive(Debug, Clone)]
struct Window {
    count: u32,
    weight: f32,
    start: u32,
    end: u32,
    chosen: Vec<Item>,
}

/// The largest set of items with no word in common and one a term, required
/// terms before others. Terms are few and their items in a window fewer; in a
/// window so full that this would run long, the best found by then is taken.
fn disjoint(items: &[Item], c: &Compiled) -> Vec<Item> {
    struct Walk<'a> {
        order: &'a [usize],
        by_term: &'a [Vec<Item>],
        best: Vec<Item>,
        steps: u32,
    }
    fn go(w: &mut Walk, at: usize, chosen: &mut Vec<Item>) {
        if chosen.len() > w.best.len() {
            w.best = chosen.clone();
        }
        w.steps += 1;
        if at == w.order.len() || w.steps > 2_000 || chosen.len() + w.order.len() - at <= w.best.len() {
            return;
        }
        let by_term = w.by_term;
        for item in &by_term[w.order[at]] {
            if chosen.iter().all(|x| x.apart(item)) {
                chosen.push(*item);
                go(w, at + 1, chosen);
                chosen.pop();
                if w.best.len() == w.order.len() {
                    return;
                }
            }
        }
        go(w, at + 1, chosen);
    }
    let mut by_term: Vec<Vec<Item>> = vec![Vec::new(); c.terms.len()];
    for i in items {
        by_term[i.term as usize].push(*i);
    }
    let mut order: Vec<usize> = (0..by_term.len()).filter(|k| !by_term[*k].is_empty()).collect();
    order.sort_by_key(|&k| (!c.required[k], by_term[k].len()));
    let mut w = Walk { order: &order, by_term: &by_term, best: Vec::new(), steps: 0 };
    go(&mut w, 0, &mut Vec::new());
    w.best
}

/// The longest chain of items beginning with the first, terms rising and no
/// word shared; required terms count before others.
fn chain(items: &[Item], c: &Compiled) -> Vec<Item> {
    type Value = (u32, u32, f32);
    let value = |i: &Item| -> Value { (c.required[i.term as usize] as u32, 1, c.weights[i.term as usize]) };
    let more = |a: Value, b: Value| a.partial_cmp(&b) == Some(Ordering::Greater);
    let mut best: Vec<Option<(Value, usize)>> = vec![None; items.len()];
    best[0] = Some((value(&items[0]), 0));
    let mut top = 0;
    for j in 1..items.len() {
        for i in 0..j {
            let Some((v, _)) = best[i] else { continue };
            if items[i].term < items[j].term && items[i].end() <= items[j].start {
                let own = value(&items[j]);
                let sum = (v.0 + own.0, v.1 + own.1, v.2 + own.2);
                if best[j].map_or(true, |(have, _)| more(sum, have)) {
                    best[j] = Some((sum, i));
                }
            }
        }
        if let (Some((a, _)), Some((b, _))) = (best[j], best[top]) {
            if more(a, b) {
                top = j;
            }
        }
    }
    let mut out = vec![items[top]];
    let mut at = top;
    while at != 0 {
        at = best[at].unwrap().1;
        out.push(items[at]);
    }
    out.reverse();
    out
}

/// The best windows of a run, none overlapping another.
fn windows(items: &[Item], c: &Compiled, ordered: bool, reach: &Reach, page_ends: &[u32]) -> Vec<Window> {
    let required = c.required.iter().enumerate().fold(0u32, |m, (k, r)| m | (*r as u32) << k);
    let mut found: Vec<Window> = Vec::new();
    for (i, first) in items.iter().enumerate() {
        // The window that begins here: the first item of each term in it.
        let mut have = 0u32;
        let mut firsts: Vec<Item> = Vec::new();
        let mut shared = false;
        let page_end = page_ends[first.page as usize];
        let mut furthest = 0;
        let mut j = i;
        while j < items.len() && reach.holds(first, &items[j], page_end) {
            let item = items[j];
            if have & 1 << item.term == 0 {
                have |= 1 << item.term;
                firsts.push(item);
            }
            shared |= item.start < furthest;
            furthest = furthest.max(item.end());
            j += 1;
        }
        if (have.count_ones() as usize) < c.min_terms || have & required != required {
            continue;
        }
        let chosen = if ordered {
            chain(&items[i..j], c)
        } else if shared {
            // A word answers to one term: choose which.
            disjoint(&items[i..j], c)
        } else {
            firsts
        };
        let terms = chosen.iter().fold(0u32, |m, x| m | 1 << x.term);
        if chosen.len() < c.min_terms || terms & required != required {
            continue;
        }
        found.push(Window {
            count: chosen.len() as u32,
            weight: chosen.iter().map(|x| c.weights[x.term as usize]).sum(),
            start: chosen.iter().map(|x| x.start).min().unwrap(),
            end: chosen.iter().map(|x| x.end()).max().unwrap(),
            chosen,
        });
    }
    found.sort_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| b.weight.partial_cmp(&a.weight).unwrap_or(Ordering::Equal))
            .then_with(|| (a.end - a.start).cmp(&(b.end - b.start)))
            .then_with(|| a.start.cmp(&b.start))
    });
    // Best first, each taken only where no better one is.
    let mut taken: std::collections::BTreeMap<u32, u32> = Default::default();
    found.retain(|w| {
        let free = taken.range(..w.end).next_back().map_or(true, |(_, &end)| end <= w.start);
        if free {
            taken.insert(w.start, w.end);
        }
        free
    });
    found
}

/// Words `[from, to)` of a page's text, and the word it begins at.
fn cut(body: &str, from: u32, to: u32) -> Option<(u32, String)> {
    let plain = strip_html(body);
    let map = char_to_token(&plain);
    let inside = |t: &Option<u32>| t.map_or(false, |t| t >= from && t < to);
    let a = map.iter().position(inside)?;
    let b = map.iter().rposition(inside)?;
    Some((map[a].unwrap(), plain.chars().skip(a).take(b + 1 - a).map(|c| if c == '\n' { ' ' } else { c }).collect()))
}

/// Words of context either side of a matched word in a fragment.
const CONTEXT: u32 = 2;
/// A place this short is shown whole.
const WHOLE: u32 = 30;

/// The ranges of words to show for matched words, sorted. A short place that
/// is all on one page (`alone`) gets the text after it too, to the length of
/// any other search's snippet.
fn fragment_ranges(words: &[u32], alone: bool) -> Vec<(u32, u32)> {
    let (Some(&first), Some(&last)) = (words.first(), words.last()) else { return Vec::new() };
    if last - first < WHOLE {
        let before = if alone { SNIPPET_MAX_FROM_START as u32 } else { CONTEXT };
        let from = first.saturating_sub(before);
        let to = last + 1 + CONTEXT;
        return vec![(from, if alone { to.max(from + SNIPPET_TOKENS as u32) } else { to })];
    }
    let mut out: Vec<(u32, u32)> = Vec::new();
    for &w in words {
        let (from, to) = (w.saturating_sub(CONTEXT), w + 1 + CONTEXT);
        match out.last_mut() {
            Some(prev) if from <= prev.1 + 1 => prev.1 = to,
            _ => out.push((from, to)),
        }
    }
    out
}

/// Pages `first..first + pages` of one book, all candidates, with their slots' positions.
struct Run {
    book: u64,
    first: DocId,
    pages: u32,
    /// `(page of the run, position, slot)`, sorted.
    events: Vec<(u32, u32, u8)>,
}

/// What is known of a page's length: at least `words`, at most `most`.
#[derive(Clone, Copy)]
struct Length {
    words: u32,
    most: u32,
    exact: bool,
}

/// A run's items, and where its pages end.
struct Laid {
    items: Vec<Item>,
    lengths: Vec<Length>,
    /// The end of each page, in words of the run.
    ends: Vec<u32>,
}

impl Laid {
    fn base(&self, page: u32) -> u32 {
        if page == 0 {
            0
        } else {
            self.ends[page as usize - 1]
        }
    }

    fn page_of(&self, word: u32) -> u32 {
        self.ends.partition_point(|e| *e <= word) as u32
    }
}

/// Lay a run out as one text, with the lengths known so far.
fn lay_out(run: &Run, c: &Compiled, norms: &FieldNormReader, known: &HashMap<DocId, u32>) -> Laid {
    let lengths = (0..run.pages)
        .map(|p| {
            let doc = run.first + p;
            match known.get(&doc) {
                Some(&n) => Length { words: n, most: n, exact: true },
                None => {
                    // Lengths are kept in classes; a class begins at its length.
                    let id = norms.fieldnorm_id(doc);
                    let words = FieldNormReader::id_to_fieldnorm(id);
                    let most = if id == u8::MAX { u32::MAX } else { FieldNormReader::id_to_fieldnorm(id + 1) - 1 };
                    Length { words, most, exact: words == most }
                }
            }
        })
        .collect();
    lay_out_with(run, c, lengths)
}

fn lay_out_with(run: &Run, c: &Compiled, mut lengths: Vec<Length>) -> Laid {
    for &(page, pos, _) in &run.events {
        let l = &mut lengths[page as usize];
        l.words = l.words.max(pos + 1);
    }
    let mut ends: Vec<u32> = Vec::with_capacity(lengths.len());
    let mut at = 0u32;
    for l in &lengths {
        at += l.words;
        ends.push(at);
    }
    let mut laid = Laid { items: Vec::with_capacity(run.events.len()), lengths, ends };
    if !c.phrases {
        let mut terms_of: Vec<Vec<u8>> = vec![Vec::new(); c.slots.len()];
        for (k, patterns) in c.terms.iter().enumerate() {
            patterns.iter().for_each(|p| terms_of[p[0]].push(k as u8));
        }
        for &(page, pos, slot) in &run.events {
            let start = laid.base(page) + pos;
            laid.items.extend(terms_of[slot as usize].iter().map(|&term| Item { start, len: 1, term, page }));
        }
    } else {
        let has = |page: u32, pos: u32, slot: usize| run.events.binary_search(&(page, pos, slot as u8)).is_ok();
        for &(page, pos, slot) in &run.events {
            let start = laid.base(page) + pos;
            for (k, patterns) in c.terms.iter().enumerate() {
                for pattern in patterns.iter().filter(|p| p[0] == slot as usize) {
                    let n = pattern.len() as u32;
                    // How many of its words are on this page in a row.
                    let here = (0..n).take_while(|&w| has(page, pos + w, pattern[w as usize])).count() as u32;
                    if here < n {
                        // The rest at the top of the next page, if this one can end there.
                        if page + 1 >= run.pages || !(here..n).all(|w| has(page + 1, w - here, pattern[w as usize])) {
                            continue;
                        }
                        let l = laid.lengths[page as usize];
                        let end = pos + here;
                        let ends_there = if l.exact { end == l.words } else { end >= l.words && end <= l.most };
                        if !ends_there {
                            continue;
                        }
                    }
                    laid.items.push(Item { start, len: n, term: k as u8, page });
                }
            }
        }
    }
    laid.items.sort_unstable();
    laid.items.dedup();
    laid
}

// -------------------------------------------------------------- the engine

impl SearchEngine {
    /// Word forms with their page counts, read on first use.
    pub fn lexicon(&self) -> Result<Arc<Lexicon>> {
        if let Some(l) = self.lexicon.get() {
            return Ok(l.clone());
        }
        let (Some(t), Some(tokens)) = (&self.triples, self.fields.tokens) else {
            bail!("this corpus's index has no word forms to check");
        };
        let start = Instant::now();
        let read = Arc::new(Lexicon::read(&self.reader.searcher(), tokens, t)?);
        eprintln!("[lexicon] page counts read in {} ms", start.elapsed().as_millis());
        Ok(self.lexicon.get_or_init(|| read).clone())
    }

    /// Whether a typed value is in the corpus, on how many pages, and what it may be the start of.
    pub fn check_form(&self, field: SearchMode, value: &str, complete: bool) -> Result<FormCheck> {
        Ok(self.lexicon()?.check(self.triples(), field, value, complete))
    }

    /// The other rows of what was typed in one.
    pub fn fill_form(&self, field: SearchMode, value: &str) -> Result<FilledForm> {
        Ok(self.lexicon()?.fill_in(self.triples(), field, value))
    }

    fn compile(&self, q: &PassageQuery) -> Result<Compiled> {
        q.validate()?;
        let lexicon = self.lexicon()?;
        let t = self.triples();
        let mut slots: Vec<Vec<u32>> = Vec::new();
        let mut terms = Vec::new();
        let mut weights = Vec::new();
        for (k, term) in q.terms.iter().enumerate() {
            let mut patterns: Vec<Pattern> = Vec::new();
            let mut typed = false;
            let mut pages = 0u64;
            for form in &term.forms {
                let rows: Vec<(SearchMode, Vec<String>)> =
                    [(SearchMode::Surface, &form.surface), (SearchMode::Lemma, &form.lemma), (SearchMode::Root, &form.root)]
                        .into_iter()
                        .filter_map(|(f, v)| v.as_ref().map(|v| (f, clean(f, v))))
                        .filter(|(_, words)| !words.is_empty())
                        .collect();
                let Some(n) = rows.first().map(|(_, w)| w.len()) else { continue };
                typed = true;
                if rows.iter().any(|(_, w)| w.len() > MAX_PHRASE_WORDS) {
                    bail!("a phrase takes at most {MAX_PHRASE_WORDS} words");
                }
                // Rows of as many words are read word by word: each word may
                // match by any ticked row. Otherwise each row is a phrase of its own.
                let groups: Vec<&[(SearchMode, Vec<String>)]> =
                    if rows.iter().all(|(_, w)| w.len() == n) { vec![&rows[..]] } else { rows.chunks(1).collect() };
                for rows in groups {
                    let mut pattern: Pattern = Vec::new();
                    let mut rarest = u64::MAX;
                    for word in 0..rows[0].1.len() {
                        let mut set: Vec<u32> = rows.iter().flat_map(|(f, w)| Lexicon::triples_of(t, *f, &w[word])).collect();
                        set.sort_unstable();
                        set.dedup();
                        rarest = rarest.min(lexicon.pages_of(&set));
                        pattern.push(slots.iter().position(|s| *s == set).unwrap_or_else(|| {
                            slots.push(set);
                            slots.len() - 1
                        }));
                    }
                    // A word the corpus does not have makes the pattern impossible.
                    if rarest > 0 && !patterns.contains(&pattern) {
                        pages += rarest;
                        patterns.push(pattern);
                    }
                }
            }
            if !typed {
                bail!("term {} is empty", k + 1);
            }
            let docs = lexicon.docs().max(1) as f32;
            weights.push((docs / (pages.max(1) as f32)).max(1.0).ln() + 0.01);
            terms.push(patterns);
        }
        if slots.len() > MAX_SLOTS {
            bail!("the terms have more than {MAX_SLOTS} different words between them");
        }
        Ok(Compiled {
            slots,
            phrases: terms.iter().flatten().any(|p: &Pattern| p.len() > 1),
            required: q.terms.iter().map(|t| t.required).collect(),
            min_terms: q.min_terms.unwrap_or(q.terms.len()),
            terms,
            weights,
        })
    }

    /// Candidate pages in order: those that with the pages a window from
    /// them can reach can make up enough terms, and those pages.
    fn passage_candidates(&self, searcher: &Searcher, c: &Compiled, filters: &SearchFilters, cols: &SegmentColumns, norms: &FieldNormReader, window: u32) -> Result<(Vec<DocId>, bool)> {
        let lexicon = self.lexicon()?;
        let seg = searcher.segment_reader(0);
        let tokens = self.fields.tokens.context("compound index")?;
        let inverted = seg.inverted_index(tokens)?;
        let max_doc = seg.max_doc() as usize;
        let mut mask = vec![0u64; max_doc];
        let mut buffer = [0 as DocId; tantivy::COLLECT_BLOCK_BUFFER_LEN];
        for (s, set) in c.slots.iter().enumerate() {
            let bit = 1u64 << s;
            for &triple in set {
                if lexicon.pages_of_triple(triple) == 0 {
                    continue;
                }
                let term = Term::from_field_text(tokens, &triple_term(triple));
                let Some(mut p) = inverted.read_postings(&term, IndexRecordOption::Basic)? else { continue };
                loop {
                    let n = p.fill_buffer(&mut buffer);
                    buffer[..n].iter().for_each(|&d| mask[d as usize] |= bit);
                    if n < buffer.len() {
                        break;
                    }
                }
            }
        }
        // Any place has one of the rarest M - N + 1 terms, and the rarest
        // required one: only pages with those are looked at.
        let patterns = c.masks();
        let mut by_rarity: Vec<usize> = (0..c.terms.len()).collect();
        by_rarity.sort_by(|&a, &b| c.weights[b].partial_cmp(&c.weights[a]).unwrap_or(Ordering::Equal));
        let drivers: Vec<usize> = match by_rarity.iter().find(|k| c.required[**k]) {
            Some(&k) => vec![k],
            None => by_rarity[..c.terms.len() - c.min_terms + 1].to_vec(),
        };
        let driver: u64 = drivers.iter().flat_map(|&k| &patterns[k]).fold(0, |m, p| m | p);
        let books: Option<HashSet<u64>> = filters.book_ids.as_ref().filter(|b| !b.is_empty()).map(|b| b.iter().copied().collect());
        let book = |d: usize| SegmentColumns::get(&cols.text, d as DocId, 0);
        // A window from the last word of a page reaches a later page when the
        // pages between leave it a word: their lengths, rounded down.
        let between = |d: usize| norms.fieldnorm(d as DocId);
        // Stretches: the most terms, the first page and the last.
        let mut stretches: Vec<(u32, DocId, DocId)> = Vec::new();
        let look = |d: usize, stretches: &mut Vec<(u32, DocId, DocId)>| {
            let mut all = mask[d];
            let (mut last, mut d2, mut words) = (d, d + 1, 2u32);
            while words <= window && d2 < max_doc {
                if mask[d2] != 0 {
                    all |= mask[d2];
                    last = d2;
                }
                words += between(d2);
                d2 += 1;
            }
            if c.possible(all, &patterns).is_none() {
                return;
            }
            let of = book(d);
            if books.as_ref().map_or(false, |b| !b.contains(&of)) {
                return;
            }
            // The pages after a book's last are another's.
            while last > d && (mask[last] == 0 || book(last) != of) {
                last -= 1;
            }
            let all = mask[d..=last].iter().fold(0, |m, x| m | x);
            if let Some(n) = c.possible(all, &patterns) {
                stretches.push((n, d as DocId, last as DocId));
            }
        };
        // Every page a window with a driver's word on page `d` can begin on.
        let mut next = 0usize;
        for d in (0..max_doc).filter(|&d| mask[d] & driver != 0) {
            let (mut first, mut words) = (d, 2u32);
            while first > next && words <= window {
                first -= 1;
                words += between(first);
            }
            for x in first.max(next)..=d {
                if mask[x] != 0 {
                    look(x, &mut stretches);
                }
            }
            next = d + 1;
        }
        let capped = stretches.len() > MAX_STRETCHES;
        if capped {
            stretches.sort_unstable_by_key(|&(n, d, _)| (std::cmp::Reverse(n), d));
            stretches.truncate(MAX_STRETCHES);
        }
        let mut docs: Vec<DocId> = stretches.iter().flat_map(|&(_, d, last)| d..=last).collect();
        docs.sort_unstable();
        docs.dedup();
        Ok((docs, capped))
    }

    /// The candidates as runs of consecutive pages of one book, with every
    /// slot's positions on them, the highlighted passage's own words left out.
    fn passage_runs(&self, searcher: &Searcher, c: &Compiled, docs: &[DocId], skip: &HashMap<DocId, (u32, u32)>, cols: &SegmentColumns) -> Result<Vec<Run>> {
        let lexicon = self.lexicon()?;
        let tokens = self.fields.tokens.context("compound index")?;
        let inverted = searcher.segment_reader(0).inverted_index(tokens)?;
        // Packed so that sorting is sorting numbers: candidate, position, slot.
        let mut events: Vec<u64> = Vec::new();
        let mut buffer: Vec<u32> = Vec::new();
        for (s, set) in c.slots.iter().enumerate() {
            for &triple in set {
                if lexicon.pages_of_triple(triple) == 0 {
                    continue;
                }
                let term = Term::from_field_text(tokens, &triple_term(triple));
                let Some(mut p) = inverted.read_postings(&term, IndexRecordOption::WithFreqsAndPositions)? else { continue };
                let mut at = 0usize;
                let mut d = p.doc();
                while d != TERMINATED {
                    at += docs[at..].partition_point(|&x| x < d);
                    let Some(&want) = docs.get(at) else { break };
                    if want != d {
                        d = p.seek(want);
                        continue;
                    }
                    p.positions(&mut buffer);
                    let hide = skip.get(&d);
                    for &pos in &buffer {
                        if hide.map_or(true, |&(a, b)| pos < a || pos >= b) {
                            events.push((at as u64) << 32 | (pos as u64) << 6 | s as u64);
                        }
                    }
                    d = p.advance();
                }
            }
        }
        events.sort_unstable();
        let mut runs: Vec<Run> = Vec::new();
        let mut before = 0usize;
        for e in events {
            let (at, pos, slot) = ((e >> 32) as usize, (e as u32) >> 6, (e & 63) as u8);
            let doc = docs[at];
            // The run goes on while every page from its last to this one is a candidate of the same book.
            let goes_on = runs.last().map_or(false, |r| {
                let last = r.first + r.pages - 1;
                doc == last || ((doc - last) as usize == at - before && SegmentColumns::get(&cols.text, doc, 0) == r.book)
            });
            before = at;
            if !goes_on {
                runs.push(Run { book: SegmentColumns::get(&cols.text, doc, 0), first: doc, pages: 1, events: Vec::new() });
            }
            let run = runs.last_mut().unwrap();
            run.pages = doc - run.first + 1;
            run.events.push((doc - run.first, pos, slot));
        }
        Ok(runs)
    }

    fn passage_outcome(&self, q: &PassageQuery, filters: &SearchFilters) -> Result<Arc<Outcome>> {
        let key = format!("{}|{}", serde_json::to_string(q)?, serde_json::to_string(filters)?);
        if let Some(o) = self.passages.lock().unwrap_or_else(|p| p.into_inner()).get(&key) {
            return Ok(o.clone());
        }
        let outcome = Arc::new(self.find_passages(q, filters)?);
        self.passages.lock().unwrap_or_else(|p| p.into_inner()).put(key, outcome.clone());
        Ok(outcome)
    }

    fn find_passages(&self, q: &PassageQuery, filters: &SearchFilters) -> Result<Outcome> {
        let cache = match (&self.cache, self.reading_order && self.triples.is_some()) {
            (Some(cache), true) => cache,
            _ => bail!("this corpus's index does not support searching for variants"),
        };
        let c = self.compile(q)?;
        // Too few of the terms are in the corpus at all.
        let able = c.terms.iter().filter(|p| !p.is_empty()).count();
        if able < c.min_terms || c.terms.iter().zip(&c.required).any(|(p, r)| *r && p.is_empty()) {
            return Ok(Outcome { places: Vec::new(), books: Vec::new(), book_at: HashMap::new(), capped: false });
        }
        let debug = std::env::var_os("KASHSHAF_PASSAGE_DEBUG").is_some();
        let mut stage = Instant::now();
        let mut note = |what: &str, n: usize| {
            if debug {
                eprintln!("[passages] {what}: {n} in {:.1} ms", stage.elapsed().as_secs_f64() * 1000.0);
            }
            stage = Instant::now();
        };
        let searcher = self.reader.searcher();
        let cols = segment_columns(&searcher, 0);
        let norms = searcher.segment_reader(0).get_fieldnorms_reader(self.fields.tokens.context("compound index")?)?;
        let window = q.window();
        let (docs, capped) = self.passage_candidates(&searcher, &c, filters, &cols, &norms, window)?;
        note("candidate pages", docs.len());
        let mut skip: HashMap<DocId, (u32, u32)> = HashMap::new();
        for s in &q.source {
            if let Some(a) = self.find_page(&searcher, s.id, s.part_index, s.page_id)? {
                skip.insert(a.doc_id, (s.from, s.to));
            }
        }
        let runs = self.passage_runs(&searcher, &c, &docs, &skip, &cols)?;
        note("runs", runs.len());

        // First with the index's rounded lengths, which can only bring words
        // closer; where a window crosses a break, again with the exact ones.
        let mut lengths: HashMap<DocId, u32> = HashMap::new();
        let mut found: Vec<Vec<Window>> = runs.iter().map(|_| Vec::new()).collect();
        let mut pending: Vec<usize> = (0..runs.len()).collect();
        let reach = Reach { window, whole_page: q.distance == PassageDistance::Page };
        while !pending.is_empty() {
            let mut want: BTreeSet<DocId> = BTreeSet::new();
            let mut again: Vec<usize> = Vec::new();
            // A run's windows, or the pages whose lengths it has to know first.
            let read = |i: usize| -> std::result::Result<Vec<Window>, Vec<DocId>> {
                let run = &runs[i];
                let laid = lay_out(run, &c, &norms, &lengths);
                let w = windows(&laid.items, &c, q.ordered, &reach, &laid.ends);
                let guessed = w.iter().any(|x| (laid.page_of(x.start)..laid.page_of(x.end - 1)).any(|p| !laid.lengths[p as usize].exact));
                if !guessed {
                    return Ok(w);
                }
                // All of the run's: another break may come into reach.
                Err((0..run.pages - 1).filter(|p| !laid.lengths[*p as usize].exact).map(|p| run.first + p).collect())
            };
            let share = pending.len().div_ceil(THREADS).max(RUNS_A_THREAD);
            let results: Vec<_> = std::thread::scope(|s| {
                let read = &read;
                let threads: Vec<_> =
                    pending.chunks(share).map(|part| s.spawn(move || part.iter().map(|&i| (i, read(i))).collect::<Vec<_>>())).collect();
                threads.into_iter().flat_map(|t| t.join().expect("reading a run")).collect()
            });
            for (i, result) in results {
                match result {
                    Ok(w) => found[i] = w,
                    Err(pages) => {
                        want.extend(pages);
                        again.push(i);
                    }
                }
            }
            let want: Vec<DocId> = want.into_iter().collect();
            // The boundary index has them in a column; without it, the corpus database.
            let mut known: Vec<Option<u32>> = match &self.boundary {
                Some(b) => b.left_page_lengths(&want.iter().map(|d| cols.order_key(*d)).collect::<Vec<_>>())?,
                None => vec![None; want.len()],
            };
            let missing: Vec<usize> = (0..want.len()).filter(|i| known[*i].is_none()).collect();
            let keys: Vec<PageKey> = missing.iter().map(|i| cols.page_key(want[*i])).collect();
            for (i, n) in missing.into_iter().zip(cache.page_lengths(&keys)?) {
                known[i] = Some(n);
            }
            lengths.extend(want.iter().copied().zip(known.into_iter().flatten()));
            pending = again;
        }
        note("windows; exact lengths read", lengths.len());

        let mut places: Vec<Place> = Vec::new();
        for (run, w) in runs.iter().zip(found) {
            if w.is_empty() {
                continue;
            }
            let laid = lay_out(run, &c, &norms, &lengths);
            for x in w {
                let mut marks: Vec<Mark> = Vec::new();
                let mut add = |item: &Item| {
                    marks.extend((item.start..item.end()).map(|word| {
                        let p = laid.page_of(word);
                        Mark { doc: run.first + p, pos: word - laid.base(p), term: item.term }
                    }));
                };
                x.chosen.iter().for_each(&mut add);
                if !q.ordered {
                    // A term that occurs again inside the place is marked again.
                    let terms = x.chosen.iter().fold(0u32, |m, i| m | 1 << i.term);
                    let from = laid.items.partition_point(|i| i.start < x.start);
                    laid.items[from..]
                        .iter()
                        .take_while(|i| i.start < x.end)
                        .filter(|i| i.end() <= x.end && terms & 1 << i.term != 0 && x.chosen.iter().all(|o| o.apart(i)))
                        .for_each(&mut add);
                }
                marks.sort_unstable();
                marks.dedup_by_key(|m| (m.doc, m.pos));
                places.push(Place { book: run.book, count: x.count, weight: x.weight, span: x.end - x.start, marks });
            }
        }
        note("places", places.len());

        places.sort_by(|a, b| a.rank(b));
        let mut books: Vec<Vec<u32>> = Vec::new();
        let mut at: HashMap<u64, usize> = HashMap::new();
        for (i, p) in places.iter().enumerate() {
            let b = *at.entry(p.book).or_insert_with(|| {
                books.push(Vec::new());
                books.len() - 1
            });
            books[b].push(i as u32);
        }
        if q.sort == PassageSort::Earliest {
            books.sort_by_key(|b| places[b[0] as usize].doc());
        }
        let book_at = books.iter().enumerate().map(|(i, b)| (places[b[0] as usize].book, i)).collect();
        Ok(Outcome { places, books, book_at, capped })
    }

    /// Passages that hold the terms: one row a book, its best place, with how
    /// many it has; or, given `book`, a row for each of that book's places.
    pub fn passage_search(&self, q: &PassageQuery, filters: &SearchFilters, book: Option<u64>, limit: usize, offset: usize) -> Result<PassageResults> {
        let start = Instant::now();
        let o = self.passage_outcome(q, filters)?;
        let of_book = |id: u64| o.book_at.get(&id).map(|b| &o.books[*b][..]).unwrap_or(&[]);
        let rows: Vec<u32> = match book {
            Some(id) => of_book(id).to_vec(),
            None => o.books.iter().map(|b| b[0]).collect(),
        };
        let searcher = self.reader.searcher();
        let results = rows
            .iter()
            .skip(offset)
            .take(limit)
            .map(|&i| {
                let place = &o.places[i as usize];
                self.passage_hit(&searcher, place, of_book(place.book).len() as u32)
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(PassageResults {
            results,
            total_rows: rows.len(),
            total_places: o.places.len(),
            total_books: o.books.len(),
            terms_total: q.terms.len(),
            window: q.window(),
            was_capped: o.capped,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }

    fn passage_hit(&self, searcher: &Searcher, p: &Place, places_in_book: u32) -> Result<PassageHit> {
        // The pages it is on; the one with more of its words is the row's.
        let mut pages: Vec<(DocId, Vec<u32>, Vec<u8>)> = Vec::new();
        for m in &p.marks {
            if pages.last().map_or(true, |(d, _, _)| *d != m.doc) {
                pages.push((m.doc, Vec::new(), Vec::new()));
            }
            let last = pages.last_mut().unwrap();
            last.1.push(m.pos);
            last.2.push(m.term);
        }
        let fullest = |skip: Option<usize>| (0..pages.len()).filter(|i| Some(*i) != skip).max_by_key(|&i| (pages[i].1.len(), std::cmp::Reverse(i)));
        let most = fullest(None).ok_or_else(|| anyhow!("a place without a page"))?;
        let second = fullest(Some(most));
        let mut fragments = Vec::new();
        let mut row: Option<SearchResult> = None;
        let mut secondary: Option<SecondarySpan> = None;
        for (i, (doc, words, terms)) in pages.iter().enumerate() {
            let stored: TantivyDocument = searcher.doc(DocAddress::new(0, *doc))?;
            let mut page = self.extract_result(&stored, p.weight, words.clone());
            let body = std::mem::take(&mut page.body);
            for (from, to) in fragment_ranges(words, pages.len() == 1) {
                let Some((start_token, text)) = cut(&body, from, to) else { continue };
                let within = || words.iter().zip(terms).filter(|(w, _)| (from..to).contains(*w));
                fragments.push(PassageFragment {
                    part_index: page.part_index,
                    page_id: page.page_id,
                    start_token,
                    text,
                    words: within().map(|(w, _)| *w).collect(),
                    terms: within().map(|(_, t)| *t).collect(),
                });
            }
            if i == most {
                row = Some(page);
            } else if Some(i) == second {
                secondary = Some(SecondarySpan {
                    part_index: page.part_index,
                    page_id: page.page_id,
                    part_label: page.part_label,
                    page_number: page.page_number,
                    matched_token_indices: page.matched_token_indices,
                });
            }
        }
        let mut page = row.ok_or_else(|| anyhow!("a place without a page"))?;
        page.crosses_page = secondary.is_some();
        page.secondary = secondary;
        Ok(PassageHit { page, terms_matched: p.count, places_in_book, fragments })
    }

    /// The matched words of every place on a page, for the reader.
    pub fn passage_page_matches(&self, q: &PassageQuery, filters: &SearchFilters, id: u64, part_index: u64, page_id: u64) -> Result<PassagePageMatches> {
        let o = self.passage_outcome(q, filters)?;
        let mut out = PassagePageMatches::default();
        let Some(&b) = o.book_at.get(&id) else { return Ok(out) };
        let Some(doc) = self.find_page(&self.reader.searcher(), id, part_index, page_id)?.map(|a| a.doc_id) else { return Ok(out) };
        let mut marks: Vec<(u32, u8)> = Vec::new();
        for &i in &o.books[b] {
            let place = &o.places[i as usize].marks;
            if !place.iter().any(|m| m.doc == doc) {
                continue;
            }
            marks.extend(place.iter().filter(|m| m.doc == doc).map(|m| (m.pos, m.term)));
            out.continues_prev |= place[0].doc < doc;
            out.continues_next |= place[place.len() - 1].doc > doc;
        }
        marks.sort_unstable();
        (out.indices, out.terms) = marks.into_iter().unzip();
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn compiled(n: usize, min: usize, required: &[usize]) -> Compiled {
        Compiled {
            slots: vec![vec![1]; n],
            terms: (0..n).map(|k| vec![vec![k]]).collect(),
            required: (0..n).map(|k| required.contains(&k)).collect(),
            weights: (0..n).map(|k| 1.0 + k as f32).collect(),
            min_terms: min,
            phrases: false,
        }
    }

    /// Single words `(where, term)` on one page.
    fn items(at: &[(u32, u8)]) -> Vec<Item> {
        let mut v: Vec<Item> = at.iter().map(|&(start, term)| Item { start, len: 1, term, page: 0 }).collect();
        v.sort_unstable();
        v
    }

    fn near(window: u32) -> Reach {
        Reach { window, whole_page: false }
    }

    fn got(w: &[Window]) -> Vec<(u32, u32, u32)> {
        w.iter().map(|w| (w.count, w.start, w.end)).collect()
    }

    #[test]
    fn windows_need_enough_terms_within_reach_and_do_not_overlap() {
        let c = compiled(3, 2, &[]);
        // All three at 10-14; two of them at 100-101; two too far apart.
        let i = items(&[(10, 0), (12, 1), (14, 2), (100, 0), (101, 1), (300, 0), (340, 2)]);
        assert_eq!(got(&windows(&i, &c, false, &near(20), &[1000])), vec![(3, 10, 15), (2, 100, 102)]);
    }

    #[test]
    fn a_window_is_the_tightest_one_with_its_terms() {
        let c = compiled(2, 2, &[]);
        let i = items(&[(10, 0), (18, 0), (20, 1), (29, 1)]);
        assert_eq!(got(&windows(&i, &c, false, &near(20), &[1000])), vec![(2, 18, 21)]);
    }

    #[test]
    fn a_required_term_must_be_there() {
        let c = compiled(3, 2, &[2]);
        let i = items(&[(10, 0), (11, 1), (50, 1), (52, 2)]);
        assert_eq!(got(&windows(&i, &c, false, &near(20), &[1000])), vec![(2, 50, 53)]);
    }

    #[test]
    fn in_order_counts_only_terms_that_follow_each_other() {
        let c = compiled(3, 2, &[]);
        let i = items(&[(10, 2), (11, 0), (12, 1), (40, 1), (41, 0)]);
        assert_eq!(got(&windows(&i, &c, true, &near(20), &[1000])), vec![(2, 11, 13)]);
    }

    #[test]
    fn in_order_a_required_term_is_not_given_up_for_a_rarer_one() {
        // After 0 come 2 and then 1: only one of them fits behind it, and 1 is required.
        let c = compiled(3, 2, &[1]);
        let w = windows(&items(&[(10, 0), (11, 2), (12, 1)]), &c, true, &near(20), &[1000]);
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].chosen.iter().map(|x| x.term).collect::<Vec<_>>(), vec![0, 1]);
    }

    #[test]
    fn one_word_answers_to_one_term() {
        let c = compiled(2, 2, &[]);
        // The same word is in both terms: alone it is one term, twice it is two.
        assert!(windows(&items(&[(10, 0), (10, 1)]), &c, false, &near(20), &[1000]).is_empty());
        let w = windows(&items(&[(10, 0), (10, 1), (15, 0), (15, 1)]), &c, false, &near(20), &[1000]);
        assert_eq!(got(&w), vec![(2, 10, 16)]);
    }

    #[test]
    fn same_page_reaches_the_page_s_end_and_a_passage_beyond_it() {
        let c = compiled(2, 2, &[]);
        let reach = Reach { window: 20, whole_page: true };
        assert_eq!(windows(&items(&[(0, 0), (190, 1)]), &c, false, &reach, &[200, 400]).len(), 1);
        // Over the break: within a passage, not further.
        let mut i = items(&[(195, 0)]);
        i.push(Item { start: 205, len: 1, term: 1, page: 1 });
        assert_eq!(windows(&i, &c, false, &reach, &[200, 400]).len(), 1);
        i[1].start = 230;
        assert!(windows(&i, &c, false, &reach, &[200, 400]).is_empty());
    }

    #[test]
    fn a_phrase_is_found_across_a_page_break_only_where_the_page_ends() {
        let mut c = compiled(2, 2, &[]);
        c.terms[0] = vec![vec![0, 1]];
        c.phrases = true;
        // Word 0 of the phrase ends page 0, word 1 begins page 1.
        let run = Run { book: 1, first: 5, pages: 2, events: vec![(0, 29, 0), (1, 0, 1), (1, 3, 1)] };
        let laid = |words: u32, most: u32| lay_out_with(&run, &c, vec![Length { words, most, exact: words == most }, Length { words: 40, most: 40, exact: true }]).items;
        let phrase = Item { start: 29, len: 2, term: 0, page: 0 };
        assert!(laid(30, 30).contains(&phrase));
        assert!(!laid(31, 31).iter().any(|i| i.term == 0));
        // The length is known only roughly: possible, to be checked.
        assert!(laid(28, 35).contains(&phrase));
    }

    #[test]
    fn fragments_are_whole_when_short_and_cut_when_long() {
        assert_eq!(fragment_ranges(&[10, 15, 30], true), vec![(5, 55)]);
        assert_eq!(fragment_ranges(&[10, 15, 30], false), vec![(8, 33)]);
        assert_eq!(fragment_ranges(&[1, 40, 44, 90], true), vec![(0, 4), (38, 47), (88, 93)]);
        assert_eq!(cut("قال <b>زيد</b> لعمرو\nثم خرج", 1, 4), Some((1, "زيد لعمرو ثم".to_string())));
    }

    #[test]
    fn the_window_grows_with_the_passage() {
        let mut q = PassageQuery { terms: Vec::new(), min_terms: None, distance: Default::default(), window: None, ordered: false, sort: Default::default(), source: Vec::new() };
        assert_eq!(q.window(), 50);
        q.source = vec![PassageSpan { id: 1, part_index: 0, page_id: 1, from: 10, to: 70 }];
        assert_eq!(q.window(), 120);
        q.source[0].to = 2000;
        assert_eq!(q.window(), 400);
        // Unless the query says how far.
        q.window = Some(12);
        assert_eq!(q.window(), 12);
    }
}
