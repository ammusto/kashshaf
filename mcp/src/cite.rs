//! A book's citation, written out: Chicago (18th ed.) as a bibliography entry
//! and as a footnote to a page, and the source's Arabic record in Arabic
//! bibliographic form.
//!
//! The rules are the app's (`packages/kashshaf-shared/src/utils/citation.ts`)
//! and the two must give the same words for the same record; the tests here
//! are that file's. The text is plain, for a model to quote: the title is
//! set between asterisks where the app sets it in italics.

use serde_json::Value;

/// A book's `citation_json`, or its `citation_arabic`.
#[derive(Debug, Default, Clone)]
pub struct Cite {
    pub title: String,
    /// The short form of each author's name (al-Jāḥiẓ).
    pub authors: Vec<String>,
    /// The full form, for a bibliography entry.
    pub authors_full: Vec<String>,
    pub editors: Vec<String>,
    pub translators: Vec<String>,
    pub arrangers: Vec<String>,
    pub place: Option<String>,
    pub publisher: Option<String>,
    pub date: Option<String>,
    pub edition: Option<String>,
    pub volumes: Option<String>,
    pub warnings: Vec<String>,
}

impl Cite {
    pub fn parse(json: Option<&str>) -> Option<Self> {
        let v: Value = serde_json::from_str(json?).ok()?;
        v.as_object()?;
        let field = |k: &str| v.get(k).and_then(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
        let list = |k: &str| -> Vec<String> {
            v.get(k)
                .and_then(|x| x.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect())
                .unwrap_or_default()
        };
        Some(Self {
            title: field("title").unwrap_or_default(),
            authors: list("authors"),
            authors_full: list("authors_full"),
            editors: list("editors"),
            translators: list("translators"),
            arrangers: list("arrangers"),
            place: field("place"),
            publisher: field("publisher"),
            date: field("date"),
            edition: field("edition"),
            volumes: field("volumes"),
            warnings: list("warnings"),
        })
    }
}

/// Where in the work a footnote points: the volume and page as printed.
#[derive(Debug, Default, Clone, Copy)]
pub struct At<'a> {
    pub volume: Option<&'a str>,
    pub page: Option<&'a str>,
}

fn join_clean(parts: &[Option<String>], sep: &str) -> String {
    parts.iter().flatten().filter(|p| !p.is_empty()).cloned().collect::<Vec<_>>().join(sep)
}

/// A period after a value unless it ends a sentence already ("2nd ed.").
fn with_period(value: &str) -> String {
    let t = value.trim_end();
    if t.ends_with(['.', '!', '?']) { t.to_string() } else { format!("{t}.") }
}

/// An edition statement worth printing: the corpus sometimes holds a bare dash.
fn edition_of(c: &Cite) -> Option<String> {
    c.edition.as_deref().map(str::trim).filter(|e| e.chars().any(char::is_alphanumeric)).map(str::to_string)
}

/// "4 vols." for a set of more than one volume.
fn volumes_of(c: &Cite) -> Option<String> {
    let digits: String = c.volumes.as_deref()?.trim().chars().take_while(char::is_ascii_digit).collect();
    digits.parse::<u32>().ok().filter(|n| *n > 1).map(|n| format!("{n} vols."))
}

/// Whether the edition is from before 1900, the line Chicago draws: from 1900
/// on it does not name the place of publication. A year under 1500 cannot be
/// a printed edition's Gregorian year and is read as Hijri; one marked `Sh`
/// is solar Hijri. `None` where there is no year to go by.
pub fn published_before_1900(date: Option<&str>) -> Option<bool> {
    let chars: Vec<char> = date?.chars().collect();
    let mut latest: Option<i64> = None;
    let mut i = 0;
    while i < chars.len() {
        if !chars[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && chars[i].is_ascii_digit() && i - start < 4 {
            i += 1;
        }
        if i - start < 3 {
            continue;
        }
        let n: i64 = chars[start..i].iter().collect::<String>().parse().ok()?;
        let mut j = i;
        while j < chars.len() && chars[j].is_whitespace() {
            j += 1;
        }
        let solar = chars.get(j) == Some(&'S') && chars.get(j + 1) == Some(&'h') && !chars.get(j + 2).is_some_and(|c| c.is_alphanumeric());
        let gregorian = if solar {
            n + 621
        } else if n >= 1500 {
            n
        } else {
            (n as f64 * 0.970224 + 621.5).round() as i64
        };
        latest = Some(latest.map_or(gregorian, |l| l.max(gregorian)));
    }
    latest.map(|y| y < 1900)
}

/// Names in running order: "A", "A and B", "A, B, and C".
fn and_list(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [a, b] => format!("{a} and {b}"),
        [rest @ .., last] => format!("{}, and {last}", rest.join(", ")),
    }
}

