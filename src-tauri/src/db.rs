use crate::formats::natural_cmp;
use crate::models::{
    AppSettings, BackupComic, BackupLibrary, BackupPanel, BackupPayload, Comic, FolderItem,
    Library, LibraryBrowseResult, LibraryStat, PortableSettings, SavedPanel, StatsSummary,
};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::Semaphore;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub cache_dir: Arc<PathBuf>,
    pub page_index_cache: Arc<Mutex<HashMap<i64, Vec<String>>>>,
    pub thumb_semaphore: Arc<Semaphore>,
}

pub fn normalize_title_key(title: &str) -> String {
    title
        .trim()
        .to_ascii_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn default_panels_dir() -> String {
    let base = dirs::picture_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("Panelbox Panels").to_string_lossy().to_string()
}

pub fn init_db(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("Failed to open SQLite DB: {e}"))?;
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS libraries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            path TEXT NOT NULL UNIQUE,
            background_image TEXT NULL,
            created_at TEXT NOT NULL,
            last_scanned_at TEXT
        );

        CREATE TABLE IF NOT EXISTS comics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            library_id INTEGER NULL REFERENCES libraries(id) ON DELETE CASCADE,
            file_path TEXT NOT NULL UNIQUE,
            relative_dir TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            format TEXT NOT NULL,
            page_count INTEGER NOT NULL DEFAULT 0,
            current_page INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'unread',
            is_favorite INTEGER NOT NULL DEFAULT 0,
            file_size INTEGER NOT NULL DEFAULT 0,
            last_read_at TEXT NULL,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_comics_library ON comics(library_id);
        CREATE INDEX IF NOT EXISTS idx_comics_rel_dir ON comics(relative_dir);

        CREATE TABLE IF NOT EXISTS saved_panels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            comic_id INTEGER NULL REFERENCES comics(id) ON DELETE SET NULL,
            comic_title TEXT NOT NULL,
            page_number INTEGER NOT NULL,
            file_path TEXT NOT NULL,
            subfolder TEXT NOT NULL DEFAULT '',
            label TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        -- Queued stats from an imported JSON backup for comics not yet scanned on this machine
        CREATE TABLE IF NOT EXISTS pending_imported_stats (
            title_key TEXT PRIMARY KEY,
            page_count INTEGER NOT NULL DEFAULT 0,
            current_page INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'unread',
            is_favorite INTEGER NOT NULL DEFAULT 0,
            last_read_at TEXT NULL
        );
        ",
    )
    .map_err(|e| format!("Failed to initialize DB schema: {e}"))?;

    // Safe column migrations for existing DBs
    ensure_column(&conn, "libraries", "background_image", "TEXT NULL");
    ensure_column(&conn, "comics", "is_favorite", "INTEGER NOT NULL DEFAULT 0");

    // Seed default settings if absent
    let panels_default = default_panels_dir();
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('panels_base_dir', ?1)",
        params![panels_default],
    )
    .map_err(|e| format!("Failed to seed panels_base_dir: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('default_fit_mode', 'fit-width')",
        [],
    )
    .map_err(|e| format!("Failed to seed default_fit_mode: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('grid_zoom', '100')",
        [],
    )
    .map_err(|e| format!("Failed to seed grid_zoom: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('single_issue_bg_image', '')",
        [],
    )
    .map_err(|e| format!("Failed to seed single_issue_bg_image: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('reader_bg_blur', '20')",
        [],
    )
    .map_err(|e| format!("Failed to seed reader_bg_blur: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('accent_color', '#3b82f6')",
        [],
    )
    .map_err(|e| format!("Failed to seed accent_color: {e}"))?;

    Ok(conn)
}

fn ensure_column(conn: &Connection, table: &str, column: &str, col_def: &str) {
    let pragma = format!("PRAGMA table_info({table})");
    let exists: bool = conn
        .prepare(&pragma)
        .and_then(|mut stmt| {
            let names: Vec<String> = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .filter_map(Result::ok)
                .collect();
            Ok(names.iter().any(|n| n == column))
        })
        .unwrap_or(false);

    if !exists {
        let alter = format!("ALTER TABLE {table} ADD COLUMN {column} {col_def}");
        let _ = conn.execute(&alter, []);
    }
}

pub const COMIC_SELECT_COLS: &str = "id, library_id, file_path, relative_dir, title, format, page_count, current_page, status, is_favorite, file_size, last_read_at, created_at";

pub fn row_to_comic(row: &rusqlite::Row<'_>) -> rusqlite::Result<Comic> {
    Ok(Comic {
        id: row.get(0)?,
        library_id: row.get(1)?,
        file_path: row.get(2)?,
        relative_dir: row.get(3)?,
        title: row.get(4)?,
        format: row.get(5)?,
        page_count: row.get(6)?,
        current_page: row.get(7)?,
        status: row.get(8)?,
        is_favorite: row.get::<_, i64>(9)? != 0,
        file_size: row.get(10)?,
        last_read_at: row.get(11)?,
        created_at: row.get(12)?,
    })
}

pub fn get_settings_conn(conn: &Connection) -> Result<AppSettings, String> {
    let mut panels_base_dir = default_panels_dir();
    let mut default_fit_mode = "fit-width".to_string();
    let mut grid_zoom: i64 = 100;
    let mut single_issue_bg_image = String::new();
    let mut reader_bg_blur: i64 = 20;
    let mut accent_color = "#3b82f6".to_string();

    let mut stmt = conn
        .prepare("SELECT key, value FROM app_settings")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;

    for row in rows.flatten() {
        match row.0.as_str() {
            "panels_base_dir" => panels_base_dir = row.1,
            "default_fit_mode" => default_fit_mode = row.1,
            "grid_zoom" => {
                if let Ok(v) = row.1.parse::<i64>() {
                    grid_zoom = v.clamp(50, 200);
                }
            }
            "single_issue_bg_image" => single_issue_bg_image = row.1,
            "reader_bg_blur" => {
                if let Ok(v) = row.1.parse::<i64>() {
                    reader_bg_blur = v.clamp(0, 48);
                }
            }
            "accent_color" => {
                let s = row.1.trim();
                if s.starts_with('#') && s.len() == 7 {
                    accent_color = s.to_string();
                }
            }
            _ => {}
        }
    }

    Ok(AppSettings {
        panels_base_dir,
        default_fit_mode,
        grid_zoom,
        single_issue_bg_image,
        reader_bg_blur,
        accent_color,
    })
}

pub fn save_settings_conn(conn: &Connection, settings: &AppSettings) -> Result<(), String> {
    let fit = if settings.default_fit_mode == "fit-height" {
        "fit-height"
    } else {
        "fit-width"
    };
    let grid_zoom = settings.grid_zoom.clamp(50, 200).to_string();
    let bg_blur = settings.reader_bg_blur.clamp(0, 48).to_string();
    let accent = if settings.accent_color.trim().starts_with('#')
        && settings.accent_color.trim().len() == 7
    {
        settings.accent_color.trim().to_string()
    } else {
        "#3b82f6".to_string()
    };

    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('panels_base_dir', ?1)",
        params![settings.panels_base_dir],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('default_fit_mode', ?1)",
        params![fit],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('grid_zoom', ?1)",
        params![grid_zoom],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('single_issue_bg_image', ?1)",
        params![settings.single_issue_bg_image.trim()],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('reader_bg_blur', ?1)",
        params![bg_blur],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('accent_color', ?1)",
        params![accent],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn apply_portable_settings_conn(
    conn: &Connection,
    portable: &PortableSettings,
) -> Result<(), String> {
    let mut current = get_settings_conn(conn)?;
    current.default_fit_mode = portable.default_fit_mode.clone();
    current.grid_zoom = portable.grid_zoom;
    current.reader_bg_blur = portable.reader_bg_blur;
    current.accent_color = portable.accent_color.clone();
    save_settings_conn(conn, &current)
}

pub fn list_libraries_conn(conn: &Connection) -> Result<Vec<Library>, String> {
    let mut stmt = conn
        .prepare(
            "
            SELECT
                l.id, l.name, l.path, l.background_image, l.created_at, l.last_scanned_at,
                COUNT(c.id) AS comic_count,
                COALESCE(SUM(CASE WHEN c.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count
            FROM libraries l
            LEFT JOIN comics c ON c.library_id = l.id
            GROUP BY l.id
            ORDER BY l.name COLLATE NOCASE ASC
            ",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |r| {
            Ok(Library {
                id: r.get(0)?,
                name: r.get(1)?,
                path: r.get(2)?,
                background_image: r.get(3)?,
                created_at: r.get(4)?,
                last_scanned_at: r.get(5)?,
                comic_count: r.get(6)?,
                completed_count: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for item in rows {
        out.push(item.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn get_comic_by_id_conn(conn: &Connection, comic_id: i64) -> Result<Option<Comic>, String> {
    let sql = format!("SELECT {COMIC_SELECT_COLS} FROM comics WHERE id = ?1");
    conn.query_row(&sql, params![comic_id], row_to_comic)
        .optional()
        .map_err(|e| e.to_string())
}

pub fn browse_library_conn(
    conn: &Connection,
    library_id: i64,
    subpath: &str,
    search: &str,
    status_filter: &str,
) -> Result<LibraryBrowseResult, String> {
    let sql = format!("SELECT {COMIC_SELECT_COLS} FROM comics WHERE library_id = ?1");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

    let all_comics: Vec<Comic> = stmt
        .query_map(params![library_id], row_to_comic)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    let status_matches = |c: &Comic| -> bool {
        status_filter.is_empty() || status_filter == "all" || c.status == status_filter
    };

    let search_q = search.trim().to_ascii_lowercase();
    if !search_q.is_empty() {
        let mut matched: Vec<Comic> = all_comics
            .into_iter()
            .filter(|c| {
                status_matches(c)
                    && (c.title.to_ascii_lowercase().contains(&search_q)
                        || c.relative_dir.to_ascii_lowercase().contains(&search_q))
            })
            .collect();
        matched.sort_by(|a, b| natural_cmp(&a.title, &b.title));
        return Ok(LibraryBrowseResult {
            folders: Vec::new(),
            comics: matched,
        });
    }

    let norm_sub = subpath.trim().trim_matches('/').to_string();
    let prefix = if norm_sub.is_empty() {
        String::new()
    } else {
        format!("{norm_sub}/")
    };

    struct FolderAcc {
        name: String,
        relative_path: String,
        comics: Vec<Comic>,
        completed_count: i64,
    }

    let mut folder_map: BTreeMap<String, FolderAcc> = BTreeMap::new();
    let mut direct_comics: Vec<Comic> = Vec::new();

    for comic in all_comics {
        if !status_matches(&comic) {
            continue;
        }
        let rel = comic.relative_dir.trim_matches('/');
        if rel == norm_sub {
            direct_comics.push(comic);
        } else if norm_sub.is_empty() || rel.starts_with(&prefix) {
            let remainder = if norm_sub.is_empty() {
                rel
            } else {
                &rel[prefix.len()..]
            };
            if let Some(child_name) = remainder.split('/').next() {
                if child_name.is_empty() {
                    continue;
                }
                let child_rel = if norm_sub.is_empty() {
                    child_name.to_string()
                } else {
                    format!("{norm_sub}/{child_name}")
                };
                let entry = folder_map.entry(child_rel.clone()).or_insert_with(|| FolderAcc {
                    name: child_name.to_string(),
                    relative_path: child_rel,
                    comics: Vec::new(),
                    completed_count: 0,
                });
                if comic.status == "completed" {
                    entry.completed_count += 1;
                }
                entry.comics.push(comic);
            }
        }
    }

    let mut folders: Vec<FolderItem> = folder_map
        .into_values()
        .map(|mut acc| {
            acc.comics.sort_by(|a, b| natural_cmp(&a.title, &b.title));
            let cover_comic_id = acc.comics.first().map(|c| c.id);
            FolderItem {
                name: acc.name,
                relative_path: acc.relative_path,
                comic_count: acc.comics.len() as i64,
                completed_count: acc.completed_count,
                cover_comic_id,
            }
        })
        .collect();

    folders.sort_by(|a, b| natural_cmp(&a.name, &b.name));
    direct_comics.sort_by(|a, b| natural_cmp(&a.title, &b.title));

    Ok(LibraryBrowseResult {
        folders,
        comics: direct_comics,
    })
}

pub fn get_stats_summary_conn(conn: &Connection) -> Result<StatsSummary, String> {
    let libraries = list_libraries_conn(conn)?;
    let mut by_library: Vec<LibraryStat> = Vec::new();

    for lib in &libraries {
        let (total, completed, reading, unread): (i64, i64, i64, i64) = conn
            .query_row(
                "SELECT
                    COUNT(*),
                    COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN status = 'reading' THEN 1 ELSE 0 END), 0),
                    COALESCE(SUM(CASE WHEN status = 'unread' THEN 1 ELSE 0 END), 0)
                 FROM comics WHERE library_id = ?1",
                params![lib.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(|e| e.to_string())?;
        let pct = if total > 0 {
            ((completed as f64 / total as f64) * 1000.0).round() / 10.0
        } else {
            0.0
        };
        by_library.push(LibraryStat {
            library_id: Some(lib.id),
            library_name: lib.name.clone(),
            total,
            completed,
            reading,
            unread,
            completion_percent: pct,
        });
    }

    let (s_total, s_completed, s_reading, s_unread): (i64, i64, i64, i64) = conn
        .query_row(
            "SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'reading' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN status = 'unread' THEN 1 ELSE 0 END), 0)
             FROM comics WHERE library_id IS NULL",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(|e| e.to_string())?;

    if s_total > 0 {
        let pct = ((s_completed as f64 / s_total as f64) * 1000.0).round() / 10.0;
        by_library.push(LibraryStat {
            library_id: None,
            library_name: "Single Issues".to_string(),
            total: s_total,
            completed: s_completed,
            reading: s_reading,
            unread: s_unread,
            completion_percent: pct,
        });
    }

    let total_comics: i64 = by_library.iter().map(|s| s.total).sum();
    let completed_comics: i64 = by_library.iter().map(|s| s.completed).sum();
    let reading_comics: i64 = by_library.iter().map(|s| s.reading).sum();
    let unread_comics: i64 = by_library.iter().map(|s| s.unread).sum();
    let overall_completion_percent = if total_comics > 0 {
        ((completed_comics as f64 / total_comics as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let total_saved_panels: i64 = conn
        .query_row("SELECT COUNT(*) FROM saved_panels", [], |r| r.get(0))
        .unwrap_or(0);

    let total_favorites: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM comics WHERE is_favorite = 1",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(StatsSummary {
        total_comics,
        completed_comics,
        reading_comics,
        unread_comics,
        overall_completion_percent,
        total_saved_panels,
        total_favorites,
        by_library,
    })
}

/// Builds a 100% path-free portable backup JSON containing UI preferences,
/// library structure (names & subfolders without disk paths), per-comic stats,
/// favorites, and panel metadata.
pub fn build_backup_payload(conn: &Connection) -> Result<BackupPayload, String> {
    let full_settings = get_settings_conn(conn)?;
    let portable_settings = PortableSettings {
        default_fit_mode: full_settings.default_fit_mode,
        grid_zoom: full_settings.grid_zoom,
        reader_bg_blur: full_settings.reader_bg_blur,
        accent_color: full_settings.accent_color,
    };

    let stats_summary = get_stats_summary_conn(conn)?;
    let libraries_full = list_libraries_conn(conn)?;

    let sql = format!("SELECT {COMIC_SELECT_COLS} FROM comics ORDER BY title COLLATE NOCASE ASC");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let all_comics: Vec<Comic> = stmt
        .query_map([], row_to_comic)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    let mut by_lib_id: HashMap<i64, Vec<Comic>> = HashMap::new();
    let mut single_issues_raw: Vec<Comic> = Vec::new();
    let mut favorites: Vec<String> = Vec::new();

    for c in all_comics {
        if c.is_favorite {
            favorites.push(c.title.clone());
        }
        if let Some(lid) = c.library_id {
            by_lib_id.entry(lid).or_default().push(c);
        } else {
            single_issues_raw.push(c);
        }
    }
    favorites.sort_by(|a, b| natural_cmp(a, b));

    let libraries: Vec<BackupLibrary> = libraries_full
        .into_iter()
        .map(|l| {
            let mut lib_comics = by_lib_id.remove(&l.id).unwrap_or_default();
            lib_comics.sort_by(|a, b| {
                natural_cmp(&a.relative_dir, &b.relative_dir)
                    .then_with(|| natural_cmp(&a.title, &b.title))
            });

            let mut subfolders_set = BTreeSet::new();
            let comics_out: Vec<BackupComic> = lib_comics
                .into_iter()
                .map(|c| {
                    if !c.relative_dir.trim().is_empty() {
                        subfolders_set.insert(c.relative_dir.clone());
                    }
                    BackupComic {
                        title: c.title,
                        library_name: Some(l.name.clone()),
                        relative_dir: c.relative_dir,
                        format: c.format,
                        page_count: c.page_count,
                        current_page: c.current_page,
                        status: c.status,
                        is_favorite: c.is_favorite,
                        last_read_at: c.last_read_at,
                    }
                })
                .collect();

            let mut subfolders: Vec<String> = subfolders_set.into_iter().collect();
            subfolders.sort_by(|a, b| natural_cmp(a, b));

            BackupLibrary {
                name: l.name,
                subfolders,
                comic_count: l.comic_count,
                completed_count: l.completed_count,
                comics: comics_out,
            }
        })
        .collect();

    let single_issues: Vec<BackupComic> = single_issues_raw
        .into_iter()
        .map(|c| BackupComic {
            title: c.title,
            library_name: None,
            relative_dir: String::new(),
            format: c.format,
            page_count: c.page_count,
            current_page: c.current_page,
            status: c.status,
            is_favorite: c.is_favorite,
            last_read_at: c.last_read_at,
        })
        .collect();

    let mut p_stmt = conn
        .prepare(
            "SELECT comic_title, page_number, subfolder, label, created_at
             FROM saved_panels ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let saved_panels: Vec<BackupPanel> = p_stmt
        .query_map([], |r| {
            Ok(BackupPanel {
                comic_title: r.get(0)?,
                page_number: r.get(1)?,
                subfolder: r.get(2)?,
                label: r.get(3)?,
                created_at: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    Ok(BackupPayload {
        schema_version: 3,
        app_name: "Panelbox".to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        exported_at: Utc::now().to_rfc3339(),
        settings: portable_settings,
        stats_summary,
        libraries,
        single_issues,
        favorites,
        comics: Vec::new(),
        saved_panels,
    })
}

pub fn list_saved_panels_conn(conn: &Connection) -> Result<Vec<SavedPanel>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, comic_id, comic_title, page_number, file_path, subfolder, label, created_at
             FROM saved_panels ORDER BY id DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(SavedPanel {
                id: r.get(0)?,
                comic_id: r.get(1)?,
                comic_title: r.get(2)?,
                page_number: r.get(3)?,
                file_path: r.get(4)?,
                subfolder: r.get(5)?,
                label: r.get(6)?,
                created_at: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}
