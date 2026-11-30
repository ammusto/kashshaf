//! The tools, and the open corpus they read. Each takes the arguments of a
//! `tools/call` and gives back text written for a model: short, with the ids
//! the next call needs.

use crate::catalog::{death, Catalog};
use anyhow::{anyhow, bail, Context, Result};
use kashshaf_engine::snippet::{char_to_token, strip_html};
use kashshaf_engine::{
    check_corpus_schema_supported, EngineConfig, ProximityQuery, Readings, SearchEngine, SearchFilters, SearchMode,
    SearchResult, SearchResults, SearchTerm, TocDb, TokenCache,
};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const DEFAULT_HITS: usize = 10;
const MAX_HITS: usize = 25;
const MAX_PAGES: usize = 5;
const MAX_BOOKS: usize = 50;
const MAX_HEADINGS: usize = 150;

pub struct Corpus {
    engine: SearchEngine,
    catalog: Catalog,
    toc: Option<TocDb>,
    version: String,
    dir: PathBuf,
}

impl Corpus {
    pub fn open(dir: &Path) -> Result<Self> {
        let db = dir.join("corpus.db");
        let index = dir.join("tantivy_index");
        if !db.exists() || !index.is_dir() {
            bail!("no corpus in {}", dir.display());
        }
        let info = check_corpus_schema_supported(&db)?;
        let mut engine = SearchEngine::open_with_corpus(&index, Some(&db), EngineConfig::default())
            .with_context(|| format!("cannot open the index in {}", index.display()))?;
        engine.set_token_cache(Arc::new(TokenCache::new(db, 1000)?));
        Ok(Self {
            engine,
            catalog: Catalog::load(&dir.join("metadata.db"))?,
            toc: TocDb::open_in(dir).ok(),
            version: info.map(|i| i.corpus_version).unwrap_or_else(|| "unknown".to_string()),
            dir: dir.to_path_buf(),
        })
    }
}

