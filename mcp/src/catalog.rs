//! The books of the local corpus and who wrote them, read once from
//! `metadata.db`: what a search hit is labelled with and what `find_books`
//! looks through.

use crate::cite::{self, At, Cite};
use anyhow::{Context, Result};
use kashshaf_engine::{metadata, normalize_arabic};
use rusqlite::Connection;
use std::collections::HashMap;
use std::path::Path;

pub struct Author {
    /// The name a list shows: the short Arabic name where the corpus has one.
    pub name: String,
    pub name_full: Option<String>,
    pub latin: Option<String>,
    pub latin_full: Option<String>,
    pub death_ah: Option<i64>,
    pub death_uncertain: bool,
}

pub struct Book {
    pub id: u64,
    pub title: String,
    /// Romanized title and the edition, from the book's `citation_json`.
    pub title_latin: Option<String>,
    pub edition: Vec<(&'static str, String)>,
    /// The whole record, for a full citation, and the source's Arabic one.
    pub cite: Option<Cite>,
    pub cite_ar: Option<Cite>,
    pub authors: Vec<usize>,
    /// Whose work this one is built on (a commentary's base text).
    pub original_authors: Vec<usize>,
    pub death_ah: Option<i64>,
    pub death_uncertain: bool,
    pub genre: Option<String>,
    pub page_count: i64,
    pub parts: i64,
    /// False: the page numbers are not those of a printed edition.
    pub paginated: bool,
    /// Everything the book can be found by, folded by [`fold`].
    search: String,
}

pub struct Catalog {
    pub books: Vec<Book>,
    pub authors: Vec<Author>,
    by_id: HashMap<u64, usize>,
}

/// A name or a query as `find_books` compares them: Arabic normalised as the
/// search index normalises it, romanized text lowered and stripped of its
/// diacritics, ʿayn and hamza, hyphens as spaces. `jahiz` finds `al-Jāḥiẓ`.
pub fn fold(text: &str) -> String {
    normalize_arabic(text)
        .chars()
        .flat_map(|c| c.to_lowercase())
        .filter_map(|c| match c {
            'ā' | 'á' | 'à' | 'â' => Some('a'),
            'ī' | 'í' | 'î' => Some('i'),
            'ū' | 'ú' | 'û' => Some('u'),
            'ē' | 'é' | 'è' => Some('e'),
            'ō' | 'ó' => Some('o'),
            'ḥ' | 'ẖ' => Some('h'),
            'ṣ' | 'š' => Some('s'),
            'ḍ' => Some('d'),
            'ṭ' => Some('t'),
            'ẓ' | 'ż' => Some('z'),
            'ġ' => Some('g'),
            'ʿ' | 'ʾ' | 'ʻ' | 'ʼ' | '\'' | '’' | '‘' | '`' => None,
            '-' | '،' | ',' | '.' | '(' | ')' => Some(' '),
            other => Some(other),
        })
        .collect()
}

/// A death year as it is written: `d. 255 AH`, `d. c. 322 BH` for an
/// estimate before the Hijra, nothing when it is not known.
pub fn death(year: Option<i64>, uncertain: bool) -> Option<String> {
    let year = year?;
    let about = if uncertain { "c. " } else { "" };
    Some(if year < 0 { format!("d. {about}{} BH", -year) } else { format!("d. {about}{year} AH") })
}

fn text(v: Option<String>) -> Option<String> {
    v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

impl Catalog {
    pub fn load(metadata_db: &Path) -> Result<Self> {
        let conn = Connection::open_with_flags(metadata_db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .with_context(|| format!("cannot open {}", metadata_db.display()))?;
        let genres: HashMap<i64, String> = conn
            .prepare("SELECT id, genre FROM genres")?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;

        // Persons where the corpus has them; else the sources' authors.
        let mut authors: Vec<Author> = Vec::new();
        let mut by_person: HashMap<i64, usize> = HashMap::new();
        let mut links: HashMap<i64, (Vec<usize>, Vec<usize>)> = HashMap::new();
        let with_persons = metadata::has_persons(&conn);
        if with_persons {
            for p in metadata::persons(&conn)? {
                let full = text(p.name_ar);
                let short = text(p.name_ar_short);
                let latin = text(p.name_lat_short);
                let name = short.clone().or_else(|| full.clone()).or_else(|| latin.clone()).unwrap_or_else(|| format!("#{}", p.id));
                by_person.insert(p.id, authors.len());
                authors.push(Author {
                    name_full: full.filter(|f| *f != name),
                    name,
                    latin,
                    latin_full: text(p.name_lat_full),
                    death_ah: p.death_ah,
                    death_uncertain: p.death_uncertain,
                });
            }
            let mut rows = metadata::book_persons(&conn)?;
            rows.sort_by_key(|l| (l.book_id, l.position));
            for l in rows {
                let Some(&at) = by_person.get(&l.person_id) else { continue };
                let of = links.entry(l.book_id).or_default();
                match l.role.as_str() {
                    "author" => of.0.push(at),
                    "original_author" => of.1.push(at),
                    _ => {}
                }
            }
        }
        let mut by_author: HashMap<i64, usize> = HashMap::new();
        if !with_persons {
            let mut stmt = conn.prepare("SELECT id, author FROM authors")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?)))?;
            for row in rows {
                let (id, name) = row?;
                by_author.insert(id, authors.len());
                authors.push(Author {
                    name: text(name).unwrap_or_else(|| format!("#{id}")),
                    name_full: None,
                    latin: None,
                    latin_full: None,
                    death_ah: None,
                    death_uncertain: false,
                });
            }
        }

        let mut books = Vec::new();
        // `citation_arabic` came with corpus 5.0.0; an older file has no such column.
        let has_arabic = conn.prepare("SELECT citation_arabic FROM books LIMIT 0").is_ok();
        let mut stmt = conn.prepare(&format!(
            "SELECT id, title, author_id, death_ah, genre_id, page_count, parts, paginated, citation_json, {}
             FROM books WHERE COALESCE(in_corpus, 1) = 1 ORDER BY id",
            if has_arabic { "citation_arabic" } else { "NULL" }
        ))?;
        let mut rows = stmt.query([])?;
        while let Some(r) = rows.next()? {
            let id: i64 = r.get(0)?;
            let title: String = r.get::<_, Option<String>>(1)?.unwrap_or_default();
            let death_ah = metadata::known_year(r.get(3)?);
            let (people, originals) = links.remove(&id).unwrap_or_default();
            let people = if with_persons {
                people
            } else {
                r.get::<_, Option<i64>>(2)?.and_then(|a| by_author.get(&a).copied()).into_iter().collect()
            };
            let cite_json = r.get::<_, Option<String>>(8)?;
            let cite_ar = Cite::parse(r.get::<_, Option<String>>(9)?.as_deref()).filter(|c| !c.title.is_empty());
            let cite: serde_json::Value = cite_json.as_deref().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(serde_json::Value::Null);
            let field = |k: &str| cite.get(k).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
            let list = |k: &str| -> Option<String> {
                let names: Vec<&str> = cite.get(k)?.as_array()?.iter().filter_map(|v| v.as_str()).collect();
                (!names.is_empty()).then(|| names.join(", "))
            };
            let mut edition = Vec::new();
            for (label, value) in [
                ("editor", list("editors")),
                ("translator", list("translators")),
                ("publisher", field("publisher")),
                ("place", field("place")),
                ("date", field("date")),
                ("edition", field("edition")),
                ("volumes", field("volumes")),
            ] {
                if let Some(v) = value {
                    edition.push((label, v));
                }
            }
            let title_latin = field("title");
            let first = people.first().map(|&a| &authors[a]);
            let mut search = vec![title.clone()];
            search.extend(title_latin.clone());
            for &a in &people {
                let who = &authors[a];
                search.push(who.name.clone());
                search.extend([who.name_full.clone(), who.latin.clone(), who.latin_full.clone()].into_iter().flatten());
            }
            books.push(Book {
                id: id as u64,
                title,
                title_latin,
                edition,
                cite: Cite::parse(cite_json.as_deref()).filter(|c| !c.title.is_empty()),
                cite_ar,
                death_uncertain: first.is_some_and(|a| a.death_uncertain && a.death_ah == death_ah),
                authors: people,
                original_authors: originals,
                death_ah,
                genre: r.get::<_, Option<i64>>(4)?.and_then(|g| genres.get(&g).cloned()),
                page_count: r.get::<_, Option<i64>>(5)?.unwrap_or(0),
                parts: r.get::<_, Option<i64>>(6)?.unwrap_or(0),
                paginated: r.get::<_, Option<i64>>(7)?.unwrap_or(1) != 0,
                search: fold(&search.join(" | ")),
            });
        }
        drop(rows);
        let by_id = books.iter().enumerate().map(|(i, b)| (b.id, i)).collect();
        Ok(Self { books, authors, by_id })
    }

