//! Vault-wide search over saved text and temporary editor overrides.
mod query;
use crate::error::{Result, ThreadmarkError};
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};
use query::{property, Term};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
};

pub(super) fn paragraphs(body: &str) -> Vec<String> {
    let mut blocks = vec![];
    let mut text = String::new();
    let mut hidden = 0;
    let options = Options::ENABLE_WIKILINKS | Options::ENABLE_STRIKETHROUGH;
    for (event, range) in Parser::new_ext(body, options).into_offset_iter() {
        match event {
            Event::Start(_) if hidden > 0 => hidden += 1,
            Event::End(_) if hidden > 0 => hidden -= 1,
            _ if hidden > 0 => (),
            Event::Start(Tag::Image { .. }) => hidden = 1,
            Event::Start(Tag::Link {
                link_type: LinkType::WikiLink { .. },
                ..
            }) => {
                // Keep this projection in sync with InlineLinks in the editor.
                let raw = &body[range];
                let inner = raw.trim_start_matches("[[").trim_end_matches("]]");
                let (reference, caption) = inner.split_once('|').unwrap_or((inner, ""));
                let target = reference.split('#').next().unwrap_or_default().trim();
                text.push_str(if target.is_empty() {
                    raw
                } else if caption.trim().is_empty() {
                    target
                } else {
                    caption.trim()
                });
                hidden = 1;
            }
            Event::Text(s) | Event::Code(s) => text.push_str(&s),
            Event::SoftBreak | Event::HardBreak => text.push(' '),
            Event::Rule
            | Event::End(
                TagEnd::Paragraph | TagEnd::Heading(_) | TagEnd::Item | TagEnd::CodeBlock,
            )
            | Event::Start(Tag::List(_))
                if !text.is_empty() =>
            {
                blocks.push(std::mem::take(&mut text));
            }
            _ => (),
        }
    }
    if !text.is_empty() {
        blocks.push(text);
    }
    blocks
}

/// A temporary replacement for an indexed document.
#[derive(Deserialize, Debug)]
pub struct Draft {
    /// Vault-relative identity, never opened as a filesystem path.
    pub path: String,
    /// YAML without delimiters.
    pub frontmatter: String,
    /// Markdown prose.
    pub body: String,
}

/// Search options for one snapshot.
#[derive(Deserialize, Default, Debug)]
pub struct Request {
    /// User expression.
    pub query: String,
    /// Relative directory prefix.
    pub scope: String,
    /// Preserve case in prose.
    pub case_sensitive: bool,
    /// Require word boundaries.
    pub whole_word: bool,
    /// Allow minor spelling differences.
    pub fuzzy: bool,
    /// Dirty editor buffers.
    pub drafts: Vec<Draft>,
}

/// A matched paragraph with half-open UTF-16 ranges.
#[derive(Serialize, Debug, PartialEq)]
pub struct Passage {
    /// Zero-based paragraph within the file.
    pub ordinal: usize,
    /// Visible paragraph text.
    pub text: String,
    /// Matched spans, in reading order.
    pub ranges: Vec<(usize, usize)>,
    /// Indices into ranges that matched only approximately.
    pub approximate: Vec<usize>,
}

/// One qualifying document, possibly matched solely by metadata.
#[derive(Serialize, Debug, PartialEq)]
pub struct FileResult {
    /// Vault-relative path.
    pub path: String,
    /// Matched prose.
    pub passages: Vec<Passage>,
}

fn word(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}
// At most two edits. Skip equal prefixes and stop exploring as soon as the
// remaining edit budget is exhausted (at most nine terminal comparisons).
fn within(mut a: &str, mut b: &str, budget: usize) -> bool {
    if budget == 0 {
        return a == b;
    }
    while let (Some(x), Some(y)) = (a.chars().next(), b.chars().next()) {
        let left = &a[x.len_utf8()..];
        let right = &b[y.len_utf8()..];
        if x != y {
            return within(left, right, budget - 1)
                || within(left, b, budget - 1)
                || within(a, right, budget - 1);
        }
        a = left;
        b = right;
    }
    a.chars().count() + b.chars().count() <= budget
}

fn budget(literal: &str) -> usize {
    match literal.chars().count() {
        4..=9 => 1,
        10..=80 => 2,
        _ => 0,
    }
}

struct Fuzzy {
    target: String,
    count: usize,
    limit: usize,
    case: bool,
    vocabulary: HashMap<String, bool>,
}

impl Fuzzy {
    fn new(term: &Term, case: bool) -> Option<Self> {
        let Term::Text {
            literal,
            fuzzy: true,
            ..
        } = term
        else {
            return None;
        };
        let target = if case {
            literal.clone()
        } else {
            literal.to_lowercase()
        };
        let count = literal.split_whitespace().count();
        let limit = budget(&target);
        (limit > 0 && count > 0).then(|| Self {
            target,
            count,
            limit,
            case,
            vocabulary: HashMap::new(),
        })
    }