/// Chicago's "2:345", or "vol. …, 345" for a volume label that is not a number.
fn chicago_locator(at: At) -> Option<String> {
    let page = at.page.map(str::trim).filter(|p| !p.is_empty())?;
    Some(match at.volume.map(str::trim).filter(|v| !v.is_empty()) {
        None => page.to_string(),
        Some(v) if v.chars().all(|c| c.is_ascii_digit()) => format!("{v}:{page}"),
        Some(v) => format!("vol. {v}, {page}"),
    })
}

/// The place only for an edition before 1900 or of unknown date; "n.d." for no date.
fn chicago_imprint(c: &Cite) -> String {
    let with_place = c.place.is_some() && published_before_1900(c.date.as_deref()) != Some(false);
    let house = if with_place { join_clean(&[c.place.clone(), c.publisher.clone()], ": ") } else { c.publisher.clone().unwrap_or_default() };
    if house.is_empty() && c.date.is_none() {
        return String::new();
    }
    join_clean(&[Some(house), Some(c.date.clone().unwrap_or_else(|| "n.d.".to_string()))], ", ")
}

fn role(names: &[String], lead: &str) -> Option<String> {
    (!names.is_empty()).then(|| format!("{lead} {}", and_list(names)))
}

/// `ʿAmr b. Baḥr al-Jāḥiẓ. *Al-Bayān wa-l-tabyīn*. Edited by ʿAbd al-Salām
/// Hārūn. 7th ed. 4 vols. Maktabat al-Khānjī, 1998.`
pub fn chicago_bibliography(c: &Cite) -> String {
    let mut parts: Vec<String> = Vec::new();
    let authors = if c.authors_full.is_empty() { &c.authors } else { &c.authors_full };
    if !authors.is_empty() {
        parts.push(with_period(&and_list(authors)));
    }
    parts.push(format!("*{}*.", c.title));
    for (names, lead) in [(&c.editors, "Edited by"), (&c.translators, "Translated by"), (&c.arrangers, "Arranged by")] {
        if let Some(r) = role(names, lead) {
            parts.push(format!("{r}."));
        }
    }
    if let Some(e) = edition_of(c) {
        parts.push(with_period(&e));
    }
    parts.extend(volumes_of(c));
    let imprint = chicago_imprint(c);
    if !imprint.is_empty() {
        parts.push(with_period(&imprint));
    }
    parts.join(" ")
}

/// `al-Jāḥiẓ, *Al-Bayān wa-l-tabyīn*, ed. ʿAbd al-Salām Hārūn, 7th ed.
/// (Maktabat al-Khānjī, 1998), 2:15.`
pub fn chicago_note(c: &Cite, at: At) -> String {
    let authors = if c.authors.is_empty() { &c.authors_full } else { &c.authors };
    let lead = [
        Some(and_list(authors)),
        Some(format!("*{}*", c.title)),
        role(&c.editors, "ed."),
        role(&c.translators, "trans."),
        role(&c.arrangers, "arranged by"),
        edition_of(c),
    ];
    let imprint = chicago_imprint(c);
    let body = join_clean(&lead, ", ") + &if imprint.is_empty() { String::new() } else { format!(" ({imprint})") };
    with_period(&join_clean(&[Some(body), chicago_locator(at)], ", "))
}

// ---------------------------------------------------------------- Arabic

/// Western digits as the Arabic-Indic ones an Arabic citation is set in.
pub fn arabic_digits(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_digit() { char::from_u32(0x0660 + c as u32 - '0' as u32).unwrap_or(c) } else { c }).collect()
}