    pub fn book(&self, id: u64) -> Option<&Book> {
        self.by_id.get(&id).map(|&i| &self.books[i])
    }

    /// `الهيثمي` or `أحمد، محمد` for several.
    pub fn author_line(&self, book: &Book) -> String {
        let names: Vec<&str> = book.authors.iter().map(|&a| self.authors[a].name.as_str()).collect();
        if names.is_empty() { "مجهول".to_string() } else { names.join("، ") }
    }

    /// `Title — Author (d. 807 AH)`.
    pub fn headline(&self, book: &Book) -> String {
        let mut line = format!("{} — {}", book.title, self.author_line(book));
        if let Some(d) = death(book.death_ah, book.death_uncertain) {
            line.push_str(&format!(" ({d})"));
        }
        line
    }

    /// A citation in romanized form, to the page: `al-Haythamī, Majmaʿ al-zawāʾid, 1:55`.
    pub fn cite(&self, book: &Book, part_label: &str, page_number: &str) -> Option<String> {
        let title = book.title_latin.as_deref()?;
        let who: Vec<&str> = book.authors.iter().filter_map(|&a| self.authors[a].latin.as_deref()).collect();
        let place = match (part_label.trim(), page_number.trim()) {
            (_, "") => String::new(),
            (part, page) if book.parts > 1 && !part.is_empty() => format!(", {part}:{page}"),
            (_, page) => format!(", {page}"),
        };
        Some(if who.is_empty() { format!("{title}{place}") } else { format!("{}, {title}{place}", who.join(" and ")) })
    }

