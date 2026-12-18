//! Times passage searches and word checks on a whole corpus.
//!
//!   cargo run --release -p kashshaf-engine --example passage_probe -- <corpus dir> [passages]
//!
//! Passages of 40 words are drawn from texts across the corpus; terms are made of six words of
//! each, at default settings (surface or lemma) and with every root ticked.
//! `KASHSHAF_PASSAGE_DEBUG=1` prints each search's stages.

use kashshaf_engine::{
    EngineConfig, PageKey, PassageDistance, PassageForm, PassageQuery, PassageSort, PassageSpan, PassageTerm, SearchEngine, SearchFilters, SearchMode,
    Token, TokenCache,
};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

fn report(name: &str, mut ms: Vec<f64>, note: String) {
    if ms.is_empty() {
        return;
    }
    ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let at = |q: f64| ms[((ms.len() - 1) as f64 * q) as usize];
    println!("{name:34} median {:8.2} ms   95% {:8.2}   worst {:8.2}   {note}", at(0.5), at(0.95), at(1.0));
}

fn main() -> anyhow::Result<()> {
    let dir = PathBuf::from(std::env::args().nth(1).expect("a corpus directory"));
    let n: usize = std::env::args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(40);
    let db = dir.join("corpus.db");
    let mut engine = SearchEngine::open_with_corpus(&dir.join("tantivy_index"), Some(&db), EngineConfig::default())?;
    let cache = Arc::new(TokenCache::new(db, 1000)?);
    engine.set_token_cache(cache.clone());
    let t = Instant::now();
    engine.lexicon()?;
    println!("page counts read once in {} ms", t.elapsed().as_millis());

    let mut passages: Vec<(PageKey, u32, Vec<Token>)> = Vec::new();
    // Pages from all over the corpus: a step through its books.
    let conn = rusqlite::Connection::open(cache.db_path())?;
    let books: Vec<i64> = conn.prepare("SELECT DISTINCT book_id FROM page_tokens ORDER BY 1")?.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
    for id in books.iter().step_by((books.len() / (n * 2)).max(1)) {
        let key = conn.query_row(
            "SELECT part_index, page_id FROM page_tokens WHERE book_id = ?1 ORDER BY 1, 2 LIMIT 1 OFFSET (SELECT COUNT(*) / 2 FROM page_tokens WHERE book_id = ?1)",
            [id],
            |r| Ok(PageKey::new(*id as u64, r.get::<_, i64>(0)? as u64, r.get::<_, i64>(1)? as u64)),
        )?;
        let tokens = cache.get(&key)?;
        if tokens.len() > 60 && passages.len() < n {
            let from = tokens.len() / 2 - 20;
            passages.push((key, from as u32, tokens[from..from + 40].to_vec()));
        }
    }

    let pages = |w: &Token| engine.check_form(SearchMode::Lemma, &w.lemma, false).map(|c| c.words.first().map_or(0, |w| w.pages)).unwrap_or(0);
    type Pick = fn(usize, usize) -> bool;
    let picks: [(&str, Pick); 2] = [("six rarest", |i, _| i < 6), ("six commonest", |i, n| i + 6 >= n)];
    for (what, pick) in picks {
        for (setting, root, min, distance) in [
            ("all, 80 words", false, 6, PassageDistance::Words),
            ("4 of 6, 80 words", false, 4, PassageDistance::Words),
            ("4 of 6, page", false, 4, PassageDistance::Page),
            ("4 of 6, roots too", true, 4, PassageDistance::Words),
            ("2 of 6, 80 words", false, 2, PassageDistance::Words),
        ] {
            let (mut ms, mut places, mut capped) = (Vec::new(), Vec::new(), 0);
            for (key, from, words) in &passages {
                let mut w: Vec<&Token> = words.iter().collect();
                w.sort_by_key(|w| (pages(w), w.lemma.clone()));
                w.dedup_by_key(|w| w.lemma.clone());
                let total = w.len();
                let terms = w
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| pick(*i, total))
                    .map(|(_, w)| PassageTerm {
                        forms: vec![PassageForm { surface: Some(w.surface.clone()), lemma: Some(w.lemma.clone()), root: w.root.clone().filter(|_| root) }],
                        required: false,
                    })
                    .collect();
                let q = PassageQuery {
                    terms,
                    min_terms: Some(min),
                    distance,
                    window: None,
                    ordered: false,
                    sort: PassageSort::Best,
                    source: vec![PassageSpan { id: key.id, part_index: key.part_index, page_id: key.page_id, from: *from, to: from + 40 }],
                };
                let t = Instant::now();
                let r = engine.passage_search(&q, &SearchFilters::default(), None, 100, 0)?;
                ms.push(t.elapsed().as_secs_f64() * 1000.0);
                places.push(r.total_places);
                capped += r.was_capped as usize;
            }
            places.sort_unstable();
            report(&format!("{what}: {setting}"), ms, format!("places, median {}; capped {capped}", places[places.len() / 2]));
        }
    }

    for (field, name) in [(SearchMode::Surface, "surface"), (SearchMode::Lemma, "lemma"), (SearchMode::Root, "root")] {
        let (mut check, mut complete) = (Vec::new(), Vec::new());
        for (_, _, words) in &passages {
            for w in words.iter().step_by(4) {
                let value = match field {
                    SearchMode::Surface => Some(w.surface.clone()),
                    SearchMode::Lemma => Some(w.lemma.clone()),
                    SearchMode::Root => w.root.clone().map(|r| r.replace('.', "")),
                };
                let Some(value) = value else { continue };
                let t = Instant::now();
                engine.check_form(field, &value, false)?;
                check.push(t.elapsed().as_secs_f64() * 1000.0);
                let least = if field == SearchMode::Surface { 3 } else { 2 };
                let prefix: String = value.chars().take(least).collect();
                let t = Instant::now();
                engine.check_form(field, &prefix, true)?;
                complete.push(t.elapsed().as_secs_f64() * 1000.0);
            }
        }
        // The widest ranges there are.
        for p in ["وال", "الم", "بال", "ال", "مت", "است"] {
            let t = Instant::now();
            engine.check_form(field, p, true)?;
            complete.push(t.elapsed().as_secs_f64() * 1000.0);
        }
        report(&format!("check a {name}"), check, String::new());
        report(&format!("complete a {name}"), complete, String::new());
    }
    Ok(())
}