fn strip_mark<'a>(s: &'a str, marks: &[&str]) -> &'a str {
    let t = s.trim();
    for m in marks {
        if t.len() >= m.len() && t.is_char_boundary(t.len() - m.len()) && t[t.len() - m.len()..].eq_ignore_ascii_case(m) {
            return t[..t.len() - m.len()].trim();
        }
    }
    t
}

fn is_year(s: &str, lengths: std::ops::RangeInclusive<usize>) -> bool {
    lengths.contains(&s.len()) && s.chars().all(|c| c.is_ascii_digit())
}

/// A date as an Arabic citation writes it: the eras by their Arabic marks
/// (هـ، ش، م) and the digits Arabic-Indic. A Hijri year beside a Gregorian
/// one, marked or not ("1422 AH / 2001", "1403/1983"), gets both marks.
pub fn arabic_date(date: &str) -> String {
    let d = date.trim();
    if let Some((left, right)) = d.split_once('/') {
        let (h, g) = (strip_mark(left, &["AH", "هـ"]), strip_mark(right, &["CE", "AD", "م"]));
        if is_year(h, 3..=4) && is_year(g, 4..=4) && g.parse::<i32>().is_ok_and(|y| y >= 1500) {
            return arabic_digits(&format!("{h} هـ / {g} م"));
        }
    }
    // Whole words only: "AH", "CE", "AD" in any case, "Sh" as written.
    let mut out = String::new();
    let mut word = String::new();
    let flush = |word: &mut String, out: &mut String| {
        let mark = if word.eq_ignore_ascii_case("AH") {
            Some("هـ")
        } else if word == "Sh" {
            Some("ش")
        } else if word.eq_ignore_ascii_case("CE") || word.eq_ignore_ascii_case("AD") {
            Some("م")
        } else {
            None
        };
        out.push_str(mark.unwrap_or(word));
        word.clear();
    };
    for c in d.chars() {
        if c.is_alphanumeric() {
            word.push(c);
        } else {
            flush(&mut word, &mut out);
            out.push(c);
        }
    }
    flush(&mut word, &mut out);
    arabic_digits(&out)
}

/// Arabic names in running order: «أ»، «أ وب»، «أ، ب وج».
fn arabic_list(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} و{last}", rest.join("، ")),
    }
}

fn arabic_parts(c: &Cite) -> (String, Vec<Option<String>>, String) {
    let authors = arabic_list(if c.authors.is_empty() { &c.authors_full } else { &c.authors });
    // «الأولى» is the edition's number alone: it reads as «الطبعة الأولى».
    let edition = edition_of(c).map(|e| arabic_digits(&if e.starts_with("ال") && !e.starts_with("الطبعة") { format!("الطبعة {e}") } else { e }));
    let arole = |names: &[String], lead: &str| (!names.is_empty()).then(|| format!("{lead}: {}", arabic_list(names)));
    let roles = vec![arole(&c.editors, "تحقيق"), arole(&c.translators, "ترجمة"), arole(&c.arrangers, "ترتيب"), edition];
    let house = join_clean(&[c.place.clone(), c.publisher.clone()], ": ");
    let imprint = join_clean(&[Some(house), c.date.as_deref().map(arabic_date)], "، ");
    (authors, roles, imprint)
}

/// `سليم بن قيس الهلالي. كتاب سليم بن قيس. تحقيق: محمد باقر الأنصاري.
/// الطبعة الأولى. قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م.`
pub fn arabic_bibliography(c: &Cite) -> String {
    let (authors, roles, imprint) = arabic_parts(c);
    let mut all = vec![Some(authors), Some(c.title.clone())];
    all.extend(roles);
    all.push(Some(imprint));
    let out = join_clean(&all, ". ");
    if out.is_empty() || out.ends_with('.') { out } else { format!("{out}.") }
}

