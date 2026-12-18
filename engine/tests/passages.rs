//! Passage search against a plain reading of the sample corpus.
//!
//! Gated on `KASHSHAF_SAMPLE_DIR`. Every book is read as one text from its
//! pages' words, with no thought for pages, and every stretch that holds
//! enough terms close enough together is found by looking. The search must
//! have a place there, and every place it has must be one of them.

use kashshaf_engine::{
    EngineConfig, PageKey, PassageDistance, PassageForm, PassageHit, PassageQuery, PassageSort, PassageSpan, PassageTerm, SearchEngine, SearchFilters,
    SearchMode, TokenCache,
};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

fn open() -> Option<SearchEngine> {
    let dir = PathBuf::from(std::env::var_os("KASHSHAF_SAMPLE_DIR")?);
    let db = dir.join("corpus.db");
    let mut engine = SearchEngine::open_with_corpus(&dir.join("tantivy_index"), Some(&db), EngineConfig::default()).expect("open sample engine");
    engine.set_token_cache(Arc::new(TokenCache::new(db, 100_000).expect("token cache")));
    Some(engine)
}

fn books(engine: &SearchEngine) -> Vec<u64> {
    let conn = rusqlite::Connection::open(engine.token_cache().unwrap().db_path()).unwrap();
    let mut stmt = conn.prepare("SELECT DISTINCT book_id FROM page_tokens ORDER BY 1").unwrap();
    let ids = stmt.query_map([], |r| r.get::<_, i64>(0)).unwrap().map(|r| r.unwrap() as u64).collect();
    ids
}

/// A book's death year as the index orders by it.
fn year_key(engine: &SearchEngine, book: u64) -> u64 {
    let db = engine.token_cache().unwrap().db_path().with_file_name("metadata.db");
    let year: Option<i64> =
        rusqlite::Connection::open(db).unwrap().query_row("SELECT death_ah FROM books WHERE id = ?1", [book as i64], |r| r.get(0)).unwrap();
    year.map_or(kashshaf_engine::death::NO_DEATH, kashshaf_engine::death::death_key)
}

/// A book as one text: each word's triple, and where each page begins.
struct Text {
    words: Vec<u32>,
    pages: BTreeMap<(u64, u64), usize>,
}

fn text(engine: &SearchEngine, book: u64) -> Text {
    let t = engine.triple_maps().unwrap();
    let mut out = Text { words: Vec::new(), pages: BTreeMap::new() };
    for (part, page, ids) in engine.token_cache().unwrap().book_pages(book).unwrap() {
        out.pages.insert((part, page), out.words.len());
        out.words.extend(ids.iter().map(|d| t.triple_of_def(*d)));
    }
    out
}

fn lemma(w: &str) -> PassageForm {
    PassageForm { lemma: Some(w.into()), ..Default::default() }
}
fn term(form: PassageForm) -> PassageTerm {
    PassageTerm { forms: vec![form], required: false }
}
fn query(terms: Vec<PassageTerm>, min: usize) -> PassageQuery {
    PassageQuery { terms, min_terms: Some(min), distance: PassageDistance::Words, window: None, ordered: false, sort: PassageSort::Best, source: Vec::new() }
}

/// Every place of a search.
fn all(engine: &SearchEngine, q: &PassageQuery) -> Vec<PassageHit> {
    let first = engine.passage_search(q, &SearchFilters::default(), None, 10_000, 0).unwrap();
    assert!(!first.was_capped);
    let mut out = Vec::new();
    for row in &first.results {
        let r = engine.passage_search(q, &SearchFilters::default(), Some(row.page.id), 100_000, 0).unwrap();
        assert_eq!(r.results.len(), row.places_in_book as usize);
        // The row shown for the book is the first of its places.
        assert_eq!((r.results[0].page.page_id, r.results[0].terms_matched), (row.page.page_id, row.terms_matched));
        out.extend(r.results);
    }
    assert_eq!(out.len(), first.total_places);
    out
}

