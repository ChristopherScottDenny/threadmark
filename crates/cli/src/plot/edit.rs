use super::*;
fn fresh() -> String {
    uuid::Uuid::new_v4().to_string()
}
fn newline(text: &str) -> &'static str {
    if text.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}
fn emit(fields: &Yaml) -> ResultCli<String> {
    let mut text = String::new();
    YamlEmitter::new(&mut text)
        .dump(&fields.into())
        .map_err(fail)?;
    let yaml = text.strip_prefix("---\n").unwrap_or(&text);
    if &mapping(yaml)? != fields {
        return Err(fail("Cannot safely round-trip YAML"));
    }
    Ok(yaml.to_owned())
}
// Keep untouched block fields, including extension keys, comments and literal scalars.
// Verify the edited mapping before using it. Flow mappings need full serialization.
fn patch_fields(old: &str, fields: &Yaml, keys: &[&str]) -> ResultCli<String> {
    let prior = mapping(old)?;
    let mut text = old.replace("\r\n", "\n");
    for &key in keys {
        if prior.as_mapping_get(key) == fields.as_mapping_get(key) {
            continue;
        }
        let mut entry = saphyr::MappingOwned::new();
        entry.insert(
            Yaml::Value(Scalar::String(key.into())),
            fields
                .as_mapping_get(key)
                .ok_or_else(|| fail("Missing plot field"))?
                .clone(),
        );
        let replacement = emit(&Yaml::Mapping(entry))? + "\n";
        if prior.as_mapping_get(key).is_none() {
            if !text.ends_with('\n') {
                text.push('\n')
            }
            text.push_str(&replacement);
            continue;
        }
        let mut offset = 0;
        let mut start = None;
        for line in text.split_inclusive('\n') {
            if start.is_some() && !line.starts_with(char::is_whitespace) && !line.starts_with("- ")
            {
                break;
            }
            if line
                .strip_prefix(key)
                .is_some_and(|tail| tail.starts_with(':'))
            {
                start = Some(offset)
            }
            offset += line.len();
        }
        let Some(start) = start else {
            return emit(fields);
        };
        text.replace_range(start..offset, &replacement);
    }
    if mapping(&text).as_ref().ok() != Some(fields) {
        return emit(fields);
    }
    Ok(text.strip_suffix('\n').unwrap_or(&text).into())
}

fn replace_beat(files: &mut Files, beat: &Beat) -> ResultCli {
    let raw = &files[&beat.start.path][beat.start.range.clone()];
    let normalized = raw.replace("\r\n", "\n");
    let updated = if let Some(yaml) = normalized
        .strip_prefix("<!-- beat:\n")
        .and_then(|v| v.strip_suffix("-->"))
    {
        let text = patch_fields(yaml, &beat.fields, &["id", "label", "status", "details"])?;
        if text.contains("--") {
            return Err(fail("Avoid double hyphens in beat comments"));
        }
        format!("<!-- beat:\n{text}\n-->")
    } else {
        raw_beat(&beat.fields)?
    };
    splice(files, &beat.start, &updated)
}