/// The same as a footnote: `…، الطبعة الأولى (قم: دليل ما، ١٤٢٢ هـ)، ج ٢، ص ١٥.`
pub fn arabic_note(c: &Cite, at: At) -> String {
    let (authors, roles, imprint) = arabic_parts(c);
    let mut all = vec![Some(authors), Some(c.title.clone())];
    all.extend(roles);
    let body = join_clean(&all, "، ") + &if imprint.is_empty() { String::new() } else { format!(" ({imprint})") };
    let place = at.page.map(str::trim).filter(|p| !p.is_empty()).map(|p| {
        let page = format!("ص {}", arabic_digits(p));
        match at.volume.map(str::trim).filter(|v| !v.is_empty()) {
            Some(v) => format!("ج {}، {page}", arabic_digits(v)),
            None => page,
        }
    });
    with_period(&join_clean(&[Some(body), place], "، "))
}

// ---------------------------------------------------------------- warnings

/// `citation_json.warnings` is a fixed vocabulary (corpus 5.0.0); a sentence for each.
const WARNINGS: [(&str, &str); 22] = [
    ("title_variant", "The title is given differently in other sources."),
    ("author_variant", "The author's name is given differently in other sources."),
    ("death_date_conflict", "Sources disagree on the author's death date."),
    ("death_date_unknown", "The author's death date is not known."),
    ("death_date_estimated", "The author's death date is an estimate."),
    ("uncertain_romanization", "The romanization of a name or the title is uncertain."),
    ("transliteration_source_conflict", "Sources romanize a name or the title differently."),
    ("composite_work", "This text combines more than one work."),
    ("manuscript", "The text is from a manuscript, not a printed edition."),
    ("digital_source_note", "The digital source adds a note about this text; see its record."),
    ("imprint_uncertain", "The place, publisher or date of the edition is uncertain."),
    ("missing_publisher", "The source names no publisher."),
    ("attributed_work", "The work is attributed to this author."),
    ("possible_misattribution", "The attribution to this author may be mistaken."),
    ("contributor_uncertain", "An editor or other contributor is uncertain."),
    ("metadata_conflict", "The sources disagree on details of this record."),
    ("partial_text", "The text is incomplete: part of the work only."),
    ("thesis_or_unpublished", "A thesis or an unpublished work."),
    ("anonymous", "The author is not known."),
    ("collective", "The work of several hands, or of an institution."),
    ("cross_id_link", "The same person appears under more than one identifier in the sources."),
    ("not_romanized", "This citation is not romanized."),
];