/// A hit's matched words, in words of its book, with their terms.
fn marks(hit: &PassageHit, t: &Text) -> Vec<(usize, u8)> {
    let mut v: Vec<(usize, u8)> = Vec::new();
    for f in &hit.fragments {
        let base = t.pages[&(f.part_index, f.page_id)];
        v.extend(f.words.iter().zip(&f.terms).map(|(i, k)| (base + *i as usize, *k)));
        // The text shown holds every word marked in it.
        let shown = f.start_token..f.start_token + f.text.split_whitespace().count() as u32;
        assert!(f.words.iter().all(|w| shown.contains(w)), "{f:?}");
    }
    assert!(v.windows(2).all(|w| w[0].0 < w[1].0), "in reading order, each word once");
    v
}

/// The sets of triples of each term's pattern, word by word.
type Patterns = Vec<Vec<HashSet<u32>>>;

/// `(start, length, term)` of every occurrence of a term in a text.
fn occurrences(t: &Text, patterns: &Patterns) -> Vec<(usize, usize, usize)> {
    let mut out = Vec::new();
    for at in 0..t.words.len() {
        for (k, p) in patterns.iter().enumerate() {
            if at + p.len() <= t.words.len() && p.iter().enumerate().all(|(i, s)| s.contains(&t.words[at + i])) {
                out.push((at, p.len(), k));
            }
        }
    }
    out
}

fn check(engine: &SearchEngine, q: &PassageQuery, patterns: &Patterns, ordered: bool) -> (usize, usize) {
    let window = q.window() as usize;
    let need = q.min_terms.unwrap();
    let hits = all(engine, q);
    let mut by_book: HashMap<u64, Vec<&PassageHit>> = HashMap::new();
    hits.iter().for_each(|h| by_book.entry(h.page.id).or_default().push(h));
    let mut across = 0;
    let mut expected = 0;
    for book in books(engine) {
        let t = text(engine, book);
        let found: Vec<Vec<(usize, u8)>> = by_book.get(&book).into_iter().flatten().map(|h| marks(h, &t)).collect();
        for (h, m) in by_book.get(&book).into_iter().flatten().zip(&found) {
            let (first, last) = (m[0].0, m[m.len() - 1].0);
            assert!(last - first < window, "a place wider than the window");
            let terms: HashSet<u8> = m.iter().map(|x| x.1).collect();
            assert_eq!(terms.len(), h.terms_matched as usize);
            assert!(terms.len() >= need);
            for &(w, k) in m {
                assert!(patterns[k as usize].iter().any(|s| s.contains(&t.words[w])), "a marked word is not its term's");
            }
            across += h.page.crosses_page as usize;
        }
        let spans: Vec<(usize, usize)> = found.iter().map(|m| (m[0].0, m[m.len() - 1].0 + 1)).collect();
        let occ = occurrences(&t, patterns);
        for (i, a) in occ.iter().enumerate() {
            let near: Vec<_> = occ[i..].iter().take_while(|b| b.0 + b.1 - a.0 <= window).collect();
            let enough = if ordered {
                // The longest chain of rising terms that begins here.
                let mut best = vec![0usize; near.len()];
                best[0] = 1;
                for j in 1..near.len() {
                    for i in 0..j {
                        if best[i] > 0 && near[i].2 < near[j].2 && near[i].0 + near[i].1 <= near[j].0 {
                            best[j] = best[j].max(best[i] + 1);
                        }
                    }
                }
                best.into_iter().max().unwrap() >= need
            } else {
                near.iter().map(|x| x.2).collect::<HashSet<_>>().len() >= need
            };
            if enough {
                expected += 1;
                let end = near.iter().map(|b| b.0 + b.1).max().unwrap();
                assert!(spans.iter().any(|s| s.0 < end && a.0 < s.1), "book {book}: nothing found at word {}", a.0);
            }
        }
    }
    assert!(expected > 0, "the sample has such places");
    (hits.len(), across)
}

fn sets(engine: &SearchEngine, words: &[&str]) -> Patterns {
    let t = engine.triple_maps().unwrap();
    words.iter().map(|w| w.split(' ').map(|w| t.triples_for_lemma(w).into_iter().collect()).collect()).collect()
}