    fn accepts(&mut self, candidate: &str) -> bool {
        if candidate.len() > 4 * (80 + self.limit) {
            return false;
        }
        if let Some(&hit) = self.vocabulary.get(candidate) {
            return hit;
        }
        let hit = if self.case {
            within(candidate, &self.target, self.limit)
        } else {
            within(&candidate.to_lowercase(), &self.target, self.limit)
        };
        // Bound memory independently of vault size. A full cache never drops hits.
        if self.vocabulary.len() < 4096 {
            self.vocabulary.insert(candidate.to_owned(), hit);
        }
        hit
    }

    fn approximate(&mut self, text: &str) -> Vec<(usize, usize)> {
        let count = self.count;
        let words: Vec<_> = text
            .match_indices(|c: char| !word(c))
            .map(|(i, c)| (i, i + c.len()))
            .chain([(text.len(), text.len())])
            .scan(0, |start, (i, next)| {
                let range = (*start, i);
                *start = next;
                Some(range)
            })
            .filter(|(a, b)| a < b)
            .collect();
        words
            .windows(count)
            .filter_map(|window| {
                let (a, b) = (window[0].0, window[count - 1].1);
                self.accepts(&text[a..b]).then_some((a, b))
            })
            .collect()
    }
}

#[derive(Default)]
struct Document {
    metadata: Value,
    blocks: Vec<(usize, String)>,
}

// With k edits, at least one of k+1 disjoint pieces survives verbatim.
// SQLite trigrams require three characters per piece. Fall back to scanning
// for shorter terms and Unicode fuzzy terms whose case folding can change length.
fn candidates(terms: &[Term]) -> Option<String> {
    let mut phrases = vec![];
    for term in terms {
        if let Term::Text { literal, fuzzy, .. } = term {
            if literal.chars().count() < 3 || literal.contains('\0') {
                return None;
            }
            let pieces = if *fuzzy { budget(literal) + 1 } else { 1 };
            if pieces > 1 && (!literal.is_ascii() || literal.len() < 3 * pieces) {
                return None;
            }
            for i in 0..pieces {
                let piece = &literal[i * literal.len() / pieces..(i + 1) * literal.len() / pieces];
                phrases.push(format!("\"{}\"", piece.replace('"', "\"\"")));
            }
            if phrases.len() > 128 {
                return None;
            }
        }
    }
    Some(phrases.join(" OR "))
}

