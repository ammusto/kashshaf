//! What `metadata.db` gained with corpus 5.0.0, read so that a 4.x file still opens.
//!
//! Three columns on `books` (`author_canonical_key`, `pagination_basis`,
//! `citation_arabic`) and two tables: `persons`, one row a person whatever
//! author ids the sources gave them, and `book_persons`, who wrote a book
//! (`author`) and whose work it is built on (`original_author`). A 4.x file
//! has none of them: the columns read as NULL and the tables as empty.
//!
//! `death_ah` is signed from 5.0.0: negative is before the Hijra. 0 or NULL
//! is unknown; [`known_year`] makes both `None`.

use std::collections::HashSet;

use rusqlite::Connection;
use serde::Serialize;

/// The columns every supported `metadata.db` has, in the order the hosts read them (0 to 17).
pub const BASE_BOOK_COLUMNS: &str = "id, corpus, title, author_id, death_ah, century_ah, genre_id, page_count, \
     token_count, original_id, paginated, tags, book_meta, author_meta, in_corpus, parts, metadata_json, citation_json";

/// The columns of 5.0.0, read after the base ones (18, 19, 20). Only ever added to at the end.
pub const NEW_BOOK_COLUMNS: [&str; 3] = ["author_canonical_key", "pagination_basis", "citation_arabic"];

fn columns_of(conn: &Connection, table: &str) -> rusqlite::Result<HashSet<String>> {
    let mut stmt = conn.prepare("SELECT name FROM pragma_table_info(?1)")?;
    let names = stmt.query_map([table], |row| row.get::<_, String>(0))?.collect();
    names
}

/// The select list for a full book row: the base columns, then each new
/// column, or `NULL` under its name where this file does not have it.
pub fn book_columns(conn: &Connection) -> rusqlite::Result<String> {
    let have = columns_of(conn, "books")?;
    let mut list = String::from(BASE_BOOK_COLUMNS);
    for name in NEW_BOOK_COLUMNS {
        list.push_str(if have.contains(name) { ", " } else { ", NULL AS " });
        list.push_str(name);
    }
    Ok(list)
}

/// A year that says something: `None` for NULL and for 0, which the sources use for "not known".
pub fn known_year(year: Option<i64>) -> Option<i64> {
    year.filter(|y| *y != 0)
}

/// Whether this file has the two person tables and anyone in them.
pub fn has_persons(conn: &Connection) -> bool {
    let table = |name: &str| columns_of(conn, name).map(|c| !c.is_empty()).unwrap_or(false);
    table("persons")
        && table("book_persons")
        && conn.query_row("SELECT 1 FROM persons LIMIT 1", [], |_| Ok(())).is_ok()
}

/// One person, as `persons.json` in the catalogue has them.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Person {
    pub id: i64,
    pub name_ar: Option<String>,
    /// The short Arabic name, the one lists show (`ابن الإفليلي`). `None` in a file built before it.
    pub name_ar_short: Option<String>,
    pub name_lat_short: Option<String>,
    pub name_lat_full: Option<String>,
    /// Signed; `None` when not known.
    pub death_ah: Option<i64>,
    /// The year is an estimate or a floruit: shown as approximate.
    pub death_uncertain: bool,
}

/// One link of `book_persons`.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BookPerson {
    pub book_id: i64,
    pub person_id: i64,
    /// `author` or `original_author`.
    pub role: String,
    pub position: i64,
}

/// The persons who have a book in the corpus, by id. Empty for a file from before persons.
pub fn persons(conn: &Connection) -> rusqlite::Result<Vec<Person>> {
    if !has_persons(conn) {
        return Ok(Vec::new());
    }
    // `name_ar_short` came after the table did: a file without it has no short name.
    let short = if conn.prepare("SELECT name_ar_short FROM persons LIMIT 0").is_ok() { "name_ar_short" } else { "NULL" };
    let mut stmt = conn.prepare(&format!(
        "SELECT id, name_ar, name_lat_short, name_lat_full, death_ah, death_uncertain, {short} FROM persons
         WHERE id IN (SELECT bp.person_id FROM book_persons bp JOIN books b ON b.id = bp.book_id
                      WHERE COALESCE(b.in_corpus, 1) = 1)
         ORDER BY id"
    ))?;
    let rows = stmt.query_map([], |row| {
        Ok(Person {
            id: row.get(0)?,
            name_ar: row.get(1)?,
            name_ar_short: row.get::<_, Option<String>>(6)?.filter(|s| !s.trim().is_empty()),
            name_lat_short: row.get(2)?,
            name_lat_full: row.get(3)?,
            death_ah: known_year(row.get(4)?),
            death_uncertain: row.get::<_, Option<i64>>(5)?.unwrap_or(0) != 0,
        })
    })?;
    rows.collect()
}