#[test]
fn every_place_and_only_places_page_breaks_or_not() {
    let Some(engine) = open() else {
        eprintln!("KASHSHAF_SAMPLE_DIR not set; skipping");
        return;
    };
    let words = ["علم", "كتاب", "قال", "رسول"];
    let patterns = sets(&engine, &words);
    let mut crossed = 0;
    for (min, ordered, window) in [(4, false, None), (3, false, None), (3, true, None), (3, false, Some(12))] {
        let mut q = query(words.iter().map(|w| term(lemma(w))).collect(), min);
        (q.ordered, q.window) = (ordered, window);
        let (n, across) = check(&engine, &q, &patterns, ordered);
        eprintln!("{min} of 4, ordered {ordered}, window {window:?}: {n} places, {across} across a page break");
        crossed += across;
    }
    assert!(crossed > 0, "some places cross a page break");
}

#[test]
fn a_phrase_is_one_term_and_may_itself_cross_the_break() {
    let Some(engine) = open() else { return };
    let words = ["رسول الله", "قال", "أهل"];
    let q = query(words.iter().map(|w| term(lemma(w))).collect(), 3);
    let (n, across) = check(&engine, &q, &sets(&engine, &words), false);
    eprintln!("with a phrase: {n} places, {across} across a page break");
}

#[test]
fn distance_narrows_and_required_and_filters_hold() {
    let Some(engine) = open() else { return };
    let mut q = query(["علم", "كتاب", "أهل"].iter().map(|w| term(lemma(w))).collect(), 2);
    let mut count = |d: PassageDistance, window: u32| {
        (q.distance, q.window) = (d, Some(window));
        engine.passage_search(&q, &SearchFilters::default(), None, 1, 0).unwrap().total_books
    };
    let (s, p, g) = (count(PassageDistance::Words, 8), count(PassageDistance::Words, 50), count(PassageDistance::Page, 50));
    eprintln!("books: 8 words {s}, 50 words {p}, page {g}");
    assert!(0 < s && s < p && p <= g);

    (q.distance, q.window) = (PassageDistance::Words, None);
    q.terms[2].required = true;
    let hits = all(&engine, &q);
    assert!(!hits.is_empty());
    for h in &hits {
        assert!(h.fragments.iter().flat_map(|f| &f.terms).any(|k| *k == 2));
    }
    let one = hits[0].page.id;
    let r = engine.passage_search(&q, &SearchFilters { book_ids: Some(vec![one]) }, None, 10, 0).unwrap();
    assert_eq!((r.total_books, r.results[0].page.id), (1, one));

    q.sort = PassageSort::Earliest;
    let r = engine.passage_search(&q, &SearchFilters::default(), None, 1000, 0).unwrap();
    let years: Vec<u64> = r.results.iter().map(|h| year_key(&engine, h.page.id)).collect();
    assert!(years.first() < years.last());
    assert!(years.windows(2).all(|y| y[0] <= y[1]), "{years:?}");
}

/// The passage itself is not a result, also when it crosses a page break,
/// and what is next to it still is.
#[test]
fn the_highlighted_passage_is_left_out() {
    let Some(engine) = open() else { return };
    let mut q = query(["علم", "كتاب"].iter().map(|w| term(lemma(w))).collect(), 2);
    let hits = all(&engine, &q);
    let hit = hits.iter().find(|h| h.page.crosses_page).expect("a place across a break");
    let s = hit.page.secondary.as_ref().unwrap();
    let span = |part_index, page_id, words: &[u32]| PassageSpan { id: hit.page.id, part_index, page_id, from: words[0], to: words[words.len() - 1] + 1 };
    q.source = vec![span(hit.page.part_index, hit.page.page_id, &hit.page.matched_token_indices), span(s.part_index, s.page_id, &s.matched_token_indices)];
    let left = all(&engine, &q);
    for h in &left {
        for src in &q.source {
            let on = |part, page, words: &[u32]| (h.page.id, part, page) == (src.id, src.part_index, src.page_id) && words.iter().any(|w| (src.from..src.to).contains(w));
            assert!(!on(h.page.part_index, h.page.page_id, &h.page.matched_token_indices));
        }
    }
    assert!(left.len() < hits.len() + 2 && left.len() + 2 >= hits.len());
}

