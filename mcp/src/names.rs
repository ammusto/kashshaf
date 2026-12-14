//! The written forms a person's name takes, from its parts: what the app's
//! Names tab generates (`src/utils/namePatterns.ts`, `generatePatterns`).
//! The engine then adds the proclitics (`expand_name_patterns`).
//!
//! A name is a kunya (أبو منصور), a nasab (معمر بن أحمد بن زياد), nisbas
//! (الأصبهاني) and a shuhra (the name the person is known by). The safe
//! forms are the long ones; the short ones, which find other people too, are
//! each asked for by name.

use kashshaf_engine::normalize_arabic;

#[derive(Debug, Default, Clone)]
pub struct NameForm {
    pub kunyas: Vec<String>,
    pub nasab: String,
    pub nisbas: Vec<String>,
    pub shuhra: String,
    /// kunya + nisba.
    pub kunya_nisba: bool,
    /// kunya + first name.
    pub kunya_name: bool,
    /// The first name alone.
    pub name_alone: bool,
    /// First name + nisba.
    pub name_nisba: bool,
    /// First name + father's name.
    pub name_father: bool,
}

/// The short forms by the names a caller asks for them with.
pub const SHORT_FORMS: [&str; 5] = ["kunya_nisba", "kunya_name", "name_alone", "name_nisba", "name_father"];

const KUNYA_FORMS: [&str; 3] = ["ابو", "ابا", "ابي"];

