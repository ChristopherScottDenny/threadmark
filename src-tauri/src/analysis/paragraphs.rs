use super::*;

#[derive(serde::Serialize)]
pub(crate) struct ParagraphAnalysis {
    paragraphs: Vec<Vec<Mention>>,
    gliner: bool,
    warning: Option<String>,
}

#[derive(serde::Serialize)]
struct Mention {
    text: String,
    name: String,
    kind: EntityKind,
    known: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    candidates: Vec<String>,
    confidence: Option<f32>,
    start: usize,
    end: usize,
}

fn mentions(text: &str, hits: Vec<(EntitySpan, &[&Entity])>) -> Vec<Mention> {
    // Resolved spans are ordered and disjoint. Count each UTF-16 prefix only once.
    let (mut byte, mut offset) = (0, 0);
    hits.into_iter()
        .map(|(hit, matches)| {
            let entity = unique(matches);
            let start = offset + text[byte..hit.byte_start].encode_utf16().count();
            byte = hit.byte_end;
            offset = start + text[hit.byte_start..byte].encode_utf16().count();
            Mention {
                name: entity.map_or_else(|| hit.text.clone(), |e| e.display_name.clone()),
                kind: entity.map_or(hit.entity_type, |e| e.kind),
                known: entity.is_some(),
                candidates: if matches.len() > 1 {
                    matches.iter().map(|e| e.display_name.clone()).collect()
                } else {
                    Vec::new()
                },
                text: hit.text,
                confidence: hit.confidence,
                start,
                end: offset,
            }
        })
        .collect()
}

#[tauri::command]
pub(crate) async fn analyze_paragraphs<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, VaultState>,
    engine: tauri::State<'_, Engine>,
    index: usize,
    paragraphs: Vec<String>,
) -> Result<ParagraphAnalysis, String> {
    let paths = Paths::new(&app)?;
    let engine = engine.inner().clone();
    let entities = chapter_catalog(&state, index)?;
    tauri::async_runtime::spawn_blocking(move || {
        let config = settings_path(&app).and_then(|p| preferences::read(&p).map(|(_, s)| s));
        let paragraphs: Vec<_> = paragraphs.iter().map(String::as_str).collect();
        let dictionary = DictionaryExtractor
            .extract_paragraphs(&paragraphs, &entities)
            .map_err(|e| e.to_string())?;
        let (predictions, warning) = match predict(&paths, &engine, &paragraphs, &entities, config)
        {
            Ok(batch) => (batch, None),
            Err(error) => (None, Some(error)),
        };
        let gliner = predictions.is_some();
        let mut predictions = predictions.unwrap_or_default().into_iter();
        let names = lookup(&entities);
        let paragraphs = paragraphs
            .iter()
            .zip(dictionary)
            .map(|(text, hits)| {
                mentions(
                    text,
                    resolve(&names, hits, predictions.next().unwrap_or_default()),
                )
            })
            .collect();
        Ok(ParagraphAnalysis {
            paragraphs,
            gliner,
            warning,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_alias_offers_distinct_choices() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().join("StoryBible/Characters");
        fs::create_dir_all(&dir)?;
        for name in ["Alex Smith", "Alex White"] {
            fs::write(
                dir.join(format!("{name}.md")),
                "---\naliases: [Alex, Alex]\n---\n",
            )?;
        }
        let entities = catalog(&crate::read_vault(tmp.path())?.files);
        let names = lookup(&entities);
        let hits = DictionaryExtractor.extract("Alex", &entities)?;
        let row = mentions("Alex", resolve(&names, hits, vec![]));
        assert_eq!(row.len(), 1);
        assert!(!row[0].known);
        assert_eq!(row[0].candidates, ["Alex Smith", "Alex White"]);
        Ok(())
    }

    #[test]
    fn resolves_alias_and_preserves_model_confidence() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let dir = tmp.path().join("StoryBible/Characters");
        fs::create_dir_all(&dir)?;
        fs::write(
            dir.join("ada.md"),
            "---\ntitle: Ada Lovelace\naliases: [Countess]\n---\n",
        )?;
        let entities = catalog(&crate::read_vault(tmp.path())?.files);
        let text = "Paris 🌊 Countess";
        let prediction = EntitySpan {
            text: "Paris".into(),
            entity_type: EntityKind::Place,
            byte_start: 0,
            byte_end: 5,
            confidence: Some(0.95),
        };
        let names = lookup(&entities);
        let hits = resolve(
            &names,
            DictionaryExtractor.extract(text, &entities)?,
            vec![prediction],
        );
        let row = mentions(text, hits);
        assert_eq!(row.len(), 2);
        assert_eq!(row[0].confidence, Some(0.95));
        assert!(!row[0].known);
        assert_eq!(row[1].name, "Ada Lovelace");
        assert_eq!(row[1].text, "Countess");
        assert!(row[1].known);
        assert_eq!((row[1].start, row[1].end), (9, 17));
        Ok(())
    }
}