#[test]
fn the_reader_s_marks_are_the_places() {
    let Some(engine) = open() else { return };
    let q = query(["علم", "كتاب"].iter().map(|w| term(lemma(w))).collect(), 2);
    let hits = all(&engine, &q);
    let h = hits.iter().find(|h| h.page.crosses_page).unwrap();
    let none = SearchFilters::default();
    let m = engine.passage_page_matches(&q, &none, h.page.id, h.page.part_index, h.page.page_id).unwrap();
    assert!(h.page.matched_token_indices.iter().all(|i| m.indices.contains(i)));
    assert_eq!(m.indices.len(), m.terms.len());
    assert!(m.continues_next || m.continues_prev);
    let elsewhere = engine.passage_page_matches(&q, &none, 999_999_999, 0, 1).unwrap();
    assert!(elsewhere.indices.is_empty());
}

#[test]
fn a_synonym_widens_a_term_without_adding_one() {
    let Some(engine) = open() else { return };
    let mut q = query(["علم", "كتاب"].iter().map(|w| term(lemma(w))).collect(), 2);
    let before = engine.passage_search(&q, &SearchFilters::default(), None, 1, 0).unwrap();
    q.terms[0].forms.push(lemma("أهل"));
    let after = engine.passage_search(&q, &SearchFilters::default(), None, 1, 0).unwrap();
    assert!(after.total_places > before.total_places);
    assert_eq!(after.terms_total, 2);
    // An unknown word as a synonym changes nothing; as a term it makes the search empty.
    q.terms[0].forms[1] = lemma("ققققق");
    assert_eq!(engine.passage_search(&q, &SearchFilters::default(), None, 1, 0).unwrap().total_places, before.total_places);
    q.terms.push(term(lemma("ققققق")));
    q.min_terms = None;
    assert_eq!(engine.passage_search(&q, &SearchFilters::default(), None, 1, 0).unwrap().total_places, 0);
}

#[test]
fn typed_values_are_checked_and_completed() {
    let Some(engine) = open() else { return };
    let c = engine.check_form(SearchMode::Root, "علم", true).unwrap();
    assert_eq!(c.cleaned, "ع.ل.م");
    assert!(c.words[0].pages > 0);
    let c = engine.check_form(SearchMode::Lemma, "كت", true).unwrap();
    assert!(!c.completions.is_empty() && c.completions.len() <= 10);
    assert!(c.completions.windows(2).all(|w| w[0].pages >= w[1].pages));
    assert!(c.completions.iter().any(|x| x.value == "كتاب"), "{:?}", c.completions);
    // Two letters are not enough for a surface; three are.
    assert!(engine.check_form(SearchMode::Surface, "كت", true).unwrap().completions.is_empty());
    assert!(!engine.check_form(SearchMode::Surface, "كتا", true).unwrap().completions.is_empty());
    assert!(engine.check_form(SearchMode::Lemma, "احم", true).unwrap().completions.iter().any(|x| x.value == "أحمد"));
    let none = engine.check_form(SearchMode::Surface, "ققققق", true).unwrap();
    assert_eq!(none.words[0].pages, 0);
    let f = engine.fill_form(SearchMode::Surface, "كِتَاب").unwrap();
    assert_eq!((f.lemma.as_deref(), f.root.as_deref()), (Some("كتاب"), Some("ك.ت.ب")));
}

#[test]
fn page_lengths_are_the_decoded_lengths() {
    let Some(engine) = open() else { return };
    let cache = engine.token_cache().unwrap();
    let keys: Vec<PageKey> = cache.sample_keys(500).unwrap().into_iter().map(|(a, b, c)| PageKey::new(a, b, c)).collect();
    for (k, n) in keys.iter().zip(cache.page_lengths(&keys).unwrap()) {
        assert_eq!(cache.get_ids(k).unwrap().len(), n as usize);
    }
    // And the boundary index agrees, for every page with another after it.
    let b = engine.boundary_index().expect("the sample has a boundary index");
    let mut known = 0;
    for book in books(&engine) {
        let pages: Vec<PageKey> = text(&engine, book).pages.keys().map(|(part, page)| PageKey::new(book, *part, *page)).collect();
        let year = year_key(&engine, book);
        let keys: Vec<_> = pages.iter().map(|k| (year, k.id, k.part_index, k.page_id)).collect();
        let found = b.left_page_lengths(&keys).unwrap();
        for (i, (n, exact)) in found.iter().zip(cache.page_lengths(&pages).unwrap()).enumerate() {
            assert_eq!(*n, (i + 1 < pages.len()).then_some(exact), "book {book}, page {i}");
            known += n.is_some() as usize;
        }
    }
    assert!(known > 1000);
}
