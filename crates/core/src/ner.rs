//! Optional GLiNER inference adapter.
//!
//! Model and tokenizer files are supplied by the caller; Threadmark does not
//! download or bundle either asset.

use crate::chunk::{self, Hit, Word};
use crate::{
    entity::{Entity, EntityKind},
    error::{Result, ThreadmarkError},
    extractor::{EntityExtractor, EntitySpan},
    settings::EntityExtractionSettings,
};
use gliner::model::{input::text::TextInput, params::Parameters, pipeline::span::SpanMode, GLiNER};
use gliner::text::{
    splitter::{RegexSplitter, Splitter},
    tokenizer::{HFTokenizer, Tokenizer},
};
use orp::params::RuntimeParameters;
use std::{env, path::Path};

/// A detected entity in the original input.
#[derive(Clone, Debug, PartialEq)]
pub struct EntityMention {
    /// Input index, always zero for single-chapter extraction.
    pub sequence: usize,
    /// Exact text of the mention.
    pub text: String,
    /// Raw model label.
    pub label: String,
    /// Model probability for this mention.
    pub confidence: f32,
}

/// Span-mode GLiNER model loaded from caller-provided ONNX and tokenizer files.
pub struct GlinerNer {
    model: GLiNER<SpanMode>,
    tokenizer: HFTokenizer,
    splitter: RegexSplitter,
    threshold: f32,
    labels: Vec<String>,
}

impl GlinerNer {
    /// Loads an ONNX model and its matching `tokenizer.json`.
    pub fn load(tokenizer: impl AsRef<Path>, model: impl AsRef<Path>) -> Result<Self> {
        Self::build(
            tokenizer.as_ref(),
            model.as_ref(),
            &EntityExtractionSettings::default(),
        )
    }

    fn build(tokenizer: &Path, model: &Path, settings: &EntityExtractionSettings) -> Result<Self> {
        let encoder = HFTokenizer::from_file(tokenizer).map_err(ner_error)?;
        let tokenizer = tokenizer.to_string_lossy();
        let model = model.to_string_lossy();
        let model = GLiNER::<SpanMode>::new(
            Parameters::default().with_threshold(settings.minimum_confidence),
            RuntimeParameters::default(),
            tokenizer.as_ref(),
            model.as_ref(),
        )
        .map_err(ner_error)?;
        Ok(Self {
            model,
            tokenizer: encoder,
            splitter: RegexSplitter::default(),
            threshold: settings.minimum_confidence,
            labels: settings.labels.clone(),
        })
    }

    /// Finds spans for the requested zero-shot entity labels across a chapter.
    pub fn extract(&self, text: &str, labels: &[String]) -> Result<Vec<EntityMention>> {
        Ok(self
            .hits(text, labels, self.threshold)?
            .into_iter()
            .map(|hit| EntityMention {
                sequence: 0,
                text: text[hit.bytes].to_owned(),
                label: hit.label,
                confidence: hit.score,
            })
            .collect())
    }

    fn hits(&self, text: &str, labels: &[String], threshold: f32) -> Result<Vec<Hit>> {
        let labels: Vec<_> = labels.iter().map(String::as_str).collect();
        // gline-rs encodes each prompt word separately, plus start/end tokens.
        let cost = |word: &str| {
            self.tokenizer
                .encode(word)
                .map(|ids| ids.len())
                .map_err(ner_error)
        };
        let mut prompt = 2 + cost("<<SEP>>")?;
        let marker = cost("<<ENT>>")?;
        for label in &labels {
            prompt += marker + cost(label)?;
        }
        let mut words = Vec::new();
        let mut costs = std::collections::HashMap::new();
        for token in self.splitter.split(text, None).map_err(ner_error)? {
            let bytes = token.start()..token.end();
            let word = &text[bytes.clone()];
            let pieces = match costs.get(word) {
                Some(&n) => n,
                None => {
                    let n = cost(word)?;
                    costs.insert(word, n);
                    n
                }
            };
            words.push(Word { bytes, pieces });
        }
        let ranges =
            chunk::windows(text, &words, 512usize.saturating_sub(prompt)).ok_or_else(|| {
                ner_error("GLiNER labels and a single word exceed the 512-token input budget")
            })?;
        let mut hits = Vec::new();
        for range in ranges {
            let part = &text[range.clone()];
            let input = TextInput::from_str(&[part], &labels).map_err(ner_error)?;
            let output = self.model.inference(input).map_err(ner_error)?;
            for span in output.spans.into_iter().flatten() {
                if span.probability() < threshold {
                    continue;
                }
                let (a, b) = span.offsets();
                if part.get(a..b) != Some(span.text()) {
                    return Err(ner_error("invalid GLiNER span offsets"));
                }
                hits.push(Hit {
                    bytes: range.start + a..range.start + b,
                    label: span.class().to_owned(),
                    score: span.probability(),
                });
            }
        }
        Ok(chunk::merge(hits))
    }
}