fn raw_beat(fields: &Yaml) -> ResultCli<String> {
    let text = emit(fields)?;
    if text.contains("--") {
        return Err(fail("Avoid double hyphens in beat comments"));
    }
    Ok(format!("<!-- beat:\n{text}\n-->"))
}
fn chapter(order: &[String], name: &str) -> ResultCli<String> {
    order
        .iter()
        .find(|p| *p == name || p.strip_prefix("Chapters/") == Some(name))
        .cloned()
        .ok_or_else(|| fail(format!("Unknown chapter {name}")))
}
fn append(files: &mut Files, path: &str, raw: &str) -> ResultCli {
    let text = files.get_mut(path).ok_or_else(|| fail("Missing chapter"))?;
    let nl = newline(text);
    if !text.is_empty() {
        if !text.ends_with('\n') {
            text.push_str(nl)
        }
        if !text.ends_with(&format!("{nl}{nl}")) {
            text.push_str(nl)
        }
    }
    text.push_str(&raw.replace('\n', nl));
    text.push_str(nl);
    Ok(())
}
fn splice(files: &mut Files, loc: &Location, raw: &str) -> ResultCli {
    let text = files
        .get_mut(&loc.path)
        .ok_or_else(|| fail("Missing chapter"))?;
    text.replace_range(
        loc.range.clone(),
        &raw.replace("\r\n", "\n").replace('\n', newline(text)),
    );
    Ok(())
}
fn rewrite(files: &mut Files, t: &Thread) -> ResultCli {
    let text = files
        .get_mut(&t.path)
        .ok_or_else(|| fail("Missing thread"))?;
    let nl = newline(text);
    let yaml = patch_fields(
        &text[t.header.clone()],
        &t.fields,
        &["title", "color", "beats"],
    )?
    .replace('\n', nl);
    text.replace_range(t.header.clone(), &format!("{yaml}{nl}"));
    Ok(())
}
fn membership(
    files: &mut Files,
    t: &mut Thread,
    id: &str,
    milestone: Option<String>,
    unlink: bool,
) -> ResultCli {
    let entries = t
        .fields
        .as_mapping_get_mut("beats")
        .and_then(Yaml::as_sequence_mut)
        .ok_or_else(|| fail("Invalid thread"))?;
    let index = entries
        .iter()
        .position(|b| b.as_mapping_get("id").and_then(Yaml::as_str) == Some(id));
    if unlink {
        entries.remove(index.ok_or_else(|| fail("Beat is not linked"))?);
    } else {
        let mut link = index
            .map(|i| entries[i].clone())
            .unwrap_or_else(|| Yaml::Mapping(Default::default()));
        set(&mut link, "id", id)?;
        if let Some(m) = milestone {
            if !matches!(
                m.as_str(),
                "introduction" | "development" | "turning-point" | "climax" | "resolution"
            ) {
                return Err(fail("Unknown milestone"));
            }
            set(&mut link, "milestone", m)?;
        } else if let Some(map) = link.as_mapping_mut() {
            map.remove(&Yaml::Value(Scalar::String("milestone".into())));
        }
        if let Some(i) = index {
            entries[i] = link
        } else {
            entries.push(link)
        }
    }
    rewrite(files, t)
}
impl Beat {
    pub(super) fn reference(&self) -> String {
        self.fields
            .as_mapping_get("id")
            .and_then(Yaml::as_str)
            .map(str::to_owned)
            .unwrap_or_else(|| format!("{}:{}", self.start.path, self.start.line))
    }
    fn identify(&mut self) -> ResultCli<String> {
        if self.fields.as_mapping_get("id").is_none() {
            set(&mut self.fields, "id", fresh())?
        }
        identifier(&self.fields)
    }
}
fn edit_fields(
    fields: &mut Yaml,
    label: Option<String>,
    details: Option<String>,
    status: Option<String>,
) -> ResultCli {
    if let Some(s) = status {
        if !matches!(
            s.as_str(),
            "planned" | "in progress" | "written" | "revised" | "dropped"
        ) {
            return Err(fail("Unknown beat status"));
        }
        set(fields, "status", s)?;
    }
    if let Some(s) = label {
        set(fields, "label", s)?
    }
    if let Some(s) = details {
        set(fields, "details", s)?
    }
    string(fields, "label")?;
    Ok(())
}
impl Timeline {
    fn beat(&mut self, key: &str) -> ResultCli<&mut Beat> {
        self.beats
            .iter_mut()
            .find(|b| b.reference() == key)
            .ok_or_else(|| fail(format!("Unknown beat {key}")))
    }
    fn thread(&mut self, key: &str) -> ResultCli<&mut Thread> {
        self.threads
            .get_mut(key)
            .ok_or_else(|| fail(format!("Unknown thread {key}")))
    }
    pub(super) fn change(
        &mut self,
        action: Action,
        files: &mut Files,
        order: &[String],
    ) -> ResultCli<String> {
        match action {
            Action::List => unreachable!(),
            Action::NewThread { title, color } => {
                let id = fresh();
                let mut fields = Yaml::Mapping(Default::default());
                set(&mut fields, "id", &id)?;
                set(&mut fields, "title", title)?;
                set(&mut fields, "color", color)?;
                fields
                    .as_mapping_mut()
                    .ok_or_else(|| fail("Invalid mapping"))?
                    .insert(
                        Yaml::Value(Scalar::String("beats".into())),
                        Yaml::Sequence(vec![]),
                    );
                let path = format!("Plot Threads/{id}.md");
                if files.contains_key(&path) {
                    return Err(fail("Thread file exists"));
                }
                files.insert(path, format!("---\n{}\n---\n", emit(&fields)?));
                Ok(id)
            }
            Action::EditThread {
                thread,
                title,
                color,
            } => {
                let t = self.thread(&thread)?;
                if title.is_none() && color.is_none() {
                    return Err(fail("Supply --title or --color"));
                }
                if let Some(s) = title {
                    set(&mut t.fields, "title", s)?
                }
                if let Some(s) = color {
                    set(&mut t.fields, "color", s)?
                }
                rewrite(files, t)?;
                Ok(thread)
            }
            Action::RemoveThread { thread } => {
                files.remove(&self.thread(&thread)?.path);
                Ok(thread)
            }
            Action::NewBeat {
                chapter: name,
                label,
                details,
                status,
                thread,
                milestone,
                end,
            } => {
                let path = chapter(order, &name)?;
                let mut fields = Yaml::Mapping(Default::default());
                let id = fresh();
                set(&mut fields, "id", &id)?;
                edit_fields(&mut fields, Some(label), details, status)?;
                append(files, &path, &raw_beat(&fields)?)?;
                if let Some(end) = end {
                    append(
                        files,
                        &chapter(order, &end)?,
                        &format!("<!-- beat-end: {id} -->"),
                    )?;
                }
                if let Some(t) = thread {
                    membership(files, self.thread(&t)?, &id, milestone, false)?;
                }
                Ok(id)
            }
            Action::EditBeat {
                beat,
                label,
                details,
                status,
            } => {
                let b = self.beat(&beat)?;
                if label.is_none() && details.is_none() && status.is_none() {
                    return Err(fail("Supply --label, --details or --status"));
                }
                edit_fields(&mut b.fields, label, details, status)?;
                let id = b.identify()?;
                replace_beat(files, b)?;
                Ok(id)
            }
            Action::Link {
                thread,
                beat,
                milestone,
            } => {
                let b = self.beat(&beat)?;
                let id = b.identify()?;
                if id != beat {
                    replace_beat(files, b)?;
                }
                membership(files, self.thread(&thread)?, &id, milestone, false)?;
                Ok(id)
            }
            Action::Unlink { thread, beat } => {
                membership(files, self.thread(&thread)?, &beat, None, true)?;
                Ok(beat)
            }
            Action::RemoveBeat { beat } => {
                let b = self.beat(&beat)?;
                if let Some(end) = &b.end {
                    splice(files, end, "")?;
                }
                splice(files, &b.start, "")?;
                for t in self.threads.values_mut() {
                    if links(&t.fields)?
                        .iter()
                        .any(|m| m.as_mapping_get("id").and_then(Yaml::as_str) == Some(&beat))
                    {
                        membership(files, t, &beat, None, true)?;
                    }
                }
                Ok(beat)
            }
            Action::Move {
                beat,
                start,
                end,
                point,
            } => {
                if start.is_none() && end.is_none() && !point {
                    return Err(fail("Supply --start, --end or --point"));
                }
                let b = self.beat(&beat)?;
                let id = b.identify()?;
                let dest = start
                    .map(|s| chapter(order, &s))
                    .transpose()?
                    .unwrap_or_else(|| b.start.path.clone());
                let last = end.map(|e| chapter(order, &e)).transpose()?;
                if let Some(old) = &b.end {
                    if point || last.as_ref().is_some_and(|p| p != &old.path) {
                        splice(files, old, "")?;
                    }
                }
                if dest != b.start.path {
                    let raw = if id == beat {
                        files[&b.start.path][b.start.range.clone()].replace("\r\n", "\n")
                    } else {
                        raw_beat(&b.fields)?
                    };
                    splice(files, &b.start, "")?;
                    let text = files
                        .get_mut(&dest)
                        .ok_or_else(|| fail("Missing chapter"))?;
                    let (_, body, _) =
                        navigation_document(text.trim_start_matches('\u{feff}')).map_err(fail)?;
                    let offset = text.len() - body.len();
                    let scene = body
                        .trim_start()
                        .lines()
                        .next()
                        .filter(|l| l.starts_with("<!-- scene: ") && l.ends_with(" -->"));
                    let at =
                        scene.map_or(offset, |s| text.len() - body.trim_start().len() + s.len());
                    let nl = newline(text);
                    let prefix = if at > 0 && !text[..at].ends_with('\n') {
                        format!("{nl}{nl}")
                    } else {
                        String::new()
                    };
                    text.insert_str(at, &format!("{prefix}{}{nl}{nl}", raw.replace('\n', nl)));
                } else if id != beat {
                    replace_beat(files, b)?;
                }
                if let Some(path) = last {
                    if b.end.as_ref().is_none_or(|e| e.path != path) {
                        append(files, &path, &format!("<!-- beat-end: {id} -->"))?;
                    }
                }
                Ok(id)
            }
        }
    }
}
