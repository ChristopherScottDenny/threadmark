//! Model-independent chapter windows and reconciliation of flat NER spans.
use std::{collections::BTreeMap, ops::Range};

const MAX_WORDS: usize = 320;
const OVERLAP: usize = 64;
const MIN_WORDS: usize = 160;

pub(crate) struct Word {
    pub bytes: Range<usize>,
    pub pieces: usize,
}

// None means that even one word cannot fit alongside the label prompt.
pub(crate) fn windows(text: &str, words: &[Word], budget: usize) -> Option<Vec<Range<usize>>> {
    let mut ranges = Vec::new();
    let mut start = 0;
    while start < words.len() {
        let mut remaining = budget;
        let mut end = start;
        for word in words[start..].iter().take(MAX_WORDS) {
            if word.pieces > remaining {
                break;
            }
            remaining -= word.pieces;
            end += 1;
        }
        if end == start {
            return None;
        }
        if end < words.len() {
            let mut sentence = None;
            let mut paragraph = None;
            for i in (start + MIN_WORDS..=end).rev() {
                let prev = &words[i - 1].bytes;
                let gap = &text[prev.end..words[i].bytes.start];
                if gap.contains("\n\n") || gap.contains("\r\n\r\n") {
                    paragraph = Some(i);
                    break;
                }
                if sentence.is_none()
                    && !gap.is_empty()
                    && text[prev.clone()].ends_with(['.', '!', '?'])
                {
                    sentence = Some(i);
                }
            }
            end = paragraph.or(sentence).unwrap_or(end);
        }
        let left = if start == 0 {
            0
        } else {
            words[start].bytes.start
        };
        let right = if end == words.len() {
            text.len()
        } else {
            words[end - 1].bytes.end
        };
        ranges.push(left..right);
        if end == words.len() {
            break;
        }
        // Cap overlap for subword-heavy prose so every window advances.
        start = end - OVERLAP.min((end - start) / 2);
    }
    Some(ranges)
}

#[derive(Debug)]
pub(crate) struct Hit {
    pub bytes: Range<usize>,
    pub label: String,
    pub score: f32,
}

// Match GLiNER's flat span policy across window boundaries. Prefer the longer
// name on equal scores. Distinct occurrences of the same name remain separate.
pub(crate) fn merge(mut hits: Vec<Hit>) -> Vec<Hit> {
    hits.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| b.bytes.len().cmp(&a.bytes.len()))
    });
    let mut accepted = BTreeMap::<usize, Hit>::new();
    for hit in hits {
        if accepted
            .range(..hit.bytes.end)
            .next_back()
            .is_some_and(|(_, other)| other.bytes.end > hit.bytes.start)
        {
            continue;
        }
        accepted.insert(hit.bytes.start, hit);
    }
    accepted.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokens(text: &str) -> Vec<Word> {
        text.match_indices(|c: char| !c.is_whitespace())
            .map(|(i, c)| Word {
                bytes: i..i + c.len(),
                pieces: 1,
            })
            .collect()
    }

    #[test]
    fn preserves_unicode_and_word_coverage() {
        assert_eq!(windows("", &[], 512), Some(vec![]));
        let text = "  雨 é ".repeat(1000);
        let words = tokens(&text);
        let ranges = windows(&text, &words, 500).unwrap();
        assert_eq!(ranges.len(), 8);
        assert_eq!(ranges[0].start, 0);
        assert_eq!(ranges[1].start, words[256].bytes.start);
        assert_eq!(ranges.last().unwrap().end, text.len());
        for w in words {
            assert!(ranges
                .iter()
                .any(|r| r.start <= w.bytes.start && r.end >= w.bytes.end));
        }
        for r in ranges {
            assert!(tokens(&text[r]).len() <= 320);
        }
    }

    #[test]
    fn prefers_paragraph_then_sentence() {
        for gap in ["\n\n", "\r\n\r\n", " "] {
            let text = format!(
                "{}{gap}{}. {}",
                "a ".repeat(170),
                "b ".repeat(90),
                "c ".repeat(200)
            );
            let words = tokens(&text);
            let ranges = windows(&text, &words, 512).unwrap();
            let count = if gap == " " { 261 } else { 170 };
            assert_eq!(ranges[0].end, words[count - 1].bytes.end);
        }
    }

    #[test]
    fn overlap_keeps_names_across_a_hard_cut() {
        let text = format!("{}Kael Thorne walked home", "x ".repeat(319));
        let words: Vec<_> = text
            .match_indices(' ')
            .map(|(i, _)| i + 1)
            .chain(std::iter::once(text.len()))
            .scan(0, |start, end| {
                let bytes = *start..*start + text[*start..end].trim_end().len();
                *start = end;
                Some(Word { bytes, pieces: 1 })
            })
            .collect();
        let ranges = windows(&text, &words, 512).unwrap();
        assert!(text[ranges[0].clone()].ends_with("Kael"));
        assert!(text[ranges[1].clone()].contains("Kael Thorne"));
    }

    #[test]
    fn small_budgets_advance_or_fail() {
        let text = "a b c";
        let mut words = tokens(text);
        words[1].pieces = 4;
        assert!(windows(text, &words, 3).is_none());
        assert_eq!(windows(text, &words, 4), Some(vec![0..1, 2..3, 4..5]));
        assert_eq!(windows(text, &words, 6).unwrap().len(), 1);
    }

    #[test]
    fn reconciles_conflicts_without_losing_repeated_names() {
        let hit = |bytes, score, label: &str| Hit {
            bytes,
            score,
            label: label.into(),
        };
        let hits = merge(vec![
            hit(20..30, 0.8, "person"),
            hit(0..4, 0.9, "person"),
            hit(0..10, 0.9, "person"),
            hit(0..10, 0.7, "place"),
            hit(9..12, 0.6, "place"),
        ]);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].bytes, 0..10);
        assert_eq!(hits[0].label, "person");
        assert_eq!(hits[1].bytes, 20..30);
    }

    #[test]
    #[ignore = "release-mode timing on pre-tokenized input"]
    fn chapter_planning_performance() {
        use std::{hint::black_box, time::Instant};
        for n in [500, 5000, 50000] {
            let text = "x ".repeat(n);
            let words = tokens(&text);
            let now = Instant::now();
            for _ in 0..100 {
                black_box(windows(black_box(&text), &words, 500).unwrap());
            }
            let elapsed = now.elapsed() / 100;
            let count = windows(&text, &words, 500).unwrap().len();
            assert_eq!(count, 1 + (n - MAX_WORDS).div_ceil(MAX_WORDS - OVERLAP));
            eprintln!("{n} tokens: {count} windows, mean {elapsed:?}");
        }
    }
}