fn norm(text: &str) -> String {
    normalize_arabic(text.trim()).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `أبو منصور` in its three written forms; any other word as it is.
fn kunya_variants(kunya: &str) -> Vec<String> {
    let n = norm(kunya);
    match n.split_once(' ') {
        Some((first, base)) if KUNYA_FORMS.contains(&first) && !base.is_empty() => KUNYA_FORMS.iter().map(|k| format!("{k} {base}")).collect(),
        _ => vec![n],
    }
}

/// The names of a nasab, without the بن / بنت between them.
fn nasab_parts(nasab: &str) -> (Vec<String>, bool) {
    let n = norm(nasab);
    let female = n.contains("بنت");
    let words: Vec<&str> = n.split_whitespace().collect();
    let mut parts: Vec<String> = Vec::new();
    let mut current: Vec<&str> = Vec::new();
    for (i, w) in words.iter().enumerate() {
        let between = i > 0 && i + 1 < words.len();
        if between && (*w == "بن" || *w == "بنت") {
            if !current.is_empty() {
                parts.push(current.join(" "));
                current.clear();
            }
        } else {
            current.push(w);
        }
    }
    if !current.is_empty() {
        parts.push(current.join(" "));
    }
    (parts, female)
}

/// The forms to search for, each once, in the order the app lists them.
pub fn patterns(form: &NameForm) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |p: String| {
        let p = norm(&p);
        if !p.is_empty() && !out.contains(&p) {
            out.push(p);
        }
    };
    let kunyas: Vec<String> = form.kunyas.iter().filter(|k| !k.trim().is_empty()).flat_map(|k| kunya_variants(k)).collect();
    let nisbas: Vec<String> = form.nisbas.iter().map(|n| norm(n)).filter(|n| !n.is_empty()).collect();
    let (mut names, female) = nasab_parts(&form.nasab);
    names.truncate(3);
    let link = if female { " بنت " } else { " بن " };
    let nasab = |n: usize| names[..n].join(link);

    if !kunyas.is_empty() && names.len() >= 2 {
        for k in &kunyas {
            add(format!("{k} {}", nasab(2)));
            for n in &nisbas {
                add(format!("{k} {} {n}", nasab(2)));
            }
            if names.len() >= 3 {
                add(format!("{k} {}", nasab(3)));
                for n in &nisbas {
                    add(format!("{k} {} {n}", nasab(3)));
                }
            }
            for n in &nisbas {
                add(format!("{k} {} {n}", names[0]));
            }
            // The kunya in place of the first name: أبو منصور بن أحمد.
            for i in 1..names.len() {
                let rest = names[1..=i].join(link);
                add(format!("{k}{link}{rest}"));
                for n in &nisbas {
                    add(format!("{k}{link}{rest} {n}"));
                }
            }
        }
    }
    if names.len() >= 3 {
        add(nasab(3));
        for n in &nisbas {
            add(format!("{} {n}", nasab(3)));
        }
    }
    if names.len() >= 2 {
        for n in &nisbas {
            add(format!("{} {n}", nasab(2)));
        }
    }
    if form.kunya_nisba {
        for k in &kunyas {
            for n in &nisbas {
                add(format!("{k} {n}"));
            }
        }
    }
    if form.kunya_name && !names.is_empty() {
        for k in &kunyas {
            add(format!("{k} {}", names[0]));
            for n in &nisbas {
                add(format!("{k} {} {n}", names[0]));
            }
        }
    }
    if form.name_alone && !names.is_empty() {
        add(names[0].clone());
    }
    if form.name_nisba && !names.is_empty() {
        for n in &nisbas {
            add(format!("{} {n}", names[0]));
        }
    }
    if form.name_father && names.len() >= 2 {
        add(nasab(2));
    }
    let shuhra = norm(&form.shuhra);
    if !shuhra.is_empty() {
        match shuhra.split_once(' ') {
            Some((first, base)) if KUNYA_FORMS.contains(&first) && !base.is_empty() => {
                add(format!("المعروف بابي {base}"));
                add(format!("المشهور بابي {base}"));
            }
            _ => {
                add(format!("المعروف ب{shuhra}"));
                add(format!("المشهور ب{shuhra}"));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has(all: &[String], p: &str) -> bool {
        all.iter().any(|x| x == &norm(p))
    }

    #[test]
    fn a_full_name_gives_its_long_forms_and_not_the_short_ones() {
        let form = NameForm {
            kunyas: vec!["أبو منصور".into()],
            nasab: "معمر بن أحمد بن زياد".into(),
            nisbas: vec!["الأصبهاني".into()],
            ..Default::default()
        };
        let all = patterns(&form);
        for p in [
            "ابو منصور معمر بن احمد",
            "ابا منصور معمر بن احمد الاصبهاني",
            "ابي منصور معمر بن احمد بن زياد",
            "ابو منصور معمر الاصبهاني",
            "ابو منصور بن احمد",
            "ابو منصور بن احمد بن زياد الاصبهاني",
            "معمر بن احمد بن زياد",
            "معمر بن احمد الاصبهاني",
        ] {
            assert!(has(&all, p), "missing {p}: {all:?}");
        }
        for p in ["معمر", "معمر بن احمد", "ابو منصور الاصبهاني", "ابو منصور معمر", "معمر الاصبهاني"] {
            assert!(!has(&all, p), "{p} is a short form");
        }
        let loose = patterns(&NameForm { kunya_nisba: true, kunya_name: true, name_alone: true, name_nisba: true, name_father: true, ..form });
        for p in ["معمر", "معمر بن احمد", "ابو منصور الاصبهاني", "ابو منصور معمر", "معمر الاصبهاني"] {
            assert!(has(&loose, p), "missing {p}");
        }
    }

    #[test]
    fn a_woman_s_nasab_and_a_shuhra() {
        let all = patterns(&NameForm { nasab: "فاطمة بنت محمد بن علي".into(), shuhra: "ابن الجوزي".into(), ..Default::default() });
        assert!(has(&all, "فاطمة بنت محمد بنت علي"), "{all:?}");
        assert!(has(&all, "المعروف بابن الجوزي") && has(&all, "المشهور بابن الجوزي"));
        let kunya = patterns(&NameForm { shuhra: "أبو نعيم".into(), ..Default::default() });
        assert_eq!(kunya, vec![norm("المعروف بابي نعيم"), norm("المشهور بابي نعيم")]);
        assert!(patterns(&NameForm { nasab: "محمد".into(), ..Default::default() }).is_empty());
    }
}
