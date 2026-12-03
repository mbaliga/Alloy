// Alloy Forge desktop shell (Tauri 2). The web app is the same `dist/` build as the browser and the phone apps, embedded in the binary and
// served from the app's own custom protocol (tauri://localhost, http(s)://tauri.localhost on Windows): no remote page, no telemetry.
// What the shell adds, and all of it:
//   - save_file: a native "Save as" dialog, then the bytes the page sent are written where the person chose;
//   - take_launch_files: the files the OS asked the app to open (double-click, "Open with", a second launch), read once, with a
//     fixed list of extensions and a size cap, and only paths that came from the OS command line or open event, never a path the page names;
//   - single instance (a second launch hands its files to the running window), window size and position remembered.
// The page reaches these through window.__TAURI__ in src/native.js; on the web none of this exists and the browser download path runs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Extensions the app opens from the OS (what `importFile` and the project loader read). 3MF is export-only in Forge.
const OPENABLE: [&str; 5] = ["step", "stp", "stl", "obj", "json"];
/// A launch file larger than this is ignored (the page cannot hold more in memory anyway).
const MAX_LAUNCH_BYTES: u64 = 512 * 1024 * 1024;

/// Paths the OS handed to the app that the page has not collected yet.
#[derive(Default)]
struct Launch(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
struct LaunchFile {
    name: String,
    bytes: Vec<u8>,
}

fn openable(p: &Path) -> bool {
    p.is_file()
        && p.extension()
            .and_then(|e| e.to_str())
            .map(|e| OPENABLE.contains(&e.to_ascii_lowercase().as_str()))
            .unwrap_or(false)
}

fn queue_paths<I: IntoIterator<Item = PathBuf>>(app: &AppHandle, paths: I) -> bool {
    let found: Vec<PathBuf> = paths.into_iter().filter(|p| openable(p)).collect();
    if found.is_empty() {
        return false;
    }
    app.state::<Launch>().0.lock().unwrap().extend(found);
    true
}

/// "Save as": the page sends the file as the raw request body and its name in the `x-file-name` header (percent-encoded).
/// Returns the chosen path, or null when the dialog was dismissed.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the file as raw bytes".into());
    };
    let raw = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_default();
    // the name is only a suggestion in the dialog, but keep it a bare file name
    let name = Path::new(&raw)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .unwrap_or("forge-file")
        .to_string();
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(ext) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    // blocking_save_file must not run on the main thread: async commands run on the async runtime, which is fine
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| format!("could not write {}: {}", path.display(), e))?;
    Ok(Some(path.display().to_string()))
}

/// The files the OS asked the app to open, read and handed over once.
#[tauri::command]
fn take_launch_files(launch: State<'_, Launch>) -> Vec<LaunchFile> {
    let paths: Vec<PathBuf> = std::mem::take(&mut *launch.0.lock().unwrap());
    paths
        .into_iter()
        .filter_map(|p| {
            let size = std::fs::metadata(&p).ok()?.len();
            if size > MAX_LAUNCH_BYTES {
                return None;
            }
            let bytes = std::fs::read(&p).ok()?;
            Some(LaunchFile { name: p.file_name()?.to_str()?.to_string(), bytes })
        })
        .collect()
}

fn main() {
    let app = tauri::Builder::default()
        // must be the first plugin: a second launch (including a double-clicked .step) is passed to the running app
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let cwd = PathBuf::from(cwd);
            let paths = args.into_iter().skip(1).map(|a| {
                let p = PathBuf::from(a);
                if p.is_absolute() { p } else { cwd.join(p) }
            });
            if queue_paths(app, paths) {
                let _ = app.emit("alloy://open-files", ());
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .manage(Launch::default())
        .invoke_handler(tauri::generate_handler![save_file, take_launch_files])
        .setup(|app| {
            // Windows and Linux: a file passed on the command line when the app starts
            queue_paths(app.handle(), std::env::args_os().skip(1).map(PathBuf::from));
            // Windows and Linux get no menu bar (a window from tauri.conf.json has none). macOS keeps the default application menu:
            // without it Cmd+C / Cmd+V / Cmd+Q do not work in the web view.
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Alloy Forge");

    app.run(|_app, _event| {
        // macOS delivers "open with" files as an event, also while the app is running
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &_event {
            let paths = urls.iter().filter_map(|u| u.to_file_path().ok());
            if queue_paths(_app, paths) {
                let _ = _app.emit("alloy://open-files", ());
            }
        }
    });
}