/// The tools as `tools/list` gives them.
pub fn definitions() -> Value {
    let term = json!({
        "type": "object",
        "properties": {
            "text": {"type": "string", "description": "Arabic. A word, or several words for an exact phrase. In surface mode `*` stands for any letters (كتاب*), with at least two letters beside it."},
            "mode": {"type": "string", "enum": ["surface", "lemma", "root"], "description": "surface (default): the word as written, vowel marks and hamza forms ignored. lemma: every form of a dictionary word, given unvowelled (قال finds يقول, قلت). root: every word of a root, given as its letters (قول, or ق.و.ل)."},
            "readings": {"type": "string", "enum": ["stored", "likely", "every"], "description": "lemma and root only. Some words can be read more than one way and the corpus stores one reading. stored (default): only that. likely: also words where this lemma or root is a common alternative. every: any alternative (more results, more of them wrong)."},
            "with_prefixes": {"type": "boolean", "description": "surface only: also match the word with و ف ب ل ك attached (وقال, فقال)."}
        },
        "required": ["text"]
    });
    let book_ids = json!({"type": "array", "items": {"type": "integer"}, "description": "Search only these books (ids from find_books)."});
    let paging = |what: &str| json!({"type": "integer", "minimum": 1, "maximum": MAX_HITS, "description": format!("{what} to return (default {DEFAULT_HITS}, at most {MAX_HITS}).")});
    let tool = |name: &str, title: &str, description: &str, properties: Value, required: &[&str]| {
        json!({
            "name": name,
            "title": title,
            "description": description,
            "inputSchema": {"type": "object", "properties": properties, "required": required},
            "annotations": {"readOnlyHint": true, "openWorldHint": false}
        })
    };
    json!([
        tool(
            "corpus_info",
            "About the corpus",
            "What the local Kashshaf corpus holds: its version, how many books, pages and words, and its genres. Kashshaf is a corpus of premodern Arabic texts, each word tagged with its lemma and root. Call this first if you do not know the corpus.",
            json!({}),
            &[],
        ),
        tool(
            "find_books",
            "Find books",
            "Find books by title or author, in Arabic or romanized (jahiz finds al-Jāḥiẓ), and by death year and genre. Gives each book's id, which the other tools take. Years are Hijri; a negative year is before the Hijra.",
            json!({
                "query": {"type": "string", "description": "Words of the title or the author's name; all must be found. May be empty when a year or a genre is given."},
                "died_from": {"type": "integer", "description": "Author's death year, AH, at the earliest."},
                "died_to": {"type": "integer", "description": "Author's death year, AH, at the latest."},
                "genre": {"type": "string", "description": "A genre as corpus_info lists them (fiqh, tafsīr, adab …)."},
                "limit": {"type": "integer", "minimum": 1, "maximum": MAX_BOOKS, "description": "Books to return (default 20)."},
                "offset": {"type": "integer", "minimum": 0}
            }),
            &[],
        ),
        tool(
            "search",
            "Search the texts",
            "Find the pages that have every term of `terms` and, if `any_of` is given, at least one of those. Results come in order of the authors' death years, earliest first, each with a snippet (matches in **bold**), a citation, and the ids read_page takes. A count marked `at least` stopped at the engine's cap.",
            json!({
                "terms": {"type": "array", "items": term.clone(), "description": "All of these must be on the page."},
                "any_of": {"type": "array", "items": term.clone(), "description": "At least one of these must be on the page."},
                "book_ids": book_ids.clone(),
                "limit": paging("Pages"),
                "offset": {"type": "integer", "minimum": 0, "description": "Skip this many results, to page through."}
            }),
            &[],
        ),
        tool(
            "search_near",
            "Search for terms near each other",
            "Find two or three terms within a number of words of each other, on one page or across a page break. Use it for a name with a verb, two concepts discussed together, or a phrase with words that vary between its parts.",
            json!({
                "terms": {"type": "array", "items": term.clone(), "minItems": 2, "maxItems": 3, "description": "Two or three terms, in a chain: the first near the second, the second near the third."},
                "distance": {"type": "integer", "minimum": 1, "maximum": 100, "description": "How many words apart at most (default 5). Applies to each link of the chain."},
                "ordered": {"type": "boolean", "description": "The terms must come in the order given."},
                "also_on_page": {"type": "array", "items": term, "maxItems": 2, "description": "Up to two terms that must also be somewhere on the page."},
                "book_ids": book_ids,
                "limit": paging("Pages"),
                "offset": {"type": "integer", "minimum": 0}
            }),
            &["terms"],
        ),
        tool(
            "read_page",
            "Read a page",
            "The full text of a page, and of the pages after it if asked, with the ids of the pages before and after. Take book_id, part_index and page_id from a search result or from book_contents.",
            json!({
                "book_id": {"type": "integer"},
                "part_index": {"type": "integer", "minimum": 0, "description": "The part (volume) as the corpus numbers it, from 0 (default 0)."},
                "page_id": {"type": "integer", "description": "The page as the corpus numbers it within the part. Not the printed page number."},
                "pages": {"type": "integer", "minimum": 1, "maximum": MAX_PAGES, "description": format!("How many pages to read from there, in reading order (default 1, at most {MAX_PAGES}).")}
            }),
            &["book_id", "page_id"],
        ),
        tool(
            "book_contents",
            "A book and its table of contents",
            "A book's details (author, death year, edition, size, whether its page numbers are a printed edition's) and its headings, each with the page it starts on. Gives the top headings, or those under one heading.",
            json!({
                "book_id": {"type": "integer"},
                "under": {"type": "integer", "description": "A heading's id: list the headings beneath it."}
            }),
            &["book_id"],
        ),
    ])
}

/// Run a tool. `Err` is a message for the model: a bad argument, or a search the engine refuses.
pub fn call(corpus: &Corpus, name: &str, args: &Value) -> Result<String> {
    match name {
        "corpus_info" => corpus_info(corpus),
        "find_books" => find_books(corpus, args),
        "search" => search(corpus, args),
        "search_near" => search_near(corpus, args),
        "read_page" => read_page(corpus, args),
        "book_contents" => book_contents(corpus, args),
        other => bail!("there is no tool named {other}"),
    }
}

fn int(args: &Value, key: &str) -> Result<Option<i64>> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v
            .as_i64()
            .or_else(|| v.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64))
            .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
            .map(Some)
            .ok_or_else(|| anyhow!("`{key}` must be a whole number")),
    }
}

fn count(args: &Value, key: &str, default: usize, most: usize) -> Result<usize> {
    Ok(int(args, key)?.map(|n| n.clamp(1, most as i64) as usize).unwrap_or(default))
}

fn offset(args: &Value) -> Result<usize> {
    Ok(int(args, "offset")?.map(|n| n.max(0) as usize).unwrap_or(0))
}