/// Every link of an in-corpus book, in book, role and position order. Empty for a file from before persons.
pub fn book_persons(conn: &Connection) -> rusqlite::Result<Vec<BookPerson>> {
    if !has_persons(conn) {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT bp.book_id, bp.person_id, bp.role, bp.position FROM book_persons bp
         JOIN books b ON b.id = bp.book_id WHERE COALESCE(b.in_corpus, 1) = 1
         ORDER BY bp.book_id, bp.role, bp.position",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(BookPerson { book_id: row.get(0)?, person_id: row.get(1)?, role: row.get(2)?, position: row.get(3)? })
    })?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "CREATE TABLE books (id INTEGER PRIMARY KEY, corpus TEXT, title TEXT NOT NULL, author_id INTEGER,
        death_ah INTEGER, century_ah INTEGER, genre_id INTEGER, page_count INTEGER, token_count INTEGER,
        parts INTEGER, original_id TEXT, paginated INTEGER, tags TEXT, book_meta TEXT, author_meta TEXT,
        metadata_json TEXT, citation_json TEXT, in_corpus INTEGER DEFAULT 1);";

    fn old_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(OLD).unwrap();
        conn.execute("INSERT INTO books (id, title, death_ah) VALUES (1, 'كتاب', 450)", []).unwrap();
        conn
    }

    fn new_db() -> Connection {
        let conn = old_db();
        conn.execute_batch(
            "ALTER TABLE books ADD COLUMN author_canonical_key TEXT;
             ALTER TABLE books ADD COLUMN pagination_basis TEXT;
             ALTER TABLE books ADD COLUMN citation_arabic TEXT;
             CREATE TABLE persons (id INTEGER PRIMARY KEY, canonical_key TEXT, name_ar TEXT, name_lat_short TEXT,
                 name_lat_full TEXT, death_ah INTEGER, death_uncertain INTEGER, flags TEXT, author_ids TEXT);
             CREATE TABLE book_persons (book_id INTEGER, person_id INTEGER, role TEXT, position INTEGER);
             INSERT INTO books (id, title, death_ah, in_corpus, pagination_basis) VALUES (2, 'المنطق', -972, 1, 'machine_cut');
             INSERT INTO books (id, title, in_corpus) VALUES (3, 'خارج', 0);
             INSERT INTO persons VALUES (7, '7:d-972', 'أرسطو', 'Arisṭū', 'Arisṭūṭālīs', -972, 1, NULL, '7');
             INSERT INTO persons VALUES (8, '8', 'مجهول', NULL, NULL, 0, NULL, NULL, '8');
             INSERT INTO persons VALUES (9, '9', 'بلا كتاب', NULL, NULL, 300, 0, NULL, '9');
             INSERT INTO book_persons VALUES (2, 7, 'author', 1), (1, 8, 'author', 1), (1, 7, 'original_author', 1),
                 (3, 9, 'author', 1);",
        )
        .unwrap();
        conn
    }

    #[test]
    fn a_file_from_before_5_reads_the_new_columns_as_null_and_has_no_persons() {
        let conn = old_db();
        let sql = format!("SELECT {} FROM books WHERE id = 1", book_columns(&conn).unwrap());
        let (title, basis): (String, Option<String>) = conn.query_row(&sql, [], |r| Ok((r.get(2)?, r.get(19)?))).unwrap();
        assert_eq!((title.as_str(), basis), ("كتاب", None));
        assert!(!has_persons(&conn));
        assert!(persons(&conn).unwrap().is_empty());
        assert!(book_persons(&conn).unwrap().is_empty());
    }

    #[test]
    fn a_5_file_gives_its_columns_and_the_persons_of_in_corpus_books() {
        let conn = new_db();
        let sql = format!("SELECT {} FROM books WHERE id = 2", book_columns(&conn).unwrap());
        let (death, basis): (i64, Option<String>) = conn.query_row(&sql, [], |r| Ok((r.get(4)?, r.get(19)?))).unwrap();
        assert_eq!((death, basis.as_deref()), (-972, Some("machine_cut")));
        let people = persons(&conn).unwrap();
        assert_eq!(people.iter().map(|p| p.id).collect::<Vec<_>>(), vec![7, 8]);
        assert_eq!((people[0].death_ah, people[0].death_uncertain), (Some(-972), true));
        assert_eq!((people[1].death_ah, people[1].death_uncertain), (None, false));
        let links = book_persons(&conn).unwrap();
        assert_eq!(
            links.iter().map(|l| (l.book_id, l.person_id, l.role.as_str())).collect::<Vec<_>>(),
            vec![(1, 8, "author"), (1, 7, "original_author"), (2, 7, "author")]
        );
    }

    #[test]
    fn a_year_of_zero_is_not_a_year() {
        assert_eq!(known_year(Some(0)), None);
        assert_eq!(known_year(None), None);
        assert_eq!(known_year(Some(-50)), Some(-50));
    }

    #[test]
    fn the_short_arabic_name_is_read_where_the_file_has_it() {
        let conn = new_db();
        // Built before the column: no short name, and nothing fails.
        assert!(persons(&conn).unwrap().iter().all(|p| p.name_ar_short.is_none()));
        conn.execute_batch(
            "ALTER TABLE persons ADD COLUMN name_ar_short TEXT;
             UPDATE persons SET name_ar_short = 'أرسطو' WHERE id = 7;
             UPDATE persons SET name_ar_short = '  ' WHERE id = 8;",
        )
        .unwrap();
        let found = persons(&conn).unwrap();
        let short = |id: i64| found.iter().find(|p| p.id == id).unwrap().name_ar_short.clone();
        assert_eq!(short(7).as_deref(), Some("أرسطو"));
        assert_eq!(short(8), None);
    }
}
