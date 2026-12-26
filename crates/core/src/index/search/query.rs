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
    let field = &data[if key == "tag" { "tags" } else { key }];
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

pub(super) fn parse(input: &str, case: bool, fuzzy: bool) -> Result<(Expr, Vec<Term>)> {
    if input.len() > 4096 {
        return Err(ThreadmarkError::Parse(
            "Shorten the search to 4096 bytes.".into(),
        ));
    }
    let mut p = Parser {
        rest: input.trim(),
        terms: vec![],
        case,
        fuzzy,
    };
    let expr = p.expression(0, 0)?;
    if !p.rest.is_empty() {
        return p.error("Unexpected closing parenthesis");
    }
    Ok((expr, p.terms))
}

struct Parser<'a> {
    rest: &'a str,
    terms: Vec<Term>,
    case: bool,
    fuzzy: bool,
}

impl Parser<'_> {
    fn error<T>(&self, message: &str) -> Result<T> {
        Err(ThreadmarkError::Parse(format!(
            "{message} near {}",
            if self.rest.is_empty() {
                "end of query"
            } else {
                self.rest
            }
        )))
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
            r.is_empty() || r.starts_with(char::is_whitespace) || r.starts_with('(')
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
    fn term(&mut self) -> Result<Expr> {
        let field = self.rest.split_once(':').and_then(|(key, _)| {
            (!key.is_empty()
                && key
                    .chars()
                    .all(|c| c.is_alphanumeric() || "_-.".contains(c)))
            .then(|| key.to_owned())
        });
        if let Some(key) = &field {
            self.take(&format!("{key}:"));
        }
        let mut text = String::new();
        let mut fuzzy = false;
        if self.rest.starts_with(['"', '“']) {
            let end = if self.rest.starts_with('"') {
                '"'
            } else {
                '”'
            };
            let mut chars = self.rest.chars();
            chars.next();
            loop {
                match chars.next() {
                    Some(c) if c == end => break,
                    Some('\\') => {
                        if let Some(c) = chars.next() {
                            text.push(c)
                        }
                    }
                    Some(c) => text.push(c),
                    None => return self.error("Close the quoted phrase"),
                }
            }
            self.rest = chars.as_str();
            if self.rest.starts_with('~') {
                fuzzy = true;
                self.rest = &self.rest[1..];
            }
            self.rest = self.rest.trim_start();
        } else {
            let n = self
                .rest
                .find(|c: char| c.is_whitespace() || "()".contains(c))
                .unwrap_or(self.rest.len());
            let word = &self.rest[..n];
            fuzzy = word.ends_with('~');
            text.push_str(word.strip_suffix('~').unwrap_or(word));
            self.rest = self.rest[n..].trim_start();
        }
        if text.is_empty() {
            return self.error("Enter a word or field value");
        }
        let term = if let Some(key) = field {
            if fuzzy {
                return self.error("Remove ~ from the property value");
            }
            Term::Field(key, text.to_lowercase())
        } else {
            let pattern = RegexBuilder::new(&regex::escape(&text))
                .case_insensitive(!self.case)
                .build()
                .map_err(|e| ThreadmarkError::Parse(e.to_string()))?;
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