impl GlinerNer {
    /// Loads the model and settings, including the configured confidence threshold.
    pub fn from_settings(settings: &EntityExtractionSettings) -> Result<Self> {
        if env::var_os("ORT_DYLIB_PATH").is_none() {
            if let Some(path) = &settings.ort_library_path {
                env::set_var("ORT_DYLIB_PATH", path);
            }
        }
        let tokenizer = settings.tokenizer_path.as_deref().ok_or_else(|| {
            ThreadmarkError::Ner("entity_extraction.tokenizer_path is required".into())
        })?;
        let model = settings.model_path.as_deref().ok_or_else(|| {
            ThreadmarkError::Ner("entity_extraction.model_path is required".into())
        })?;
        Self::build(tokenizer, model, settings)
    }
}

impl EntityExtractor for GlinerNer {
    fn extract(&self, text: &str, _entities: &[Entity]) -> Result<Vec<EntitySpan>> {
        self.extract_with_labels(text, &self.labels, self.threshold)
    }
}

impl GlinerNer {
    /// Extracts chapter-relative spans. The threshold can raise the model’s configured minimum.
    pub fn extract_with_labels(
        &self,
        text: &str,
        labels: &[String],
        threshold: f32,
    ) -> Result<Vec<EntitySpan>> {
        Ok(self
            .hits(text, labels, threshold)?
            .into_iter()
            .map(|hit| EntitySpan {
                text: text[hit.bytes.clone()].to_owned(),
                entity_type: kind_for_label(&hit.label),
                byte_start: hit.bytes.start,
                byte_end: hit.bytes.end,
                confidence: Some(hit.score),
            })
            .collect())
    }
}

fn kind_for_label(label: &str) -> EntityKind {
    match label.to_ascii_lowercase().as_str() {
        "person" | "character" => EntityKind::Person,
        "place" | "location" => EntityKind::Place,
        "organization" | "organisation" | "group" | "faction" => EntityKind::Organization,
        "event" => EntityKind::Event,
        "object" | "item" => EntityKind::Object,
        "concept" | "theme" => EntityKind::Concept,
        _ => EntityKind::Unknown,
    }
}

fn ner_error(error: impl std::fmt::Display) -> ThreadmarkError {
    ThreadmarkError::Ner(error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    #[ignore = "requires local GLiNER Small v2.1 model and ONNX Runtime"]
    fn chapter_inference_performance() -> Result<()> {
        let mut settings = crate::settings::Settings::load_default()?.entity_extraction;
        settings.minimum_confidence = 0.35;
        let labels = vec!["person".to_owned(), "location".to_owned()];
        eprintln!("Loading GLiNER");
        let model = GlinerNer::from_settings(&settings)?;
        eprintln!("Warming up GLiNER");
        model.extract("Alice visited Paris.", &labels)?;
        for paragraphs in [5, 60, 240] {
            let mut text = "Alice lives in London.\n\n".to_owned();
            text.push_str(
                &"The rain fell softly on the empty streets as the evening light faded.\r\n\r\n"
                    .repeat(paragraphs),
            );
            let tail = text.len();
            text.push_str("James Smith traveled to New York City.");
            let mut samples = Vec::new();
            for _ in 0..3 {
                let now = Instant::now();
                let spans = model.extract_with_labels(&text, &labels, 0.35)?;
                samples.push(now.elapsed());
                assert!(spans.iter().any(|s| s.byte_start >= tail), "{spans:?}");
                assert!(spans.iter().any(|s| s.byte_start < 20));
                assert!(spans.windows(2).all(|p| p[0].byte_end <= p[1].byte_start));
                for s in spans {
                    assert_eq!(text[s.byte_start..s.byte_end], s.text);
                }
            }
            samples.sort();
            let words = text.split_whitespace().count();
            eprintln!(
                "{words} words: median {:?}, {:.0} words/s",
                samples[1],
                words as f64 / samples[1].as_secs_f64()
            );
        }
        Ok(())
    }
}
