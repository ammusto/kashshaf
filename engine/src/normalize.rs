//! Arabic query normalization shared by search, highlighting and the token
//! cache. Must stay identical to the normalization the pipeline applies
//! before indexing `surface_text` (alif/hamza folding, tashkil removal,
//! Persian/Urdu letter folds).

/// Normalize Arabic text for search: removes diacritics, normalizes
/// hamza/alif variants and common Persian/Urdu letter forms.
pub fn normalize_arabic(text: &str) -> String {
    text.chars()
        .filter_map(|c| match c {
            '\u{064B}'..='\u{065F}' | '\u{0670}' | '\u{0671}' => None,
            'أ' | 'إ' | 'آ' => Some('ا'),
            'ؤ' => Some('و'),
            'ئ' | 'ى' => Some('ي'),
            'ک' | 'گ' | 'ڭ' => Some('ك'),
            'ی' | 'ے' => Some('ي'),
            'ۀ' | 'ە' => Some('ه'),
            'ۃ' => Some('ة'),
            'ٹ' => Some('ت'),
            'پ' => Some('ب'),
            'چ' => Some('ج'),
            'ژ' => Some('ز'),
            'ڤ' => Some('ف'),
            'ڨ' => Some('ق'),
            _ => Some(c),
        })
        .collect()
}

/// Convert a root query to the form the corpus stores: its radicals joined
/// with `.`. `قول` -> `ق.و.ل`.
///
/// From corpus 5.0.0 a root is written with its real letters, weak ones
/// included (`ك.و.ن`, `و.ق.ي`), and a hamza is always `أ` (`ن.ب.أ`). So every
/// hamza a reader may type, and a bare alif, become `أ` (`سال`, `سأل` and
/// `سئل` are all `س.أ.ل`), and `ى` becomes `ي`. Before 5.0.0 the weak letters
/// were folded to `#`; that form is no longer written and no longer matched.
///
/// Idempotent: a root copied out of a result and pasted into the next query
/// gives the same answer as the bare radicals.
pub fn normalize_root_query(query: &str) -> String {
    let radicals = |word: &str| -> Vec<String> {
        word.chars()
            .filter(|c| *c != '.')
            .flat_map(|c| match c {
                'أ' | 'إ' | 'آ' | 'ء' | 'ؤ' | 'ئ' | 'ا' | 'ٱ' => vec!['أ'],
                other => normalize_arabic(&other.to_string()).chars().collect(),
            })
            .map(|c| c.to_string())
            .collect()
    };
    query.split_whitespace().map(|word| radicals(word).join(".")).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Count Arabic letters (excluding diacritics). Used by wildcard validation.
pub fn count_arabic_letters(text: &str) -> usize {
    text.chars()
        .filter(|c| {
            let code = *c as u32;
            (0x0621..=0x064A).contains(&code) || (0x0671..=0x06D3).contains(&code)
        })
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_alif_and_strips_tashkil() {
        assert_eq!(normalize_arabic("أَحْمَد"), "احمد");
        assert_eq!(normalize_arabic("إسلام"), "اسلام");
        assert_eq!(normalize_arabic("مؤمن"), "مومن");
    }

    #[test]
    fn root_query_dots_and_weak_letters() {
        assert_eq!(normalize_root_query("علم"), "ع.ل.م");
        assert_eq!(normalize_root_query("قول"), "ق.و.ل");
        assert_eq!(normalize_root_query("قول كتب"), "ق.و.ل ك.ت.ب");
        assert_eq!(normalize_root_query("وقى"), "و.ق.ي");
        // A hamza is `أ` in a stored root, however it is typed.
        for typed in ["نبأ", "نبا", "نبء", "نبإ"] {
            assert_eq!(normalize_root_query(typed), "ن.ب.أ");
        }
        assert_eq!(normalize_root_query("سئل"), "س.أ.ل");
        assert_eq!(normalize_root_query("رؤس"), "ر.أ.س");
        // Vowel marks are not radicals.
        assert_eq!(normalize_root_query("عَلِمَ"), "ع.ل.م");
        // Idempotent: the stored form of a root is itself a valid query.
        assert_eq!(normalize_root_query("ق.و.ل"), "ق.و.ل");
        assert_eq!(normalize_root_query("ن.ب.أ"), "ن.ب.أ");
        assert_eq!(normalize_root_query("ع.ل.م"), "ع.ل.م");
    }

    #[test]
    fn counts_letters_not_diacritics() {
        assert_eq!(count_arabic_letters("أَح"), 2);
        assert_eq!(count_arabic_letters("abc"), 0);
    }
}
