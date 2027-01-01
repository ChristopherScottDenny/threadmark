use tauri::{Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub fn close_all<R: Runtime>(app: &tauri::AppHandle<R>) {
    for (label, window) in app.webview_windows() {
        if label.starts_with("timeline-") {
            let _ = window.destroy();
        }
    }
}

// Require a reachable piece of the title bar, including on displays left of the primary.
fn reachable((x, y, width): (i64, i64, i64), (left, top, w, h): (i64, i64, i64, i64)) -> bool {
    y + 16 >= top && y + 24 <= top + h && x + width >= left + 64 && x + 64 <= left + w
}

#[tauri::command]
pub async fn timeline_window<R: Runtime>(
    window: WebviewWindow<R>,
    session: String,
    action: String,
) -> Result<bool, String> {
    if window.label() != "main" || uuid::Uuid::parse_str(&session).is_err() {
        return Err("Invalid timeline session".into());
    }
    let app = window.app_handle();
    let label = format!("timeline-{session}");
    if action == "open" {
        close_all(app);
        WebviewWindowBuilder::new(app, label, WebviewUrl::default())
            .title("Story Timeline — Threadmark")
            .inner_size(1100., 600.)
            .min_inner_size(420., 240.)
            .disable_drag_drop_handler()
            .build()
            .map_err(|e| e.to_string())?;
        return Ok(true);
    }
    let Some(child) = app.get_webview_window(&label) else {
        return Ok(false);
    };
    if action == "check" {
        if child.is_minimized().unwrap_or(false) {
            return Ok(true);
        }
        if let (Ok(pos), Ok(size), Ok(monitors)) = (
            child.outer_position(),
            child.outer_size(),
            child.available_monitors(),
        ) {
            let bar = (pos.x.into(), pos.y.into(), size.width.into());
            if !monitors.is_empty()
                && !monitors.iter().any(|monitor| {
                    let p = monitor.position();
                    let s = monitor.size();
                    reachable(
                        bar,
                        (p.x.into(), p.y.into(), s.width.into(), s.height.into()),
                    )
                })
            {
                child.center().map_err(|e| e.to_string())?;
            }
        }
        return Ok(true);
    }
    if action != "close" {
        return Err("Unknown timeline action".into());
    }
    child.destroy().map_err(|e| e.to_string())?;
    Ok(false)
}

#[test]
fn disconnected_monitor_and_negative_coordinates() {
    let bar = (-1400, 40, 1000);
    assert!(reachable(bar, (-1600, 0, 1600, 900)));
    assert!(!reachable(bar, (0, 0, 1920, 1080)));
    assert!(!reachable((0, -900, 1000), (0, 0, 1920, 1080)));
}

#[test]
fn only_main_controls_the_matching_timeline() -> Result<(), Box<dyn std::error::Error>> {
    use tauri::test::{mock_builder, mock_context, noop_assets};
    let app = mock_builder().build(mock_context(noop_assets()))?;
    let main = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build()?;
    let id = uuid::Uuid::new_v4().to_string();
    let run = |window, session, action: &str| {
        tauri::async_runtime::block_on(timeline_window(window, session, action.into()))
    };
    assert!(run(main.clone(), id.clone(), "open")?);
    let child = app
        .get_webview_window(&format!("timeline-{id}"))
        .expect("detached");
    assert!(run(child, id.clone(), "open").is_err());
    assert!(!run(
        main.clone(),
        uuid::Uuid::new_v4().to_string(),
        "close"
    )?);
    assert!(run(main.clone(), id.clone(), "check")?);
    assert!(!run(main, id, "close")?);
    Ok(())
}
