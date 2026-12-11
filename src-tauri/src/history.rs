//! Local listening history (the data behind Wrapped).
//!
//! One SQLite file at `<config>/drift/history.db` with two tables:
//! - `songs`: each song's details, stored once.
//! - `plays`: one small row per listen that points at a song.
//!
//! Song details are a snapshot taken when the song was played, so stats keep
//! working after files are renamed, retagged or removed from the server.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

/// Bump when the schema changes and add a migration step in `migrate`.
const SCHEMA_VERSION: i64 = 1;

pub type SharedHistory = Mutex<Option<Connection>>;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayRecord {
    pub song_id: String,
    pub title: String,
    pub artist: Option<String>,
    pub artist_id: Option<String>,
    pub album: Option<String>,
    pub album_id: Option<String>,
    pub cover_art: Option<String>,
    pub genre: Option<String>,
    pub year: Option<i64>,
    pub duration_ms: i64,
    /// Unix seconds when the listen started.
    pub played_at: i64,
    /// Time actually heard; seeks and pauses are excluded.
    pub listened_ms: i64,
    /// True when the listen met the scrobble rule (half the song or 4 minutes).
    pub counted: bool,
    /// "playlist" | "album" | "search" | "queue" | "autoplay"
    pub source: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearSummary {
    pub year: i32,
    pub plays: i64,
    pub minutes: i64,
    pub songs: i64,
    pub artists: i64,
}

fn db_path() -> Result<PathBuf, String> {
    let dir = dirs::config_dir()
        .ok_or_else(|| "no config directory".to_string())?
        .join("drift");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("history.db"))
}

