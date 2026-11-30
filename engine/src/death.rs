//! The death year an index orders by.
//!
//! Corpora before 5.0.0 keep `death_ah` as an unsigned fast field. From 5.0.0 it
//! is signed: a negative year is before the Hijra (Aristotle is -972). Both are
//! read here and turned into one ordering key, so the rest of the engine does
//! not care which it has.
//!
//! The key is the year with its sign bit flipped, which orders signed years as
//! unsigned numbers: -972 < 1 < 256. A page with no year has `NO_DEATH` and
//! comes last. The main index and the boundary index of one corpus are built
//! together, and the key is the same for a positive year whichever type holds
//! it, so their keys compare.

use tantivy::columnar::Column;
use tantivy::schema::{Field, FieldType, Schema};
use tantivy::{DocId, SegmentReader};

/// The key of a page with no death year: after every year.
pub const NO_DEATH: u64 = u64::MAX;

/// A year as an ordering key.
#[inline]
pub fn death_key(year: i64) -> u64 {
    (year as u64) ^ (1 << 63)
}

/// Whether the index holds `death_ah` signed.
pub fn is_signed(schema: &Schema, field: Field) -> bool {
    matches!(schema.get_field_entry(field).field_type(), FieldType::I64(_))
}

/// One segment's death-year column.
pub enum DeathColumn {
    Unsigned(Column<u64>),
    Signed(Column<i64>),
}

impl DeathColumn {
    /// The segment's column, or `None` if it cannot be read.
    pub fn open(seg: &SegmentReader, schema: &Schema, field: Field) -> Option<Self> {
        let name = schema.get_field_name(field);
        let ff = seg.fast_fields();
        if is_signed(schema, field) {
            ff.i64(name).ok().map(DeathColumn::Signed)
        } else {
            ff.u64(name).ok().map(DeathColumn::Unsigned)
        }
    }

    /// The year of a document, if it has one.
    #[inline]
    pub fn year(&self, doc: DocId) -> Option<i64> {
        match self {
            DeathColumn::Unsigned(c) => c.first(doc).map(|v| v as i64),
            DeathColumn::Signed(c) => c.first(doc),
        }
    }

    /// The ordering key of a document.
    #[inline]
    pub fn key(&self, doc: DocId) -> u64 {
        self.year(doc).map_or(NO_DEATH, death_key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_order_as_years_do() {
        let years = [-1022i64, -972, -2, 1, 161, 256, 1420];
        let keys: Vec<u64> = years.iter().map(|y| death_key(*y)).collect();
        let mut sorted = keys.clone();
        sorted.sort();
        assert_eq!(keys, sorted);
        assert!(keys.iter().all(|k| *k < NO_DEATH));
    }
}