fn term(v: &Value) -> Result<SearchTerm> {
    // A bare string is a surface term.
    if let Some(text) = v.as_str() {
        return term(&json!({"text": text}));
    }
    let text = v.get("text").or_else(|| v.get("query")).and_then(|t| t.as_str()).map(str::trim).unwrap_or("");
    if text.is_empty() {
        bail!("a term needs `text`");
    }
    let mode = match v.get("mode").and_then(|m| m.as_str()).unwrap_or("surface") {
        "surface" => SearchMode::Surface,
        "lemma" => SearchMode::Lemma,
        "root" => SearchMode::Root,
        other => bail!("`mode` is surface, lemma or root, not {other}"),
    };
    let readings = match v.get("readings").and_then(|m| m.as_str()).unwrap_or("stored") {
        "stored" => Readings::Stored,
        "likely" => Readings::Likely,
        "every" => Readings::Every,
        other => bail!("`readings` is stored, likely or every, not {other}"),
    };
    let clitics = mode == SearchMode::Surface && v.get("with_prefixes").and_then(|c| c.as_bool()).unwrap_or(false);
    Ok(SearchTerm { query: text.to_string(), mode, clitics, readings })
}

fn terms(args: &Value, key: &str) -> Result<Vec<SearchTerm>> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items.iter().map(term).collect(),
        Some(one) => Ok(vec![term(one)?]),
    }
}

fn filters(corpus: &Corpus, args: &Value) -> Result<SearchFilters> {
    let Some(ids) = args.get("book_ids").and_then(|v| v.as_array()) else {
        return Ok(SearchFilters::default());
    };
    let ids: Vec<u64> = ids.iter().filter_map(|v| v.as_u64()).collect();
    if let Some(missing) = ids.iter().find(|id| corpus.catalog.book(**id).is_none()) {
        bail!("there is no book {missing} in the corpus; find_books gives the ids");
    }
    Ok(SearchFilters { book_ids: (!ids.is_empty()).then_some(ids) })
}

fn describe(t: &SearchTerm) -> String {
    let mode = match t.mode {
        SearchMode::Surface => "",
        SearchMode::Lemma => " (lemma)",
        SearchMode::Root => " (root)",
    };
    let more = match t.readings {
        Readings::Stored => "",
        Readings::Likely => ", likely readings",
        Readings::Every => ", every reading",
    };
    format!("{}{}{}", t.query, mode, if t.mode == SearchMode::Surface { "" } else { more })
}

/// The snippet with its matched words in bold.
fn marked(row: &SearchResult) -> String {
    let start = row.snippet_start_token.unwrap_or(0);
    let hits: HashSet<u32> = row.matched_token_indices.iter().filter_map(|i| i.checked_sub(start)).collect();
    let chars: Vec<char> = row.body.chars().collect();
    let map = char_to_token(&row.body);
    let mut out = String::with_capacity(row.body.len() + hits.len() * 4);
    let mut open = false;
    for (i, c) in chars.iter().enumerate() {
        let hit = map.get(i).copied().flatten().is_some_and(|t| hits.contains(&t));
        if hit != open {
            out.push_str("**");
            open = hit;
        }
        out.push(if *c == '\n' { ' ' } else { *c });
    }
    if open {
        out.push_str("**");
    }
    // Words of one phrase are marked as one: `**رب العالمين**`.
    out.split_whitespace().collect::<Vec<_>>().join(" ").replace("** **", " ")
}

fn place(part_label: &str, page_number: &str) -> String {
    match (part_label.trim(), page_number.trim()) {
        ("", "") => "page not numbered".to_string(),
        ("", page) => format!("p. {page}"),
        (part, "") => format!("vol. {part}"),
        (part, page) => format!("vol. {part}, p. {page}"),
    }
}

