use crate::models::{
    AppSettings, BackupComic, BackupLibrary, BackupPanel, BackupPayload, Comic, FolderItem,
    Library, LibraryBrowseResult, LibraryStat, SavedPanel, StatsSummary,
};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{BTreeMap, HashMap};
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
        ",
    )
    .map_err(|e| format!("Failed to initialize DB schema: {e}"))?;

    // Safe migration for existing databases created before background_image was added
    let has_bg_col: bool = conn
        .prepare("PRAGMA table_info(libraries)")
        .and_then(|mut stmt| {
            let names: Vec<String> = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .filter_map(Result::ok)
                .collect();
            Ok(names.iter().any(|n| n == "background_image"))
        })
        .unwrap_or(false);

    if !has_bg_col {
        let _ = conn.execute(
            "ALTER TABLE libraries ADD COLUMN background_image TEXT NULL",
            [],
        );
    }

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

    Ok(conn)
}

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
        file_size: row.get(9)?,
        last_read_at: row.get(10)?,
        created_at: row.get(11)?,
    })
}

pub fn get_settings_conn(conn: &Connection) -> Result<AppSettings, String> {
    let mut panels_base_dir = default_panels_dir();
    let mut default_fit_mode = "fit-width".to_string();
    let mut grid_zoom: i64 = 100;
    let mut single_issue_bg_image = String::new();
    let mut reader_bg_blur: i64 = 20;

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
            _ => {}
        }
    }

    Ok(AppSettings {
        panels_base_dir,
        default_fit_mode,
        grid_zoom,
        single_issue_bg_image,
        reader_bg_blur,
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
    Ok(())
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
    conn.query_row(
        "SELECT id, library_id, file_path, relative_dir, title, format, page_count, current_page, status, file_size, last_read_at, created_at
         FROM comics WHERE id = ?1",
        params![comic_id],
        row_to_comic,
    )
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
    let mut stmt = conn
        .prepare(
            "SELECT id, library_id, file_path, relative_dir, title, format, page_count, current_page, status, file_size, last_read_at, created_at
             FROM comics WHERE library_id = ?1",
        )
        .map_err(|e| e.to_string())?;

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
        matched.sort_by(|a, b| natord::compare_ignore_case(&a.title, &b.title));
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
            acc.comics
                .sort_by(|a, b| natord::compare_ignore_case(&a.title, &b.title));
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

    folders.sort_by(|a, b| natord::compare_ignore_case(&a.name, &b.name));
    direct_comics.sort_by(|a, b| natord::compare_ignore_case(&a.title, &b.title));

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

    Ok(StatsSummary {
        total_comics,
        completed_comics,
        reading_comics,
        unread_comics,
        overall_completion_percent,
        total_saved_panels,
        by_library,
    })
}

pub fn build_backup_payload(conn: &Connection) -> Result<BackupPayload, String> {
    let settings = get_settings_conn(conn)?;
    let stats_summary = get_stats_summary_conn(conn)?;
    let libraries_full = list_libraries_conn(conn)?;

    let mut lib_names: HashMap<i64, String> = HashMap::new();
    let libraries: Vec<BackupLibrary> = libraries_full
        .into_iter()
        .map(|l| {
            lib_names.insert(l.id, l.name.clone());
            BackupLibrary {
                name: l.name,
                path: l.path,
                background_image: l.background_image,
            }
        })
        .collect();

    let mut stmt = conn
        .prepare(
            "SELECT id, library_id, file_path, relative_dir, title, format, page_count, current_page, status, file_size, last_read_at, created_at
             FROM comics ORDER BY file_path ASC",
        )
        .map_err(|e| e.to_string())?;

    let comics: Vec<BackupComic> = stmt
        .query_map([], row_to_comic)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .map(|c| BackupComic {
            file_path: c.file_path,
            library_name: c.library_id.and_then(|id| lib_names.get(&id).cloned()),
            relative_dir: c.relative_dir,
            title: c.title,
            format: c.format,
            page_count: c.page_count,
            current_page: c.current_page,
            status: c.status,
            last_read_at: c.last_read_at,
        })
        .collect();

    let mut p_stmt = conn
        .prepare(
            "SELECT comic_title, page_number, file_path, subfolder, label, created_at
             FROM saved_panels ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let saved_panels: Vec<BackupPanel> = p_stmt
        .query_map([], |r| {
            Ok(BackupPanel {
                comic_title: r.get(0)?,
                page_number: r.get(1)?,
                file_path: r.get(2)?,
                subfolder: r.get(3)?,
                label: r.get(4)?,
                created_at: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();

    Ok(BackupPayload {
        schema_version: 2,
        app_name: "Panelbox".to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        exported_at: Utc::now().to_rfc3339(),
        settings,
        stats_summary,
        libraries,
        comics,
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
