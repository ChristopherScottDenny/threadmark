use crate::error::{Result, ThreadmarkError};
use regex::{Regex, RegexBuilder};
use serde_json::Value;

pub(super) enum Term {
    Field(String, String),
    Text {
        literal: String,
        pattern: Regex,
        fuzzy: bool,
    },
}

pub(super) enum Expr {
    Leaf(usize),
    Not(Box<Self>),
    And(Box<Self>, Box<Self>),
    Or(Box<Self>, Box<Self>),
}

impl Expr {
    // Only collect highlights from satisfied branches.
    pub fn evaluate(&self, matches: &[bool], selected: &mut Vec<usize>) -> bool {
        let before = selected.len();
        let ok = match self {
            Self::Leaf(i) => {
                selected.push(*i);
                matches[*i]
            }
            Self::Not(child) => !child.evaluate(matches, &mut Vec::new()),
            Self::And(a, b) => a.evaluate(matches, selected) && b.evaluate(matches, selected),
            Self::Or(a, b) => a.evaluate(matches, selected) | b.evaluate(matches, selected),
        };
        if !ok {
            selected.truncate(before);
        }
        ok
    }
}

pub(super) fn property(data: &Value, path: &str, key: &str, value: &str) -> bool {
    if key == "path" {
        return path.to_lowercase().starts_with(value);
    }
    let field = match key {
        "tag" => &data["tags"],
        "character" => data.get(key).unwrap_or(&data["characters"]),
        "place" => data.get(key).unwrap_or(&data["places"]),
        _ => &data[key],
    };
    let equal = |v: &Value| match v {
        Value::String(s) => s.to_lowercase() == value,
        Value::Number(n) => n.to_string() == value,
        Value::Bool(b) => value == if *b { "true" } else { "false" },
        _ => false,
    };
    match field {
        Value::Array(items) => items.iter().any(equal),
        _ => equal(field),
    }
}

pub(super) fn parse(input: &str, case: bool, fuzzy: bool) -> Result<Option<(Expr, Vec<Term>)>> {
    if input.trim().is_empty() {
        return Ok(None);
    }
    if input.len() > 4096 {
        return Err(ThreadmarkError::SearchSyntax {
            offset: 0,
            message: "Shorten the search to 4096 bytes.".into(),
        });
    }
    let mut p = Parser {
        input,
        rest: input.trim_start(),
        terms: vec![],
        case,
        fuzzy,
    };
    let expr = p.expression(0, 0)?;
    if !p.rest.is_empty() {
        return p.error("Unexpected closing parenthesis");
    }
    Ok(Some((expr, p.terms)))
}

struct Parser<'a> {
    input: &'a str,
    rest: &'a str,
    terms: Vec<Term>,
    case: bool,
    fuzzy: bool,
}