/// The sentences for a record's warnings, each once, in the order given. A
/// term this server does not know is shown as words.
pub fn warning_labels(warnings: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for w in warnings {
        let key = w.trim();
        let label = match WARNINGS.iter().find(|(k, _)| *k == key) {
            Some((_, sentence)) => sentence.to_string(),
            None if !key.is_empty() && key.chars().all(|c| c.is_ascii_lowercase() || c == '_') => {
                let words = key.replace('_', " ");
                let mut cs = words.chars();
                cs.next().map(|f| format!("{}{}.", f.to_uppercase(), cs.as_str())).unwrap_or_default()
            }
            None => key.to_string(),
        };
        if !label.is_empty() && !out.contains(&label) {
            out.push(label);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    fn jahiz() -> Cite {
        Cite {
            title: "Al-Bayān wa-l-tabyīn".into(),
            authors: s(&["al-Jāḥiẓ"]),
            authors_full: s(&["ʿAmr b. Baḥr al-Jāḥiẓ"]),
            editors: s(&["ʿAbd al-Salām Hārūn"]),
            place: Some("Cairo".into()),
            publisher: Some("Maktabat al-Khānjī".into()),
            date: Some("1998".into()),
            edition: Some("7th ed.".into()),
            volumes: Some("4".into()),
            ..Default::default()
        }
    }

    #[test]
    fn chicago_writes_both_forms() {
        let c = jahiz();
        assert_eq!(
            chicago_bibliography(&c),
            "ʿAmr b. Baḥr al-Jāḥiẓ. *Al-Bayān wa-l-tabyīn*. Edited by ʿAbd al-Salām Hārūn. 7th ed. 4 vols. Maktabat al-Khānjī, 1998."
        );
        assert_eq!(
            chicago_note(&c, At { volume: Some("2"), page: Some("15") }),
            "al-Jāḥiẓ, *Al-Bayān wa-l-tabyīn*, ed. ʿAbd al-Salām Hārūn, 7th ed. (Maktabat al-Khānjī, 1998), 2:15."
        );
        // A volume label that is not a number, and no page at all.
        assert!(chicago_note(&c, At { volume: Some("المقدمة"), page: Some("5") }).ends_with("vol. المقدمة, 5."));
        assert!(chicago_note(&c, At::default()).ends_with("1998)."));
    }

    #[test]
    fn the_place_is_given_only_before_1900_or_with_no_date() {
        assert_eq!(published_before_1900(Some("1998")), Some(false));
        assert_eq!(published_before_1900(Some("1424")), Some(false));
        assert_eq!(published_before_1900(Some("1290")), Some(true));
        assert_eq!(published_before_1900(Some("1387 Sh")), Some(false));
        assert_eq!(published_before_1900(Some("1403/1983")), Some(false));
        assert_eq!(published_before_1900(Some("n.d.")), None);
        assert_eq!(published_before_1900(None), None);

        let old = Cite { date: Some("1290".into()), ..jahiz() };
        assert!(chicago_bibliography(&old).ends_with("Cairo: Maktabat al-Khānjī, 1290."));
        let undated = Cite { date: None, ..jahiz() };
        assert!(chicago_bibliography(&undated).ends_with("Cairo: Maktabat al-Khānjī, n.d."));
        let bare = Cite { title: "T".into(), ..Default::default() };
        assert_eq!(chicago_bibliography(&bare), "*T*.");
    }

    #[test]
    fn several_names_and_a_dash_for_an_edition() {
        let c = Cite { title: "T".into(), authors: s(&["A", "B", "C"]), edition: Some("-".into()), volumes: Some("1".into()), ..Default::default() };
        assert_eq!(chicago_bibliography(&c), "A, B, and C. *T*.");
        let two = Cite { authors: s(&["A", "B"]), ..c };
        assert_eq!(chicago_note(&two, At { volume: None, page: Some("9") }), "A and B, *T*, 9.");
    }

    #[test]
    fn the_arabic_record_is_written_in_arabic() {
        let c = Cite {
            title: "كتاب سليم بن قيس".into(),
            authors: s(&["سليم بن قيس الهلالي"]),
            editors: s(&["محمد باقر الأنصاري"]),
            place: Some("قم".into()),
            publisher: Some("دليل ما".into()),
            date: Some("1422 AH / 2001".into()),
            edition: Some("الأولى".into()),
            ..Default::default()
        };
        assert_eq!(
            arabic_bibliography(&c),
            "سليم بن قيس الهلالي. كتاب سليم بن قيس. تحقيق: محمد باقر الأنصاري. الطبعة الأولى. قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م."
        );
        assert_eq!(
            arabic_note(&c, At { volume: Some("2"), page: Some("15") }),
            "سليم بن قيس الهلالي، كتاب سليم بن قيس، تحقيق: محمد باقر الأنصاري، الطبعة الأولى (قم: دليل ما، ١٤٢٢ هـ / ٢٠٠١ م)، ج ٢، ص ١٥."
        );
        assert_eq!(arabic_date("1403/1983"), "١٤٠٣ هـ / ١٩٨٣ م");
        assert_eq!(arabic_date("1387 Sh"), "١٣٨٧ ش");
        assert_eq!(arabic_date("1422 AH"), "١٤٢٢ هـ");
    }

    #[test]
    fn a_warning_is_a_sentence() {
        assert_eq!(
            warning_labels(&s(&["death_date_estimated", "death_date_estimated", "some_new_term", "Free text."])),
            s(&["The author's death date is an estimate.", "Some new term.", "Free text."])
        );
    }

    #[test]
    fn a_record_is_read_from_its_json() {
        let c = Cite::parse(Some(r#"{"title":" T ","authors":["A"],"date":"","volumes":"3","warnings":["anonymous"]}"#)).unwrap();
        assert_eq!((c.title.as_str(), c.authors.len(), c.date.is_none(), volumes_of(&c).as_deref()), ("T", 1, true, Some("3 vols.")));
        assert!(Cite::parse(Some("[]")).is_none() && Cite::parse(None).is_none());
    }
}
