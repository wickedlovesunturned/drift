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

// ---------------------------------------------------------------------------
// Wrapped
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RankedArtist {
    pub name: String,
    /// Subsonic id of the artist's most-heard song (for the Wrapped soundtrack).
    pub song_id: Option<String>,
    pub minutes: i64,
    pub plays: i64,
    pub cover_art: Option<String>,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RankedSong {
    pub song_id: String,
    pub title: String,
    pub artist: Option<String>,
    pub minutes: i64,
    pub plays: i64,
    pub cover_art: Option<String>,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RankedGenre {
    pub name: String,
    pub minutes: i64,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DayStat {
    /// YYYY-MM-DD, local time.
    pub date: String,
    pub minutes: i64,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    pub days: i64,
    pub start: String,
    pub end: String,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OnRepeat {
    pub song_id: String,
    pub title: String,
    pub artist: Option<String>,
    pub cover_art: Option<String>,
    pub plays: i64,
    pub date: String,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WrappedStats {
    pub year: i32,
    pub minutes: i64,
    pub plays: i64,
    pub songs: i64,
    pub artists: i64,
    pub days_listened: i64,
    pub days_in_year: i64,
    /// Minutes per day of the year, index 0 = January 1.
    pub minutes_by_day: Vec<i64>,
    /// Minutes per weekday, index 0 = Sunday.
    pub weekdays: Vec<i64>,
    /// Minutes per hour of day, 0-23.
    pub hours: Vec<i64>,
    /// Minutes per month, index 0 = January.
    pub months: Vec<i64>,
    pub top_artists: Vec<RankedArtist>,
    pub top_songs: Vec<RankedSong>,
    pub top_genres: Vec<RankedGenre>,
    /// Release year at the middle of your listening time (weighted median).
    pub median_release_year: Option<i64>,
    /// Release year you spent the most time in.
    pub peak_release_year: Option<i64>,
    pub longest_streak: Option<Streak>,
    pub biggest_day: Option<DayStat>,
    pub on_repeat: Option<OnRepeat>,
    /// Artists whose first-ever play in drift happened this year.
    pub new_artists: i64,
    pub autoplay_minutes: i64,
}

fn ms_to_min(ms: i64) -> i64 {
    (ms + 30_000) / 60_000
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

/// Every stat the Wrapped slides need for one calendar year (local time).
pub fn wrapped(state: &SharedHistory, year: i32) -> Result<WrappedStats, String> {
    use std::collections::HashMap;

    with_conn(state, |conn| {
        let err = |e: rusqlite::Error| e.to_string();
        // Local-midnight bounds as unix seconds, so the year index can be used.
        let (start, end): (i64, i64) = conn
            .query_row(
                "SELECT CAST(strftime('%s', ?1 || '-01-01 00:00:00', 'utc') AS INTEGER),
                        CAST(strftime('%s', ?2 || '-01-01 00:00:00', 'utc') AS INTEGER)",
                params![format!("{year:04}"), format!("{:04}", year + 1)],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(err)?;

        let days_in_year = if is_leap(year) { 366 } else { 365 };
        let mut out = WrappedStats {
            year,
            days_in_year,
            minutes_by_day: vec![0; days_in_year as usize],
            weekdays: vec![0; 7],
            hours: vec![0; 24],
            months: vec![0; 12],
            ..Default::default()
        };

        struct SongAgg {
            subsonic_id: String,
            title: String,
            artist: Option<String>,
            cover: Option<String>,
            ms: i64,
            plays: i64,
        }
        #[derive(Default)]
        struct ArtistAgg {
            ms: i64,
            plays: i64,
            // Cover of the artist's most-heard song.
            best_song_ms: HashMap<i64, i64>,
        }

        let mut day_ms = vec![0i64; days_in_year as usize];
        let mut weekday_ms = [0i64; 7];
        let mut hour_ms = [0i64; 24];
        let mut month_ms = [0i64; 12];
        let mut songs: HashMap<i64, SongAgg> = HashMap::new();
        let mut artists: HashMap<String, ArtistAgg> = HashMap::new();
        let mut genres: HashMap<String, i64> = HashMap::new();
        let mut release_years: HashMap<i64, i64> = HashMap::new();
        let mut daily_song_plays: HashMap<(i64, usize), i64> = HashMap::new();
        let mut total_ms = 0i64;
        let mut autoplay_ms = 0i64;

        let mut stmt = conn
            .prepare(
                "SELECT p.song, p.listened_ms, p.counted, p.source,
                        CAST(strftime('%j', p.played_at, 'unixepoch', 'localtime') AS INTEGER) - 1,
                        CAST(strftime('%w', p.played_at, 'unixepoch', 'localtime') AS INTEGER),
                        CAST(strftime('%H', p.played_at, 'unixepoch', 'localtime') AS INTEGER),
                        CAST(strftime('%m', p.played_at, 'unixepoch', 'localtime') AS INTEGER) - 1,
                        s.title, s.artist, s.cover_art, s.genre, s.year, s.subsonic_id
                 FROM plays p JOIN songs s ON s.id = p.song
                 WHERE p.played_at >= ?1 AND p.played_at < ?2",
            )
            .map_err(err)?;
        let mut rows = stmt.query(params![start, end]).map_err(err)?;
        while let Some(r) = rows.next().map_err(err)? {
            let song: i64 = r.get(0).map_err(err)?;
            let ms: i64 = r.get(1).map_err(err)?;
            let counted = r.get::<_, i64>(2).map_err(err)? != 0;
            let source: Option<String> = r.get(3).map_err(err)?;
            let doy = (r.get::<_, i64>(4).map_err(err)?).clamp(0, days_in_year - 1) as usize;
            let wd = (r.get::<_, i64>(5).map_err(err)?).clamp(0, 6) as usize;
            let hr = (r.get::<_, i64>(6).map_err(err)?).clamp(0, 23) as usize;
            let mo = (r.get::<_, i64>(7).map_err(err)?).clamp(0, 11) as usize;
            let title: String = r.get(8).map_err(err)?;
            let artist: Option<String> = r.get(9).map_err(err)?;
            let cover: Option<String> = r.get(10).map_err(err)?;
            let genre: Option<String> = r.get(11).map_err(err)?;
            let release: Option<i64> = r.get(12).map_err(err)?;
            let subsonic_id: String = r.get(13).map_err(err)?;

            total_ms += ms;
            if counted {
                out.plays += 1;
            }
            if source.as_deref() == Some("autoplay") {
                autoplay_ms += ms;
            }
            day_ms[doy] += ms;
            weekday_ms[wd] += ms;
            hour_ms[hr] += ms;
            month_ms[mo] += ms;

            let entry = songs.entry(song).or_insert_with(|| SongAgg {
                subsonic_id,
                title,
                artist: artist.clone(),
                cover,
                ms: 0,
                plays: 0,
            });
            entry.ms += ms;
            if counted {
                entry.plays += 1;
                *daily_song_plays.entry((song, doy)).or_default() += 1;
            }
            if let Some(a) = artist {
                let agg = artists.entry(a).or_default();
                agg.ms += ms;
                if counted {
                    agg.plays += 1;
                }
                *agg.best_song_ms.entry(song).or_default() += ms;
            }
            if let Some(g) = genre {
                *genres.entry(g).or_default() += ms;
            }
            if let Some(y) = release.filter(|y| (1900..=year as i64).contains(y)) {
                *release_years.entry(y).or_default() += ms;
            }
        }
        drop(rows);
        drop(stmt);

        let date_of = |doy: usize| -> Result<String, String> {
            conn.query_row(
                "SELECT date(?1 || '-01-01', '+' || ?2 || ' days')",
                params![format!("{year:04}"), doy as i64],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())
        };

        out.minutes = ms_to_min(total_ms);
        out.autoplay_minutes = ms_to_min(autoplay_ms);
        out.songs = songs.len() as i64;
        out.artists = artists.len() as i64;
        out.minutes_by_day = day_ms.iter().map(|&m| ms_to_min(m)).collect();
        out.weekdays = weekday_ms.iter().map(|&m| ms_to_min(m)).collect();
        out.hours = hour_ms.iter().map(|&m| ms_to_min(m)).collect();
        out.months = month_ms.iter().map(|&m| ms_to_min(m)).collect();
        out.days_listened = day_ms.iter().filter(|&&m| m > 0).count() as i64;

        // Longest run of consecutive days with any listening.
        let (mut best, mut best_end, mut run) = (0usize, 0usize, 0usize);
        for (i, &m) in day_ms.iter().enumerate() {
            run = if m > 0 { run + 1 } else { 0 };
            if run > best {
                best = run;
                best_end = i;
            }
        }
        if best > 0 {
            out.longest_streak = Some(Streak {
                days: best as i64,
                start: date_of(best_end + 1 - best)?,
                end: date_of(best_end)?,
            });
        }

        if let Some((doy, &ms)) = day_ms.iter().enumerate().max_by_key(|(_, &m)| m) {
            if ms > 0 {
                out.biggest_day = Some(DayStat { date: date_of(doy)?, minutes: ms_to_min(ms) });
            }
        }

        let mut song_list: Vec<_> = songs.iter().collect();
        song_list.sort_by(|a, b| b.1.plays.cmp(&a.1.plays).then(b.1.ms.cmp(&a.1.ms)));
        out.top_songs = song_list
            .iter()
            .take(5)
            .map(|(_, s)| RankedSong {
                song_id: s.subsonic_id.clone(),
                title: s.title.clone(),
                artist: s.artist.clone(),
                minutes: ms_to_min(s.ms),
                plays: s.plays,
                cover_art: s.cover.clone(),
            })
            .collect();

        let mut artist_list: Vec<_> = artists.into_iter().collect();
        artist_list.sort_by(|a, b| b.1.ms.cmp(&a.1.ms));
        out.top_artists = artist_list
            .into_iter()
            .take(5)
            .map(|(name, a)| {
                let best = a
                    .best_song_ms
                    .iter()
                    .max_by_key(|(_, &ms)| ms)
                    .and_then(|(id, _)| songs.get(id));
                RankedArtist {
                    name,
                    song_id: best.map(|s| s.subsonic_id.clone()),
                    minutes: ms_to_min(a.ms),
                    plays: a.plays,
                    cover_art: best.and_then(|s| s.cover.clone()),
                }
            })
            .collect();

        let mut genre_list: Vec<_> = genres.into_iter().collect();
        genre_list.sort_by(|a, b| b.1.cmp(&a.1));
        out.top_genres = genre_list
            .into_iter()
            .take(3)
            .map(|(name, ms)| RankedGenre { name, minutes: ms_to_min(ms) })
            .collect();

        // Weighted median release year: half your listening time is older, half newer.
        let mut years: Vec<_> = release_years.into_iter().collect();
        years.sort();
        let year_total: i64 = years.iter().map(|(_, ms)| ms).sum();
        let mut acc = 0;
        for &(y, ms) in &years {
            acc += ms;
            if acc * 2 >= year_total {
                out.median_release_year = Some(y);
                break;
            }
        }
        out.peak_release_year = years.iter().max_by_key(|(_, ms)| *ms).map(|(y, _)| *y);

        if let Some((&(song, doy), &plays)) = daily_song_plays.iter().max_by_key(|(_, &p)| p) {
            if plays >= 3 {
                let s = &songs[&song];
                out.on_repeat = Some(OnRepeat {
                    song_id: s.subsonic_id.clone(),
                    title: s.title.clone(),
                    artist: s.artist.clone(),
                    cover_art: s.cover.clone(),
                    plays,
                    date: date_of(doy)?,
                });
            }
        }

        out.new_artists = conn
            .query_row(
                "SELECT COUNT(*) FROM (
                     SELECT MIN(p.played_at) AS first FROM plays p JOIN songs s ON s.id = p.song
                     WHERE s.artist IS NOT NULL GROUP BY s.artist
                 ) WHERE first >= ?1 AND first < ?2",
                params![start, end],
                |r| r.get(0),
            )
            .map_err(err)?;

        Ok(out)
    })
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let (mut buf, mut bits) = (0u32, 0u32);
    for c in input.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' => continue,
            _ => return Err("invalid image data".into()),
        } as u32;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Ok(out)
}

/// Writes the share PNG to `Pictures/drift/drift-wrapped-<year>.png`.
pub fn save_share_image(year: i32, png_base64: &str) -> Result<String, String> {
    let data = png_base64.strip_prefix("data:image/png;base64,").unwrap_or(png_base64);
    let bytes = decode_base64(data)?;
    if !bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Err("not a PNG".into());
    }
    let dir = dirs::picture_dir()
        .or_else(dirs::download_dir)
        .ok_or_else(|| "no Pictures folder".to_string())?
        .join("drift");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("drift-wrapped-{year}.png"));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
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
    fn decodes_png_base64() {
        let bytes = decode_base64("iVBORw0KGgo=").unwrap();
        assert_eq!(bytes, [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
        assert!(decode_base64("not*base64").is_err());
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
        drop(guard);

        let w = wrapped(&db, 2027).unwrap();
        assert_eq!(w.days_in_year, 365);
        assert_eq!(w.days_listened, 1);
        assert_eq!(w.top_artists[0].name, "Artist");
        assert_eq!(w.top_songs[0].title, "Song a");
        assert_eq!(w.top_songs[0].song_id, "a");
        assert_eq!(w.top_artists[0].song_id.as_deref(), Some("a"));
        assert_eq!(w.top_songs[0].plays, 2);
        assert_eq!(w.median_release_year, Some(2026));
        assert_eq!(w.longest_streak.as_ref().unwrap().days, 1);
        assert_eq!(w.new_artists, 0, "artist was first heard the year before");
        assert_eq!(w.weekdays.iter().sum::<i64>(), w.hours.iter().sum::<i64>());
    }
}
