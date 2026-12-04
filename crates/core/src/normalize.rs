//! Deterministic link normalization.
//!
//! A [`LinkKey`](crate::normalize::LinkKey) is the canonical lookup key for a link target. Display text is
//! never derived from the key; callers keep the original text separately.
//!
//! Algorithm (version [`NORMALIZATION_VERSION`](crate::normalize::NORMALIZATION_VERSION)):
//! 1. Unicode NFC normalization.
//! 2. Full Unicode lowercase mapping (`str::to_lowercase`).
//! 3. NFC again, since case mapping can produce non-normalized sequences.
//! 4. Every run of Unicode `White_Space` characters becomes one ASCII space and
//!    leading/trailing whitespace is removed.
//!
//! There is no stemming, punctuation stripping, or similarity matching.

use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

/// Version of the normalization algorithm; bump on any behavior change.
pub const NORMALIZATION_VERSION: u32 = 1;

/// Canonical, case-insensitive lookup key for a link target.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct LinkKey(String);

impl LinkKey {
    /// The canonical key text.
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Whether normalization produced an empty key.
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl std::fmt::Display for LinkKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// Normalizes link text into its canonical [`LinkKey`].
///
/// # Examples
///
/// ```
/// use threadmark_core::normalize::normalize_link;
///
/// assert_eq!(normalize_link("  Elena\u{a0} Rostova ").as_str(), "elena rostova");
/// assert_eq!(normalize_link("elena rostova"), normalize_link("ELENA ROSTOVA"));
/// ```
pub fn normalize_link(text: &str) -> LinkKey {
    let lowered: String = text.nfc().collect::<String>().to_lowercase();
    let composed: String = lowered.nfc().collect();
    LinkKey(composed.split_whitespace().collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::normalize_link;

    fn key(text: &str) -> String {
        normalize_link(text).as_str().to_owned()
    }

    #[test]
    fn case_is_ignored() {
        assert_eq!(key("Elena Rostova"), "elena rostova");
        assert_eq!(key("elena rostova"), "elena rostova");
    }

    #[test]
    fn whitespace_runs_collapse_and_trim() {
        assert_eq!(key("  Elena \t\n Rostova\u{a0}\u{3000}"), "elena rostova");
    }

    #[test]
    fn composed_and_decomposed_forms_match() {
        assert_eq!(key("Jos\u{e9}"), key("Jose\u{301}"));
    }

    #[test]
    fn unicode_case_mapping_is_full() {
        assert_eq!(key("STRASSE"), "strasse");
        assert_eq!(key("\u{130}stanbul"), "i\u{307}stanbul");
    }

    #[test]
    fn similar_names_are_not_merged() {
        assert_ne!(key("Elena"), key("Elena Rostova"));
        assert_ne!(key("Rostova"), key("Rostov"));
        assert_ne!(key("Elena-Rostova"), key("Elena Rostova"));
    }

    #[test]
    fn blank_text_gives_empty_key() {
        assert!(normalize_link(" \t ").is_empty());
    }
}
