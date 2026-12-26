//! The tags of `metadata.db` (schema 5 of that file), read so that a file
//! without them still opens.
//!
//! `tags` is the vocabulary: four dimensions (`subject`, `form`,
//! `affiliation`, `region`), two levels at most. `book_effective_tags` is
//! what a reader filters on: a book's own tags, those its authors give it,
//! and the parent of each. `book_tags` and `person_tags` say where a tag
//! came from; `book_relations` names the work a book is built on.
//!
//! Nothing here knows a tag id, a slug or a relation value: whatever the
//! tables hold is passed on. A file without the tables answers every
//! question with nothing.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;

fn has_table(conn: &Connection, name: &str) -> bool {
    conn.query_row("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1", [name], |_| Ok(())).is_ok()
}

/// Whether this file has a vocabulary and the table readers filter on.
pub fn has_tags(conn: &Connection) -> bool {
    has_table(conn, "tags")
        && has_table(conn, "book_effective_tags")
        && conn.query_row("SELECT 1 FROM tags LIMIT 1", [], |_| Ok(())).is_ok()
}

/// One tag of the vocabulary.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Tag {
    pub id: i64,
    pub dimension: String,
    pub slug: String,
    pub label: String,
    pub label_ar: Option<String>,
    pub parent_id: Option<i64>,
    pub position: Option<i64>,
}

/// One row of `book_relations`: `[book_id, relation, base_title, base_person_id, base_book_id]`.
pub type RelationRow = (i64, String, String, Option<i64>, Option<i64>);

/// Everything the catalogue needs to filter, count and export by tag, in one
/// small answer. `books` has one row a tagged book: its id, its primary
/// subject (0 when it has none), then its effective tag ids.
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct TagCatalog {
    pub tags: Vec<Tag>,
    pub books: Vec<Vec<i64>>,
    pub relations: Vec<RelationRow>,
}

/// The vocabulary: by dimension, the top-level tags in position order, then the others.
pub fn vocabulary(conn: &Connection) -> rusqlite::Result<Vec<Tag>> {
    if !has_tags(conn) {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT id, dimension, slug, label, label_ar, parent_id, position FROM tags
         ORDER BY dimension, parent_id IS NOT NULL, position, id",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Tag {
            id: row.get(0)?,
            dimension: row.get(1)?,
            slug: row.get(2)?,
            label: row.get(3)?,
            label_ar: row.get::<_, Option<String>>(4)?.filter(|s| !s.trim().is_empty()),
            parent_id: row.get(5)?,
            position: row.get(6)?,
        })
    })?;
    rows.collect()
}

/// Every relation of an in-corpus book, in book order. Empty without the table.
pub fn relations(conn: &Connection) -> rusqlite::Result<Vec<RelationRow>> {
    if !has_table(conn, "book_relations") {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT r.book_id, r.relation, r.base_title, r.base_person_id, r.base_book_id FROM book_relations r
         JOIN books b ON b.id = r.book_id WHERE COALESCE(b.in_corpus, 1) = 1
         ORDER BY r.book_id, r.rowid",
    )?;
    let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))?;
    rows.collect()
}

/// The vocabulary, each book's effective tags and the relations. All empty for a file without tags.
pub fn catalog(conn: &Connection) -> rusqlite::Result<TagCatalog> {
    if !has_tags(conn) {
        return Ok(TagCatalog::default());
    }
    let mut books: Vec<Vec<i64>> = Vec::new();
    let mut stmt = conn.prepare("SELECT book_id, tag_id, is_primary FROM book_effective_tags ORDER BY book_id, tag_id")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let (book, tag, primary): (i64, i64, i64) = (row.get(0)?, row.get(1)?, row.get(2)?);
        if books.last().map(|b| b[0]) != Some(book) {
            books.push(vec![book, 0]);
        }
        let entry = books.last_mut().expect("just pushed");
        entry.push(tag);
        if primary != 0 {
            entry[1] = tag;
        }
    }
    Ok(TagCatalog { tags: vocabulary(conn)?, books, relations: relations(conn)? })
}

/// One of a book's effective tags and why the book has it.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EffectiveTag {
    pub tag_id: i64,
    pub is_primary: bool,
    /// `book`, `author` or `implied`.
    pub origin: String,
}