fn open() -> Result<Connection, String> {
    let conn = Connection::open(db_path()?).map_err(|e| e.to_string())?;
    // WAL keeps writes cheap and the file safe if drift is killed mid-write.
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
        .map_err(|e| e.to_string())?;
    migrate(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<(), String> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if version < 1 {
        conn.execute_batch(
            "BEGIN;
             CREATE TABLE IF NOT EXISTS songs (
                 id          INTEGER PRIMARY KEY,
                 subsonic_id TEXT NOT NULL UNIQUE,
                 title       TEXT NOT NULL,
                 artist      TEXT,
                 artist_id   TEXT,
                 album       TEXT,
                 album_id    TEXT,
                 cover_art   TEXT,
                 genre       TEXT,
                 year        INTEGER,
                 duration_ms INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS plays (
                 id          INTEGER PRIMARY KEY,
                 song        INTEGER NOT NULL REFERENCES songs(id),
                 played_at   INTEGER NOT NULL,
                 listened_ms INTEGER NOT NULL,
                 counted     INTEGER NOT NULL,
                 source      TEXT
             );
             CREATE INDEX IF NOT EXISTS plays_played_at ON plays(played_at);
             CREATE INDEX IF NOT EXISTS plays_song ON plays(song);
             PRAGMA user_version = 1;
             COMMIT;",
        )
        .map_err(|e| e.to_string())?;
    }
    debug_assert!(SCHEMA_VERSION == 1);
    Ok(())
}

fn with_conn<T>(
    state: &SharedHistory,
    f: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.lock().map_err(|_| "history lock poisoned".to_string())?;
    if guard.is_none() {
        *guard = Some(open()?);
    }
    f(guard.as_mut().expect("connection opened above"))
}

fn clean(s: &Option<String>) -> Option<&str> {
    s.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

pub fn record(state: &SharedHistory, play: &PlayRecord) -> Result<(), String> {
    if play.song_id.trim().is_empty() || play.listened_ms <= 0 {
        return Ok(());
    }
    with_conn(state, |conn| {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        // Refresh the snapshot so retagged songs show their newest details.
        tx.execute(
            "INSERT INTO songs (subsonic_id, title, artist, artist_id, album, album_id, cover_art, genre, year, duration_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(subsonic_id) DO UPDATE SET
                 title = excluded.title,
                 artist = COALESCE(excluded.artist, artist),
                 artist_id = COALESCE(excluded.artist_id, artist_id),
                 album = COALESCE(excluded.album, album),
                 album_id = COALESCE(excluded.album_id, album_id),
                 cover_art = COALESCE(excluded.cover_art, cover_art),
                 genre = COALESCE(excluded.genre, genre),
                 year = COALESCE(excluded.year, year),
                 duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE duration_ms END",
            params![
                play.song_id.trim(),
                play.title.trim(),
                clean(&play.artist),
                clean(&play.artist_id),
                clean(&play.album),
                clean(&play.album_id),
                clean(&play.cover_art),
                clean(&play.genre),
                play.year,
                play.duration_ms.max(0),
            ],
        )
        .map_err(|e| e.to_string())?;
        let song: i64 = tx
            .query_row(
                "SELECT id FROM songs WHERE subsonic_id = ?1",
                [play.song_id.trim()],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        // A flushed "pending" play can arrive twice (app restart); keep one.
        let duplicate: Option<i64> = tx
            .query_row(
                "SELECT id FROM plays WHERE song = ?1 AND played_at = ?2",
                params![song, play.played_at],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        match duplicate {
            Some(id) => tx.execute(
                "UPDATE plays SET listened_ms = MAX(listened_ms, ?2), counted = MAX(counted, ?3) WHERE id = ?1",
                params![id, play.listened_ms, play.counted as i64],
            ),
            None => tx.execute(
                "INSERT INTO plays (song, played_at, listened_ms, counted, source) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![song, play.played_at, play.listened_ms, play.counted as i64, clean(&play.source)],
            ),
        }
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())
    })
}

/// Totals for one calendar year in local time. Groundwork for Wrapped.
pub fn year_summary(state: &SharedHistory, year: i32) -> Result<YearSummary, String> {
    with_conn(state, |conn| {
        conn.query_row(
            "SELECT COUNT(*) FILTER (WHERE p.counted = 1),
                    COALESCE(SUM(p.listened_ms), 0) / 60000,
                    COUNT(DISTINCT p.song),
                    COUNT(DISTINCT s.artist)
             FROM plays p JOIN songs s ON s.id = p.song
             WHERE strftime('%Y', p.played_at, 'unixepoch', 'localtime') = ?1",
            [year.to_string()],
            |r| {
                Ok(YearSummary {
                    year,
                    plays: r.get(0)?,
                    minutes: r.get(1)?,
                    songs: r.get(2)?,
                    artists: r.get(3)?,
                })
            },
        )
        .map_err(|e| e.to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory_db() -> SharedHistory {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        Mutex::new(Some(conn))
    }

    fn play(song: &str, at: i64, listened: i64, counted: bool) -> PlayRecord {
        PlayRecord {
            song_id: song.into(),
            title: format!("Song {song}"),
            artist: Some("Artist".into()),
            artist_id: None,
            album: Some("Album".into()),
            album_id: None,
            cover_art: None,
            genre: Some("Pop".into()),
            year: Some(2026),
            duration_ms: 200_000,
            played_at: at,
            listened_ms: listened,
            counted,
            source: Some("playlist".into()),
        }
    }

    #[test]
    fn records_and_summarises() {
        let db = memory_db();
        // 2027-03-01 midday UTC; far enough from New Year that timezones don't matter.
        let t = 1_803_902_400;
        record(&db, &play("a", t, 200_000, true)).unwrap();
        record(&db, &play("a", t + 300, 120_000, true)).unwrap();
        record(&db, &play("b", t + 600, 15_000, false)).unwrap();
        // Same listen flushed twice after a restart must not double count.
        record(&db, &play("b", t + 600, 20_000, false)).unwrap();
        // Different year is excluded.
        record(&db, &play("c", t - 31_536_000, 200_000, true)).unwrap();

        let s = year_summary(&db, 2027).unwrap();
        assert_eq!(s.plays, 2, "only counted listens are plays");
        assert_eq!(s.minutes, (200_000 + 120_000 + 20_000) / 60_000);
        assert_eq!(s.songs, 2);
        assert_eq!(s.artists, 1);

        let guard = db.lock().unwrap();
        let conn = guard.as_ref().unwrap();
        let songs: i64 = conn.query_row("SELECT COUNT(*) FROM songs", [], |r| r.get(0)).unwrap();
        let plays: i64 = conn.query_row("SELECT COUNT(*) FROM plays", [], |r| r.get(0)).unwrap();
        assert_eq!((songs, plays), (3, 4), "song details stored once per song");
    }
}