fn hits(corpus: &Corpus, what: &str, results: &SearchResults, from: usize) -> String {
    let more = results.was_capped == Some(true);
    if results.results.is_empty() {
        return if results.total_hits == 0 {
            format!("No page has {what}.")
        } else {
            format!("{what}: {} pages, and none from result {} on.", results.total_hits, from + 1)
        };
    }
    let mut out = format!(
        "{what}: {}{} page{}. Results {}–{}, earliest author first.\n",
        if more { "at least " } else { "" },
        results.total_hits,
        if results.total_hits == 1 { "" } else { "s" },
        from + 1,
        from + results.results.len()
    );
    for (n, row) in results.results.iter().enumerate() {
        let book = corpus.catalog.book(row.id);
        out.push_str(&format!("\n{}. {}\n", from + n + 1, book.map(|b| corpus.catalog.headline(b)).unwrap_or_else(|| format!("book {}", row.id))));
        out.push_str(&format!("   {} · book_id={} part_index={} page_id={}", place(&row.part_label, &row.page_number), row.id, row.part_index, row.page_id));
        if book.is_some_and(|b| !b.paginated) {
            out.push_str(" · page numbers are not a printed edition's");
        }
        if row.crosses_page {
            out.push_str(" · the match runs across a page break");
        }
        out.push('\n');
        if let Some(c) = book.and_then(|b| corpus.catalog.cite(b, &row.part_label, &row.page_number)) {
            out.push_str(&format!("   cite: {c}\n"));
        }
        out.push_str(&format!("   {}\n", marked(row)));
    }
    let shown = from + results.results.len();
    if shown < results.total_hits || more {
        out.push_str(&format!("\nMore: the same call with offset={shown}."));
    }
    out
}

/// A walk that had not finished answers with what it had: wait for it and ask again.
fn settled(corpus: &Corpus, run: impl Fn() -> Result<SearchResults>) -> Result<SearchResults> {
    let first = run()?;
    if first.complete == Some(false) {
        corpus.engine.wait_walks();
        return run();
    }
    Ok(first)
}

fn corpus_info(corpus: &Corpus) -> Result<String> {
    let c = &corpus.catalog;
    let pages: i64 = c.books.iter().map(|b| b.page_count).sum();
    let years: Vec<i64> = c.books.iter().filter_map(|b| b.death_ah).collect();
    let mut out = format!(
        "Kashshaf corpus {}: {} books by {} authors, {} pages, read from {}.\n",
        corpus.version,
        c.books.len(),
        c.books.iter().flat_map(|b| b.authors.iter()).collect::<HashSet<_>>().len(),
        pages,
        corpus.dir.display()
    );
    if let (Some(first), Some(last)) = (years.iter().min(), years.iter().max()) {
        out.push_str(&format!(
            "Authors' death years run from {} to {}. Years are Hijri (AH); BH is before the Hijra.\n",
            death(Some(*first), false).unwrap_or_default().trim_start_matches("d. "),
            death(Some(*last), false).unwrap_or_default().trim_start_matches("d. ")
        ));
    }
    out.push_str("Every word is tagged with a lemma and a root, so a search can be by the written word (surface), by dictionary word (lemma), or by root.\n");
    out.push_str(&format!("{} books have a table of contents.\n", if corpus.toc.is_some() { "Most" } else { "No" }));
    out.push_str("\nGenres (books):\n");
    for (genre, n) in c.genres() {
        out.push_str(&format!("  {genre} ({n})\n"));
    }
    Ok(out)
}

fn find_books(corpus: &Corpus, args: &Value) -> Result<String> {
    let query = args.get("query").and_then(|q| q.as_str()).unwrap_or("").trim();
    let (from, to) = (int(args, "died_from")?, int(args, "died_to")?);
    let genre = args.get("genre").and_then(|g| g.as_str()).map(str::trim).filter(|g| !g.is_empty());
    if query.is_empty() && from.is_none() && to.is_none() && genre.is_none() {
        bail!("give `query`, a death year, or a genre");
    }
    let limit = count(args, "limit", 20, MAX_BOOKS)?;
    let skip = offset(args)?;
    let found = corpus.catalog.find(query, from, to, genre);
    if found.is_empty() {
        return Ok("No book matches. Try fewer words, another spelling, or the author's name alone.".to_string());
    }
    let mut out = format!("{} book{}", found.len(), if found.len() == 1 { "" } else { "s" });
    let shown: Vec<_> = found.iter().skip(skip).take(limit).collect();
    if shown.len() < found.len() {
        out.push_str(&format!(", {}–{} shown", skip + 1, skip + shown.len()));
    }
    out.push_str(", earliest author first.\n");
    for b in &shown {
        out.push_str(&format!("\nbook_id={}  {}\n", b.id, corpus.catalog.headline(b)));
        let latin: Vec<&str> = b.authors.iter().filter_map(|&a| corpus.catalog.authors[a].latin.as_deref()).collect();
        let mut line: Vec<String> = Vec::new();
        if let Some(t) = &b.title_latin {
            line.push(if latin.is_empty() { t.clone() } else { format!("{}, {t}", latin.join(" and ")) });
        }
        if let Some(g) = &b.genre {
            line.push(g.clone());
        }
        line.push(format!("{} pages", b.page_count));
        if b.parts > 1 {
            line.push(format!("{} parts", b.parts));
        }
        out.push_str(&format!("   {}\n", line.join(" · ")));
    }
    if skip + shown.len() < found.len() {
        out.push_str(&format!("\nMore: the same call with offset={}.", skip + shown.len()));
    }
    Ok(out)
}