fn load(db: &Connection, terms: &[Term], request: &Request) -> Result<BTreeMap<String, Document>> {
    let mut files = BTreeMap::new();
    // Aggregate once per file. Query keys and values never enter SQL.
    let tags = terms
        .iter()
        .any(|t| matches!(t,Term::Field(key,_) if key=="tag" || key=="tags"));
    let mut docs = db.prepare("SELECT path, frontmatter_json,
        CASE WHEN ?1 THEN (SELECT json_group_array(tag) FROM tags WHERE document_id=documents.id) END
        FROM documents")?;
    let mut rows = docs.query([tags])?;
    while let Some(row) = rows.next()? {
        let path: String = row.get(0)?;
        if !path.starts_with(&request.scope) {
            continue;
        }
        let json: Option<String> = row.get(1)?;
        let mut metadata: Value = serde_json::from_str(json.as_deref().unwrap_or("null"))
            .map_err(|e| ThreadmarkError::Cache(e.to_string()))?;
        if tags {
            let values: String = row.get(2)?;
            if metadata.is_object() {
                metadata["tags"] = serde_json::from_str(&values)
                    .map_err(|e| ThreadmarkError::Cache(e.to_string()))?;
            }
        }
        files.insert(
            path,
            Document {
                metadata,
                ..Default::default()
            },
        );
    }
    let filter = candidates(terms);
    if filter.as_deref() != Some("") {
        let sql = if filter.is_some() {
            "SELECT d.path,p.ordinal,p.body FROM prose JOIN paragraphs p ON p.id=prose.rowid
             JOIN documents d ON d.id=p.document_id WHERE prose MATCH ? ORDER BY p.id"
        } else {
            "SELECT d.path,p.ordinal,p.body FROM paragraphs p
             JOIN documents d ON d.id=p.document_id ORDER BY p.id"
        };
        let mut stmt = db.prepare(sql)?;
        let mut rows = stmt.query(rusqlite::params_from_iter(filter))?;
        while let Some(row) = rows.next()? {
            if let Some(doc) = files.get_mut(&row.get::<_, String>(0)?) {
                doc.blocks
                    .push((row.get::<_, i64>(1)? as usize, row.get(2)?));
            }
        }
    }
    for draft in &request.drafts {
        if !draft.path.starts_with(&request.scope) {
            continue;
        }
        let metadata = if draft.frontmatter.trim().is_empty() {
            Value::Null
        } else {
            let source = format!("---\n{}\n---\n", draft.frontmatter);
            crate::parser::split_frontmatter(&source)?
                .0
                .as_ref()
                .map(super::rebuild::yaml_to_json)
                .unwrap_or_default()
        };
        files.insert(
            draft.path.clone(),
            Document {
                metadata,
                blocks: paragraphs(&draft.body).into_iter().enumerate().collect(),
            },
        );
    }
    Ok(files)
}

fn evaluate(
    path: String,
    doc: Document,
    expr: &query::Expr,
    terms: &[Term],
    request: &Request,
    matchers: &mut [Option<Fuzzy>],
) -> Option<FileResult> {
    let mut matches: Vec<_> = terms
        .iter()
        .map(|term| match term {
            Term::Field(key, value) => property(&doc.metadata, &path, key, value),
            _ => false,
        })
        .collect();
    let mut blocks = vec![];
    for (ordinal, text) in doc.blocks {
        let mut spans = vec![];
        for (i, term) in terms.iter().enumerate() {
            let Term::Text { pattern, .. } = term else {
                continue;
            };
            for m in pattern.find_iter(&text) {
                if request.whole_word
                    && (text[..m.start()].chars().next_back().is_some_and(word)
                        || text[m.end()..].chars().next().is_some_and(word))
                {
                    continue;
                }
                matches[i] = true;
                spans.push((m.start(), m.end(), i, false));
            }
            if let Some(matcher) = &mut matchers[i] {
                for (a, b) in matcher.approximate(&text) {
                    matches[i] = true;
                    spans.push((a, b, i, true));
                }
            }
        }
        if !spans.is_empty() {
            blocks.push((ordinal, text, spans))
        }
    }
    let mut selected = vec![];
    if !expr.evaluate(&matches, &mut selected) {
        return None;
    }
    let mut passages = vec![];
    for (ordinal, text, spans) in blocks {
        let mut hits: Vec<_> = spans
            .into_iter()
            .filter(|(_, _, i, _)| selected.contains(i))
            .map(|(a, b, _, fuzzy)| (a, b, fuzzy))
            .collect();
        if hits.is_empty() {
            continue;
        }
        // Exact (false) sorts first when several terms hit the same span.
        hits.sort_unstable();
        hits.dedup_by_key(|hit| (hit.0, hit.1));
        let mut ranges = Vec::with_capacity(hits.len());
        let mut approximate = Vec::new();
        for (a, b, fuzzy) in hits {
            if fuzzy {
                approximate.push(ranges.len());
            }
            ranges.push((a, b));
        }
        let mut offsets: Vec<_> = text
            .char_indices()
            .scan(0, |pos, (i, c)| {
                let pair = (i, *pos);
                *pos += c.len_utf16();
                Some(pair)
            })
            .collect();
        offsets.push((text.len(), text.encode_utf16().count()));
        let utf16 = |byte| offsets[offsets.partition_point(|(i, _)| *i < byte)].1;
        for (a, b) in &mut ranges {
            *a = utf16(*a);
            *b = utf16(*b);
        }
        passages.push(Passage {
            ordinal,
            text,
            ranges,
            approximate,
        });
    }
    Some(FileResult { path, passages })
}

/// Query the current editor index. Call refresh_editor after filesystem changes.
pub fn search(root: &Path, request: &Request) -> Result<Vec<FileResult>> {
    let Some((expr, terms)) = query::parse(&request.query, request.case_sensitive, request.fuzzy)?
    else {
        return Ok(vec![]);
    };
    super::editor::validate_cache(root)?;
    let mut db = Connection::open_with_flags(
        root.join(super::CACHE_PATH),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    let tx = db.transaction()?;
    let docs = load(&tx, &terms, request)?;
    tx.commit()?;
    let mut matchers: Vec<_> = terms
        .iter()
        .map(|term| Fuzzy::new(term, request.case_sensitive))
        .collect();
    Ok(docs
        .into_iter()
        .filter_map(|(path, doc)| evaluate(path, doc, &expr, &terms, request, &mut matchers))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_distance_agrees_with_full_unicode_distance() {
        let mut words = vec![String::new()];
        for _ in 0..4 {
            words = words
                .iter()
                .flat_map(|s| ["", "a", "界", "🌙"].map(|c| format!("{s}{c}")))
                .collect();
            words.sort();
            words.dedup();
        }
        for a in &words {
            for b in &words {
                let distance = strsim::levenshtein(a, b);
                for limit in 0..=2 {
                    assert_eq!(within(a, b, limit), distance <= limit);
                }
            }
        }
    }
}