impl Parser<'_> {
    fn syntax(&self, message: &str) -> ThreadmarkError {
        ThreadmarkError::SearchSyntax {
            offset: self.input[..self.input.len() - self.rest.len()]
                .encode_utf16()
                .count(),
            message: message.into(),
        }
    }
    fn error<T>(&self, message: &str) -> Result<T> {
        Err(self.syntax(message))
    }
    fn take(&mut self, prefix: &str) -> bool {
        if let Some(rest) = self.rest.strip_prefix(prefix) {
            self.rest = rest.trim_start();
            true
        } else {
            false
        }
    }
    fn operator(&self, op: &str) -> bool {
        self.rest.strip_prefix(op).is_some_and(|r| {
            r.is_empty() || r.starts_with(char::is_whitespace) || r.starts_with(['(', ')'])
        })
    }
    fn expression(&mut self, min: u8, depth: u8) -> Result<Expr> {
        if depth > 32 || self.terms.len() >= 128 {
            return self.error("Simplify this expression");
        }
        let mut node = if self.take("(") {
            let group = self.expression(0, depth + 1)?;
            if !self.take(")") {
                return self.error("Add a closing parenthesis");
            }
            group
        } else if self.operator("NOT") {
            self.take("NOT");
            Expr::Not(Box::new(self.expression(3, depth + 1)?))
        } else {
            if self.operator("AND") || self.operator("OR") {
                return self.error("Expected a search term");
            }
            self.term()?
        };
        while !self.rest.is_empty() && !self.rest.starts_with(')') {
            let or = self.operator("OR");
            let precedence = if or { 1 } else { 2 };
            if precedence < min {
                break;
            }
            if or {
                self.take("OR");
            } else if self.operator("AND") {
                self.take("AND");
            }
            let rhs = Box::new(self.expression(precedence + 1, depth + 1)?);
            node = if or {
                Expr::Or(Box::new(node), rhs)
            } else {
                Expr::And(Box::new(node), rhs)
            };
        }
        Ok(node)
    }
    fn quoted(&mut self) -> Result<String> {
        let end = if self.rest.starts_with('"') {
            '"'
        } else {
            '”'
        };
        let mut chars = self.rest.chars();
        chars.next();
        let mut text = String::new();
        loop {
            match chars.next() {
                Some(c) if c == end => {
                    self.rest = chars.as_str();
                    return Ok(text);
                }
                Some('\\') => match chars.next() {
                    Some(c) if c == end || c == '\\' || c == '"' => text.push(c),
                    _ => {
                        self.rest = chars.as_str();
                        return self.error("Escape only quotes and backslashes");
                    }
                },
                Some(c) => text.push(c),
                None => return self.error("Close the quoted phrase"),
            }
        }
    }

    fn term(&mut self) -> Result<Expr> {
        // A quoted string followed immediately by a colon names a YAML key.
        let mut phrase = None;
        let field = if self.rest.starts_with(['"', '“']) {
            let key = self.quoted()?;
            if self.take(":") {
                if key.is_empty() {
                    return self.error("Enter a property name");
                }
                Some(key)
            } else {
                phrase = Some(key);
                None
            }
        } else if let Some((key, rest)) = self.rest.split_once(':').filter(|(key, _)| {
            key.chars()
                .all(|c| c.is_alphanumeric() || "_-.".contains(c))
        }) {
            if key.is_empty() {
                return self.error("Enter a property name before :");
            }
            self.rest = rest.trim_start();
            Some(key.to_owned())
        } else {
            None
        };
        if field.is_some() && ["AND", "OR", "NOT"].iter().any(|op| self.operator(op)) {
            return self.error("Enter a field value or quote the operator");
        }
        let quoted_value = field.is_some() && self.rest.starts_with(['"', '“']);
        let text = if let Some(value) = phrase {
            value
        } else if self.rest.starts_with(['"', '“']) {
            self.quoted()?
        } else {
            let n = self
                .rest
                .find(|c: char| c.is_whitespace() || "()~\"“”".contains(c))
                .unwrap_or(self.rest.len());
            let (word, rest) = self.rest.split_at(n);
            self.rest = rest;
            word.to_owned()
        };
        if text.is_empty() && !quoted_value {
            return self.error("Enter a word or field value");
        }
        let fuzzy = self.rest.starts_with('~');
        if fuzzy {
            if field.is_some() {
                return self.error("Remove ~ from the property value");
            }
            self.rest = &self.rest[1..];
        }
        if !self.rest.is_empty()
            && !self.rest.starts_with(char::is_whitespace)
            && !self.rest.starts_with(['(', ')'])
        {
            return self.error("Separate search terms with a space");
        }
        self.rest = self.rest.trim_start();
        let term = if let Some(key) = field {
            Term::Field(key, text.to_lowercase())
        } else {
            let pattern = RegexBuilder::new(&regex::escape(&text))
                .case_insensitive(!self.case)
                .build()
                .map_err(|e| self.syntax(&e.to_string()))?;
            Term::Text {
                literal: text,
                pattern,
                fuzzy: fuzzy || self.fuzzy,
            }
        };
        self.terms.push(term);
        Ok(Expr::Leaf(self.terms.len() - 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn singular_story_filters_respect_custom_fields() {
        let data = serde_json::json!({"characters": ["Ada Lee"], "places": ["Port"]});
        assert!(property(&data, "", "character", "ada lee"));
        assert!(property(&data, "", "place", "port"));
        let custom = serde_json::json!({"character": "Ben", "characters": ["Ada"]});
        assert!(property(&custom, "", "character", "ben"));
        assert!(!property(&custom, "", "character", "ada"));
    }

    #[test]
    fn precedence_grouping_and_implicit_and() {
        for (input, expected) in [
            ("a OR b AND NOT c", [true, true, false, false]),
            ("(a OR b) NOT c", [true, false, false, false]),
            ("a b OR c", [false, true, true, false]),
        ] {
            let (expr, _) = parse(input, false, false).unwrap().unwrap();
            let samples = [
                [true, false, false],
                [true, false, true],
                [false, true, true],
                [false, false, false],
            ];
            assert_eq!(
                samples.map(|values| expr.evaluate(&values, &mut vec![])),
                expected,
                "{input}"
            );
        }
        assert!(parse("  ", false, false).unwrap().is_none());
    }

    #[test]
    fn syntax_errors_point_into_original_utf16() {
        for (input, at) in [
            ("  🚪 AND tag: ", 14),
            ("door AND", 8),
            ("(door OR)", 8),
            ("door)", 4),
            ("(door", 5),
            ("tag:Car~", 7),
            ("“unclosed", 0),
            ("door~~", 5),
            ("tag: AND door", 5),
            (":Car", 0),
            ("door OR OR", 8),
            ("“door”extra", 6),
            ("~", 0),
            ("()", 1),
        ] {
            let Err(ThreadmarkError::SearchSyntax { offset, .. }) = parse(input, false, false)
            else {
                panic!("expected syntax error for {input}")
            };
            assert_eq!(offset, at, "{input}");
        }
    }
}
