//! Downloaded songs for offline playback.
//!
//! Files live in `<config>/drift/offline/`: one audio file per song, cover art under
//! `covers/`, and `index.json` describing what is there. The UI streams bytes in with
//! raw IPC chunks (`offline_chunk`) so a 50 MB FLAC never has to be base64 encoded,
//! and reads them back the same way (`offline_read`) to play from a blob URL.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineEntry {
    pub id: String,
    /// The Subsonic song object as the UI had it when downloading.
    pub song: Value,
    pub file: String,
    pub size: u64,
    pub downloaded_at: i64,
    #[serde(default)]
    pub cover_key: Option<String>,
}

pub type SharedOffline = Mutex<Option<BTreeMap<String, OfflineEntry>>>;

const ID_HEADER: &str = "x-drift-id";

/// Server ids are alphanumeric in practice; anything else is folded so a hostile id
/// can never escape the offline directory.
fn safe_name(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .take(128)
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if cleaned.is_empty() {
        return Err("Missing id".to_string());
    }
    Ok(cleaned)
}

fn safe_ext(raw: &str) -> String {
    let ext: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect::<String>()
        .to_lowercase();
    if ext.is_empty() {
        "bin".to_string()
    } else {
        ext
    }
}

fn root_dir() -> Result<PathBuf, String> {
    let dir = dirs::config_dir()
        .ok_or_else(|| "Could not resolve config directory".to_string())?
        .join("drift")
        .join("offline");
    fs::create_dir_all(dir.join("covers")).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn index_path() -> Result<PathBuf, String> {
    Ok(root_dir()?.join("index.json"))
}

fn part_path(id: &str) -> Result<PathBuf, String> {
    Ok(root_dir()?.join(format!("{}.part", safe_name(id)?)))
}

fn cover_path(key: &str) -> Result<PathBuf, String> {
    Ok(root_dir()?.join("covers").join(safe_name(key)?))
}

fn with_index<T>(
    state: &SharedOffline,
    f: impl FnOnce(&mut BTreeMap<String, OfflineEntry>) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.lock().map_err(|_| "Offline index is unavailable".to_string())?;
    if guard.is_none() {
        let path = index_path()?;
        let map = if path.exists() {
            let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            serde_json::from_str(&raw).unwrap_or_default()
        } else {
            BTreeMap::new()
        };
        *guard = Some(map);
    }
    f(guard.as_mut().expect("index loaded above"))
}

fn save_index(map: &BTreeMap<String, OfflineEntry>) -> Result<(), String> {
    let path = index_path()?;
    let tmp = path.with_extension("json.tmp");
    let raw = serde_json::to_string(map).map_err(|e| e.to_string())?;
    fs::write(&tmp, raw).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

fn header_id(request: &Request<'_>) -> Result<String, String> {
    request
        .headers()
        .get(ID_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .ok_or_else(|| format!("Missing {ID_HEADER} header"))
}

fn raw_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        _ => Err("Expected a binary body".to_string()),
    }
}

pub fn list(state: &SharedOffline) -> Result<Vec<OfflineEntry>, String> {
    with_index(state, |map| Ok(map.values().cloned().collect()))
}

/// Starts (or restarts) a download by truncating its partial file.
pub fn begin(id: &str) -> Result<(), String> {
    fs::write(part_path(id)?, []).map_err(|e| e.to_string())
}

pub fn chunk(request: &Request<'_>) -> Result<(), String> {
    let id = header_id(request)?;
    let bytes = raw_body(request)?;
    let mut file = OpenOptions::new()
        .append(true)
        .open(part_path(&id)?)
        .map_err(|e| format!("Download was not started: {e}"))?;
    file.write_all(bytes).map_err(|e| e.to_string())
}

pub fn abort(id: &str) -> Result<(), String> {
    let path = part_path(id)?;
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn finish(
    state: &SharedOffline,
    id: &str,
    song: Value,
    ext: &str,
    cover_key: Option<String>,
) -> Result<OfflineEntry, String> {
    let name = safe_name(id)?;
    let file = format!("{name}.{}", safe_ext(ext));
    let dest = root_dir()?.join(&file);
    let part = part_path(id)?;
    let size = fs::metadata(&part).map_err(|e| e.to_string())?.len();
    if size == 0 {
        let _ = fs::remove_file(&part);
        return Err("The server sent an empty file".to_string());
    }
    fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    let entry = OfflineEntry {
        id: id.to_string(),
        song,
        file,
        size,
        downloaded_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0),
        cover_key: cover_key.map(|k| safe_name(&k)).transpose()?,
    };
    with_index(state, |map| {
        // A re-download under a different extension leaves the old file behind otherwise.
        if let Some(old) = map.get(id) {
            if old.file != entry.file {
                let _ = fs::remove_file(root_dir()?.join(&old.file));
            }
        }
        map.insert(id.to_string(), entry.clone());
        save_index(map)
    })?;
    Ok(entry)
}

pub fn save_cover(request: &Request<'_>) -> Result<(), String> {
    let key = header_id(request)?;
    fs::write(cover_path(&key)?, raw_body(request)?).map_err(|e| e.to_string())
}

pub fn remove(state: &SharedOffline, ids: &[String]) -> Result<(), String> {
    with_index(state, |map| {
        let root = root_dir()?;
        for id in ids {
            if let Some(entry) = map.remove(id) {
                let _ = fs::remove_file(root.join(&entry.file));
            }
        }
        // Drop covers no remaining song points at.
        let used: std::collections::HashSet<String> =
            map.values().filter_map(|e| e.cover_key.clone()).collect();
        if let Ok(read) = fs::read_dir(root.join("covers")) {
            for item in read.flatten() {
                let name = item.file_name().to_string_lossy().to_string();
                if !used.contains(&name) {
                    let _ = fs::remove_file(item.path());
                }
            }
        }
        save_index(map)
    })
}

pub fn read(state: &SharedOffline, id: &str) -> Result<Response, String> {
    let file = with_index(state, |map| {
        map.get(id)
            .map(|e| e.file.clone())
            .ok_or_else(|| "Song is not downloaded".to_string())
    })?;
    let bytes = fs::read(root_dir()?.join(file)).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

pub fn cover(key: &str) -> Result<Response, String> {
    let bytes = fs::read(cover_path(key)?).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}