/// A tag set on a book or a person, with where it came from.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SourcedTag {
    pub tag_id: i64,
    pub is_primary: bool,
    pub is_override: bool,
    pub source: Option<String>,
    pub confidence: Option<String>,
    pub note: Option<String>,
}

/// What the detail view of a book shows about its tags.
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
pub struct BookTagDetail {
    pub effective: Vec<EffectiveTag>,
    pub own: Vec<SourcedTag>,
    pub relations: Vec<RelationRow>,
}

fn text(value: Option<String>) -> Option<String> {
    value.filter(|s| !s.trim().is_empty())
}

/// A book's effective tags with their origin, its own tags with their evidence, and what it is built on.
pub fn book_detail(conn: &Connection, book_id: i64) -> rusqlite::Result<BookTagDetail> {
    if !has_tags(conn) {
        return Ok(BookTagDetail::default());
    }
    let mut stmt =
        conn.prepare("SELECT tag_id, is_primary, origin FROM book_effective_tags WHERE book_id = ?1 ORDER BY tag_id")?;
    let effective = stmt
        .query_map([book_id], |row| {
            Ok(EffectiveTag { tag_id: row.get(0)?, is_primary: row.get::<_, i64>(1)? != 0, origin: row.get(2)? })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let own = if has_table(conn, "book_tags") {
        let mut stmt = conn.prepare(
            "SELECT tag_id, is_primary, is_override, source, confidence, note FROM book_tags
             WHERE book_id = ?1 ORDER BY is_primary DESC, tag_id",
        )?;
        let rows = stmt.query_map([book_id], |row| {
            Ok(SourcedTag {
                tag_id: row.get(0)?,
                is_primary: row.get::<_, i64>(1)? != 0,
                is_override: row.get::<_, i64>(2)? != 0,
                source: text(row.get(3)?),
                confidence: text(row.get(4)?),
                note: text(row.get(5)?),
            })
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    } else {
        Vec::new()
    };
    let relations = if has_table(conn, "book_relations") {
        let mut stmt = conn.prepare(
            "SELECT book_id, relation, base_title, base_person_id, base_book_id FROM book_relations
             WHERE book_id = ?1 ORDER BY rowid",
        )?;
        let rows = stmt.query_map([book_id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    } else {
        Vec::new()
    };
    Ok(BookTagDetail { effective, own, relations })
}

/// A person's affiliation and region tags with their evidence. Empty without the table.
pub fn person_tags(conn: &Connection, person_id: i64) -> rusqlite::Result<Vec<SourcedTag>> {
    if !has_tags(conn) || !has_table(conn, "person_tags") {
        return Ok(Vec::new());
    }
    let mut stmt =
        conn.prepare("SELECT tag_id, source, confidence, note FROM person_tags WHERE person_id = ?1 ORDER BY tag_id")?;
    let rows = stmt.query_map([person_id], |row| {
        Ok(SourcedTag {
            tag_id: row.get(0)?,
            is_primary: false,
            is_override: false,
            source: text(row.get(1)?),
            confidence: text(row.get(2)?),
            note: text(row.get(3)?),
        })
    })?;
    rows.collect()
}

/// The in-corpus books built on the same work as this row of `book_relations`,
/// whatever their relation to it: by the base's book id where the corpus
/// holds it, else by its title and author.
pub fn books_built_on(
    conn: &Connection,
    base_book_id: Option<i64>,
    base_title: &str,
    base_person_id: Option<i64>,
) -> rusqlite::Result<Vec<i64>> {
    if !has_table(conn, "book_relations") {
        return Ok(Vec::new());
    }
    let sql = "SELECT DISTINCT r.book_id FROM book_relations r JOIN books b ON b.id = r.book_id
               WHERE COALESCE(b.in_corpus, 1) = 1 AND ";
    let ids = match base_book_id {
        Some(id) => conn
            .prepare(&format!("{sql} r.base_book_id = ?1 ORDER BY r.book_id"))?
            .query_map([id], |row| row.get(0))?
            .collect::<rusqlite::Result<Vec<i64>>>()?,
        None => conn
            .prepare(&format!(
                "{sql} r.base_book_id IS NULL AND r.base_title = ?1 AND r.base_person_id IS ?2 ORDER BY r.book_id"
            ))?
            .query_map(rusqlite::params![base_title, base_person_id], |row| row.get(0))?
            .collect::<rusqlite::Result<Vec<i64>>>()?,
    };
    Ok(ids)
}

/// A tag's id by its slug, for a caller that names tags in words.
pub fn tag_by_slug(conn: &Connection, slug: &str) -> rusqlite::Result<Option<i64>> {
    if !has_tags(conn) {
        return Ok(None);
    }
    conn.query_row("SELECT id FROM tags WHERE slug = ?1", [slug], |row| row.get(0)).optional()
}

/// How many in-corpus books carry each tag, parents included.
pub fn tag_counts(conn: &Connection) -> rusqlite::Result<HashMap<i64, i64>> {
    if !has_tags(conn) {
        return Ok(HashMap::new());
    }
    let mut stmt = conn.prepare("SELECT tag_id, COUNT(*) FROM book_effective_tags GROUP BY tag_id")?;
    let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE books (id INTEGER PRIMARY KEY, title TEXT NOT NULL, in_corpus INTEGER DEFAULT 1);
             INSERT INTO books (id, title) VALUES (1, 'الهداية'), (2, 'فتح القدير'), (3, 'العناية'), (4, 'بلا وسم');
             INSERT INTO books (id, title, in_corpus) VALUES (5, 'خارج', 0);",
        )
        .unwrap();
        conn
    }

    fn tagged_db() -> Connection {
        let conn = plain_db();
        conn.execute_batch(
            "CREATE TABLE tags (id INTEGER PRIMARY KEY, dimension TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
                 label TEXT NOT NULL, label_ar TEXT, parent_id INTEGER, position INTEGER);
             CREATE TABLE book_tags (book_id INTEGER, tag_id INTEGER, is_primary INTEGER NOT NULL DEFAULT 0,
                 is_override INTEGER NOT NULL DEFAULT 0, source TEXT, confidence TEXT, note TEXT);
             CREATE TABLE person_tags (person_id INTEGER, tag_id INTEGER, source TEXT, confidence TEXT, note TEXT);
             CREATE TABLE book_relations (book_id INTEGER, relation TEXT, base_title TEXT, base_person_id INTEGER,
                 base_book_id INTEGER);
             CREATE TABLE book_effective_tags (book_id INTEGER, tag_id INTEGER, dimension TEXT, is_primary INTEGER,
                 origin TEXT);
             INSERT INTO tags VALUES (20, 'subject', 'law', 'Law', 'الفقه وأصوله', NULL, 2),
                 (21, 'subject', 'fiqh', 'fiqh', 'الفقه', 20, 1), (10, 'subject', 'quran', 'Qurʾān', '', NULL, 1),
                 (30, 'form', 'commentary', 'commentary', 'شرح', NULL, 1),
                 (40, 'affiliation', 'sunni', 'Sunnī', 'سني', NULL, 1),
                 (41, 'affiliation', 'hanafi', 'Ḥanafī', 'حنفي', 40, 1);
             INSERT INTO book_tags VALUES (1, 21, 1, 0, 'genre_map', 'high', 'a manual of Ḥanafī law'),
                 (2, 21, 1, 0, 'model', 'low', 'by its title'), (2, 30, 0, 0, 'title_pattern', 'medium', '');
             INSERT INTO person_tags VALUES (7, 41, 'model', 'high', 'a Ḥanafī jurist of Farghāna');
             INSERT INTO book_relations VALUES (2, 'commentary_on', 'الهداية', 7, 1), (3, 'gloss_on', 'الهداية', 7, 1),
                 (3, 'some_new_relation', 'كتاب آخر', NULL, NULL), (5, 'commentary_on', 'الهداية', 7, 1);
             INSERT INTO book_effective_tags VALUES (1, 21, 'subject', 1, 'book'), (1, 20, 'subject', 0, 'implied'),
                 (1, 41, 'affiliation', 0, 'author'), (1, 40, 'affiliation', 0, 'implied'),
                 (2, 21, 'subject', 1, 'book'), (2, 20, 'subject', 0, 'implied'), (2, 30, 'form', 0, 'book'),
                 (3, 30, 'form', 0, 'book');",
        )
        .unwrap();
        conn
    }

    #[test]
    fn a_file_without_tag_tables_answers_with_nothing() {
        let conn = plain_db();
        assert!(!has_tags(&conn));
        assert_eq!(catalog(&conn).unwrap(), TagCatalog::default());
        assert_eq!(book_detail(&conn, 1).unwrap(), BookTagDetail::default());
        assert!(person_tags(&conn, 7).unwrap().is_empty());
        assert!(books_built_on(&conn, Some(1), "الهداية", None).unwrap().is_empty());
        assert_eq!(tag_by_slug(&conn, "fiqh").unwrap(), None);
        assert!(tag_counts(&conn).unwrap().is_empty());
    }

    #[test]
    fn an_empty_vocabulary_is_no_tags() {
        let conn = tagged_db();
        conn.execute_batch("DELETE FROM tags").unwrap();
        assert!(!has_tags(&conn));
        assert!(catalog(&conn).unwrap().books.is_empty());
    }

    #[test]
    fn the_vocabulary_is_ordered_by_dimension_parent_and_position() {
        let conn = tagged_db();
        let slugs: Vec<String> = vocabulary(&conn).unwrap().into_iter().map(|t| t.slug).collect();
        assert_eq!(slugs, vec!["sunni", "hanafi", "commentary", "quran", "law", "fiqh"]);
        // An empty Arabic label is no label.
        let quran = vocabulary(&conn).unwrap().into_iter().find(|t| t.slug == "quran").unwrap();
        assert_eq!(quran.label_ar, None);
    }

    #[test]
    fn the_catalog_gives_each_book_its_primary_subject_and_its_tags() {
        let conn = tagged_db();
        let found = catalog(&conn).unwrap();
        assert_eq!(found.books, vec![vec![1, 21, 20, 21, 40, 41], vec![2, 21, 20, 21, 30], vec![3, 0, 30]]);
        // The relation of a book outside the corpus is left out; an unknown relation value is passed on.
        let kinds: Vec<(i64, &str)> = found.relations.iter().map(|r| (r.0, r.1.as_str())).collect();
        assert_eq!(kinds, vec![(2, "commentary_on"), (3, "gloss_on"), (3, "some_new_relation")]);
    }

    #[test]
    fn a_book_shows_where_its_tags_came_from() {
        let conn = tagged_db();
        let detail = book_detail(&conn, 2).unwrap();
        assert_eq!(detail.effective.len(), 3);
        assert!(detail.effective.iter().any(|t| t.tag_id == 20 && t.origin == "implied"));
        assert_eq!(detail.own[0].tag_id, 21);
        assert_eq!(detail.own[0].confidence.as_deref(), Some("low"));
        assert_eq!(detail.own[1].note, None);
        assert_eq!(detail.relations.len(), 1);
        assert_eq!(book_detail(&conn, 4).unwrap(), BookTagDetail::default());
    }

    #[test]
    fn a_person_shows_their_tags_and_the_evidence() {
        let conn = tagged_db();
        let found = person_tags(&conn, 7).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].tag_id, found[0].confidence.as_deref()), (41, Some("high")));
        assert!(person_tags(&conn, 99).unwrap().is_empty());
    }

    #[test]
    fn the_books_built_on_a_work_are_found_whatever_the_relation() {
        let conn = tagged_db();
        assert_eq!(books_built_on(&conn, Some(1), "", None).unwrap(), vec![2, 3]);
        assert_eq!(books_built_on(&conn, None, "كتاب آخر", None).unwrap(), vec![3]);
        assert!(books_built_on(&conn, None, "كتاب آخر", Some(7)).unwrap().is_empty());
    }

    #[test]
    fn slugs_and_counts() {
        let conn = tagged_db();
        assert_eq!(tag_by_slug(&conn, "hanafi").unwrap(), Some(41));
        assert_eq!(tag_by_slug(&conn, "nothing").unwrap(), None);
        assert_eq!(tag_counts(&conn).unwrap().get(&30), Some(&2));
    }
}