    /// The record a full citation is written from: the book's own, its
    /// authors' short names from the persons table where the record has none.
    fn record(&self, book: &Book) -> Option<Cite> {
        let mut c = book.cite.clone()?;
        if c.authors.is_empty() && c.authors_full.is_empty() {
            c.authors = book.authors.iter().filter_map(|&a| self.authors[a].latin.clone()).collect();
        }
        Some(c)
    }

    /// A Chicago footnote to the page: `al-Jāḥiẓ, *Al-Ḥayawān*, 2nd ed. (Dār al-Kutub al-ʿIlmiyyah, 1424), 1:18.`
    pub fn footnote(&self, book: &Book, part_label: &str, page_number: &str) -> Option<String> {
        let volume = (book.parts > 1).then_some(part_label);
        Some(cite::chicago_note(&self.record(book)?, At { volume, page: Some(page_number) }))
    }

    /// The Chicago bibliography entry.
    pub fn bibliography(&self, book: &Book) -> Option<String> {
        self.record(book).map(|c| cite::chicago_bibliography(&c))
    }

    /// The source's Arabic record as a bibliography entry.
    pub fn bibliography_arabic(&self, book: &Book) -> Option<String> {
        book.cite_ar.as_ref().map(cite::arabic_bibliography)
    }

    /// The same as a footnote to the page.
    pub fn footnote_arabic(&self, book: &Book, part_label: &str, page_number: &str) -> Option<String> {
        let volume = (book.parts > 1).then_some(part_label);
        book.cite_ar.as_ref().map(|c| cite::arabic_note(c, At { volume, page: Some(page_number) }))
    }

    /// What a reader of the citation should know about the record.
    pub fn warnings(&self, book: &Book) -> Vec<String> {
        book.cite.as_ref().map(|c| cite::warning_labels(&c.warnings)).unwrap_or_default()
    }

    /// Books every word of `query` is found in (title or author, Arabic or
    /// romanized), within the years and the genre asked for, earliest first.
    pub fn find(&self, query: &str, died_from: Option<i64>, died_to: Option<i64>, genre: Option<&str>) -> Vec<&Book> {
        let folded = fold(query);
        let words: Vec<&str> = folded.split_whitespace().collect();
        let genre = genre.map(fold);
        let mut found: Vec<&Book> = self
            .books
            .iter()
            .filter(|b| words.iter().all(|w| b.search.contains(w)))
            .filter(|b| match (died_from, died_to) {
                (None, None) => true,
                (from, to) => b.death_ah.is_some_and(|d| from.is_none_or(|f| d >= f) && to.is_none_or(|t| d <= t)),
            })
            .filter(|b| genre.as_deref().is_none_or(|g| b.genre.as_deref().is_some_and(|have| fold(have).contains(g.trim()))))
            .collect();
        found.sort_by_key(|b| (b.death_ah.unwrap_or(i64::MAX), b.id));
        found
    }

    pub fn genres(&self) -> Vec<(String, usize)> {
        let mut count: HashMap<&str, usize> = HashMap::new();
        for b in &self.books {
            if let Some(g) = b.genre.as_deref() {
                *count.entry(g).or_default() += 1;
            }
        }
        let mut out: Vec<(String, usize)> = count.into_iter().map(|(g, n)| (g.to_string(), n)).collect();
        out.sort();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folding_finds_a_romanized_name_typed_plainly() {
        assert!(fold("al-Jāḥiẓ").contains(&fold("jahiz")));
        assert_eq!(fold("Majmaʿ al-zawāʾid"), "majma al zawaid");
        assert_eq!(fold("أَبُو إسحاق"), fold("ابو اسحاق"));
    }

    #[test]
    fn a_year_reads_as_written() {
        assert_eq!(death(Some(255), false).as_deref(), Some("d. 255 AH"));
        assert_eq!(death(Some(-322), true).as_deref(), Some("d. c. 322 BH"));
        assert_eq!(death(None, false), None);
    }
}