fn search(corpus: &Corpus, args: &Value) -> Result<String> {
    let mut all = terms(args, "terms")?;
    // One term may be given flat: {"text": …, "mode": …}.
    if all.is_empty() && args.get("text").or_else(|| args.get("query")).is_some() {
        all.push(term(args)?);
    }
    let any = terms(args, "any_of")?;
    if all.is_empty() && any.is_empty() {
        bail!("give `terms` (all must be on the page) or `any_of`");
    }
    let limit = count(args, "limit", DEFAULT_HITS, MAX_HITS)?;
    let skip = offset(args)?;
    let filters = filters(corpus, args)?;
    let results = settled(corpus, || corpus.engine.combined_search(&all, &any, &filters, limit, skip))?;
    let mut what: Vec<String> = all.iter().map(describe).collect();
    if !any.is_empty() {
        what.push(format!("one of [{}]", any.iter().map(describe).collect::<Vec<_>>().join(", ")));
    }
    Ok(hits(corpus, &what.join(" + "), &results, skip))
}

fn search_near(corpus: &Corpus, args: &Value) -> Result<String> {
    let chain = terms(args, "terms")?;
    if !(2..=3).contains(&chain.len()) {
        bail!("`terms` takes two or three terms, not {}", chain.len());
    }
    let distance = int(args, "distance")?.unwrap_or(5).clamp(1, 100) as usize;
    let query = ProximityQuery {
        distances: vec![distance; chain.len() - 1],
        terms: chain,
        ordered: args.get("ordered").and_then(|o| o.as_bool()).unwrap_or(false),
        and_terms: terms(args, "also_on_page")?,
    };
    let limit = count(args, "limit", DEFAULT_HITS, MAX_HITS)?;
    let skip = offset(args)?;
    let filters = filters(corpus, args)?;
    let results = settled(corpus, || corpus.engine.proximity_chain_search(&query, &filters, limit, skip))?;
    let mut what = format!(
        "{} within {distance} word{}{}",
        query.terms.iter().map(describe).collect::<Vec<_>>().join(" … "),
        if distance == 1 { "" } else { "s" },
        if query.ordered { ", in that order" } else { "" }
    );
    if !query.and_terms.is_empty() {
        what.push_str(&format!(", with {} on the page", query.and_terms.iter().map(describe).collect::<Vec<_>>().join(" and ")));
    }
    Ok(hits(corpus, &what, &results, skip))
}

fn the_book(corpus: &Corpus, args: &Value) -> Result<u64> {
    let id = int(args, "book_id")?.ok_or_else(|| anyhow!("`book_id` is needed"))?;
    if id < 0 || corpus.catalog.book(id as u64).is_none() {
        bail!("there is no book {id} in the corpus; find_books gives the ids");
    }
    Ok(id as u64)
}

fn read_page(corpus: &Corpus, args: &Value) -> Result<String> {
    let id = the_book(corpus, args)?;
    let book = corpus.catalog.book(id).expect("checked");
    let part = int(args, "part_index")?.unwrap_or(0).max(0) as u64;
    let page = int(args, "page_id")?.ok_or_else(|| anyhow!("`page_id` is needed"))?.max(0) as u64;
    let many = count(args, "pages", 1, MAX_PAGES)?;
    let spine = corpus.engine.book_pages(id)?;
    let Some(at) = spine.iter().position(|p| p.part_index == part && p.page_id == page) else {
        let first = spine.first().map(|p| format!(" It begins at part_index={} page_id={}.", p.part_index, p.page_id)).unwrap_or_default();
        bail!("book {id} has no page part_index={part} page_id={page}: these are the corpus's ids, not printed page numbers.{first}");
    };
    let mut out = format!("{}\n", corpus.catalog.headline(book));
    if !book.paginated {
        out.push_str("The page numbers of this book are not those of a printed edition.\n");
    }
    let last = (at + many).min(spine.len());
    for entry in &spine[at..last] {
        let row = corpus
            .engine
            .get_page(id, entry.part_index, entry.page_id)?
            .ok_or_else(|| anyhow!("the page part_index={} page_id={} is not in the index", entry.part_index, entry.page_id))?;
        out.push_str(&format!("\n— {} · part_index={} page_id={}", place(&entry.part_label, &entry.page_number), entry.part_index, entry.page_id));
        if let Some(c) = corpus.catalog.cite(book, &entry.part_label, &entry.page_number) {
            out.push_str(&format!(" · cite: {c}"));
        }
        out.push_str(&format!(" —\n{}\n", strip_html(&row.body).trim()));
    }
    let at_id = |i: usize| format!("part_index={} page_id={}", spine[i].part_index, spine[i].page_id);
    out.push_str(&format!(
        "\nBefore: {}. After: {}. The book has {} pages.",
        if at > 0 { at_id(at - 1) } else { "none, this is the first page".to_string() },
        if last < spine.len() { at_id(last) } else { "none, this is the last page".to_string() },
        spine.len()
    ));
    Ok(out)
}

fn book_contents(corpus: &Corpus, args: &Value) -> Result<String> {
    let id = the_book(corpus, args)?;
    let book = corpus.catalog.book(id).expect("checked");
    let c = &corpus.catalog;
    let mut out = format!("book_id={id}  {}\n", c.headline(book));
    for &a in &book.authors {
        let who = &c.authors[a];
        let names: Vec<&str> = [who.name_full.as_deref(), who.latin_full.as_deref().or(who.latin.as_deref())].into_iter().flatten().collect();
        if !names.is_empty() {
            out.push_str(&format!("Author: {}\n", names.join(" · ")));
        }
    }
    if !book.original_authors.is_empty() {
        let names: Vec<&str> = book.original_authors.iter().map(|&a| c.authors[a].name.as_str()).collect();
        out.push_str(&format!("Built on a work by: {}\n", names.join("، ")));
    }
    if let Some(t) = &book.title_latin {
        out.push_str(&format!("Title: {t}\n"));
    }
    let edition: Vec<String> = book.edition.iter().map(|(k, v)| format!("{k}: {v}")).collect();
    if !edition.is_empty() {
        out.push_str(&format!("Edition: {}\n", edition.join("; ")));
    }
    out.push_str(&format!(
        "{}{} pages in {} part{}. {}\n",
        book.genre.as_deref().map(|g| format!("Genre: {g}. ")).unwrap_or_default(),
        book.page_count,
        book.parts.max(1),
        if book.parts > 1 { "s" } else { "" },
        if book.paginated { "Page numbers follow the printed edition." } else { "Page numbers are not those of a printed edition." }
    ));

    let rows = match &corpus.toc {
        Some(toc) => toc.rows(id)?,
        None => Vec::new(),
    };
    if rows.is_empty() {
        let first = corpus.engine.book_pages(id)?.first().map(|p| format!(" It begins at part_index={} page_id={}.", p.part_index, p.page_id)).unwrap_or_default();
        out.push_str(&format!("\nThis book has no table of contents in the corpus.{first}"));
        return Ok(out);
    }
    let under = int(args, "under")?.unwrap_or(0);
    if under != 0 && !rows.iter().any(|r| r.id == under) {
        bail!("book {id} has no heading {under}");
    }
    let children = |parent: i64| rows.iter().filter(|r| r.parent == parent).count();
    let listed: Vec<_> = rows.iter().filter(|r| r.parent == under).collect();
    match rows.iter().find(|r| r.id == under) {
        Some(parent) => out.push_str(&format!("\nUnder «{}»: {} headings.\n", parent.title.trim(), listed.len())),
        None => out.push_str(&format!("\n{} headings in all, {} at the top:\n", rows.len(), listed.len())),
    }
    for r in listed.iter().take(MAX_HEADINGS) {
        let inside = children(r.id);
        out.push_str(&format!(
            "  {} · p. {} · part_index={} page_id={}{}\n",
            r.title.trim(),
            if r.page_number.trim().is_empty() { "—" } else { r.page_number.trim() },
            r.part_index,
            r.page_id,
            if inside > 0 { format!(" · {inside} beneath: under={}", r.id) } else { String::new() }
        ));
    }
    if listed.len() > MAX_HEADINGS {
        out.push_str(&format!("  … and {} more.\n", listed.len() - MAX_HEADINGS));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_term_is_read_with_its_defaults_and_refuses_what_it_does_not_know() {
        let t = term(&json!({"text": " قال ", "mode": "lemma", "readings": "likely", "with_prefixes": true})).unwrap();
        assert_eq!((t.query.as_str(), t.mode, t.readings, t.clitics), ("قال", SearchMode::Lemma, Readings::Likely, false));
        let plain = term(&json!("الله")).unwrap();
        assert_eq!((plain.mode, plain.readings, plain.clitics), (SearchMode::Surface, Readings::Stored, false));
        assert!(term(&json!({"text": "قال", "mode": "stem"})).is_err());
        assert!(term(&json!({"text": "  "})).is_err());
    }

    #[test]
    fn a_snippet_marks_the_words_that_matched() {
        let row = |body: &str, start: u32, matched: Vec<u32>| SearchResult {
            id: 1,
            part_index: 0,
            page_id: 1,
            death_ah: None,
            part_label: String::new(),
            page_number: String::new(),
            body: body.to_string(),
            snippet_start_token: Some(start),
            score: 0.0,
            matched_token_indices: matched,
            crosses_page: false,
            secondary: None,
        };
        assert_eq!(marked(&row("قال رسول الله", 0, vec![1])), "قال **رسول** الله");
        assert_eq!(marked(&row("الحمد لله رب العالمين", 0, vec![1, 2, 3])), "الحمد **لله رب العالمين**");
        // Indices are the page's; the snippet starts ten tokens in.
        assert_eq!(marked(&row("قال رسول\nالله", 10, vec![10, 12])), "**قال** رسول **الله**");
    }

    #[test]
    fn every_tool_has_a_schema_and_is_read_only() {
        let tools = definitions();
        let tools = tools.as_array().unwrap();
        assert_eq!(tools.len(), 6);
        for t in tools {
            assert_eq!(t["inputSchema"]["type"], "object");
            assert_eq!(t["annotations"]["readOnlyHint"], true);
            assert!(t["description"].as_str().unwrap().len() > 40);
        }
    }

    /// On the pipeline's sample (`KASHSHAF_SAMPLE_DIR`): every tool answers, and a hit can be read.
    #[test]
    fn the_tools_answer_on_a_real_corpus() {
        let Some(dir) = std::env::var_os("KASHSHAF_SAMPLE_DIR") else {
            eprintln!("KASHSHAF_SAMPLE_DIR not set: skipped");
            return;
        };
        let corpus = Corpus::open(Path::new(&dir)).expect("open the sample");
        assert!(call(&corpus, "corpus_info", &json!({})).unwrap().contains("Kashshaf corpus 5."));

        let found = call(&corpus, "search", &json!({"terms": [{"text": "الله"}], "limit": 3})).unwrap();
        assert!(found.contains("**") && found.contains("book_id="), "{found}");
        let grab = |key: &str| -> u64 { found.split(&format!("{key}=")).nth(1).unwrap().split(|c: char| !c.is_ascii_digit()).next().unwrap().parse().unwrap() };
        let (book, part, page) = (grab("book_id"), grab("part_index"), grab("page_id"));

        let read = call(&corpus, "read_page", &json!({"book_id": book, "part_index": part, "page_id": page, "pages": 2})).unwrap();
        assert!(read.contains(&format!("part_index={part} page_id={page}")) && read.contains("Before:"), "{read}");
        assert!(call(&corpus, "read_page", &json!({"book_id": book, "page_id": 99_999_999})).is_err());

        let root = call(&corpus, "search", &json!({"terms": [{"text": "قول", "mode": "root"}], "limit": 1})).unwrap();
        assert!(!root.starts_with("No page"), "{root}");
        let near = call(&corpus, "search_near", &json!({"terms": ["قال", "الله"], "distance": 3, "limit": 2})).unwrap();
        assert!(near.contains("within 3 words"), "{near}");

        let contents = call(&corpus, "book_contents", &json!({"book_id": book})).unwrap();
        assert!(contents.contains(&format!("book_id={book}")), "{contents}");
        assert!(call(&corpus, "find_books", &json!({"died_to": -1})).unwrap().contains("BH"));
        assert!(call(&corpus, "find_books", &json!({})).is_err());
        assert!(call(&corpus, "search", &json!({"terms": ["الله"], "book_ids": [999_999_999]})).is_err());
    }
}
