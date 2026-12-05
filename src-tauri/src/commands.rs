use crate::db::{
    apply_portable_settings_conn, browse_library_conn, build_backup_payload, get_comic_by_id_conn,
    get_settings_conn, get_stats_summary_conn, list_libraries_conn, list_saved_panels_conn,
    normalize_title_key, row_to_comic, save_settings_conn, AppState, COMIC_SELECT_COLS,
};
use crate::formats::{detect_format, natural_cmp, read_archive_page};
use crate::imaging::{
    crop_and_save_panel_png, delete_thumbnail, sanitize_filename, sanitize_subfolder,
    save_thumbnail_from_raw, unique_panel_path,
};
use crate::models::{
    AppSettings, BackupComic, BackupPayload, Comic, ImportReport, Library, LibraryBrowseResult,
    SavedPanel, ScanReport, StatsSummary,
};
use crate::protocol::get_or_load_pages;
use base64::Engine;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;
use walkdir::WalkDir;

#[tauri::command]
pub async fn list_libraries(state: State<'_, AppState>) -> Result<Vec<Library>, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        list_libraries_conn(&conn)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn add_library(
    state: State<'_, AppState>,
    name: String,
    path: String,
    background_image: Option<String>,
) -> Result<Library, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed_name = name.trim();
        if trimmed_name.is_empty() {
            return Err("Library name cannot be empty".to_string());
        }
        let dir_path = PathBuf::from(path.trim());
        if !dir_path.is_dir() {
            return Err("Selected path is not a valid folder".to_string());
        }
        let canonical = fs::canonicalize(&dir_path).unwrap_or(dir_path);
        let canonical_str = canonical.to_string_lossy().to_string();
        let bg_clean = background_image
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let now = Utc::now().to_rfc3339();

        let library_id = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            conn.execute(
                "INSERT INTO libraries (name, path, background_image, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![trimmed_name, canonical_str, bg_clean, now],
            )
            .map_err(|e| {
                if e.to_string().contains("UNIQUE") {
                    "This folder is already added as a library".to_string()
                } else {
                    format!("Failed to add library: {e}")
                }
            })?;
            conn.last_insert_rowid()
        };

        let _ = scan_library_internal(&app_state, library_id)?;

        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let libs = list_libraries_conn(&conn)?;
        libs.into_iter()
            .find(|l| l.id == library_id)
            .ok_or_else(|| "Library not found after creation".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rename_library(
    state: State<'_, AppState>,
    id: i64,
    name: String,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Library name cannot be empty".to_string());
        }
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        conn.execute(
            "UPDATE libraries SET name = ?1 WHERE id = ?2",
            params![trimmed, id],
        )
        .map_err(|e| format!("Failed to rename library: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_library_background(
    state: State<'_, AppState>,
    id: i64,
    background_image: Option<String>,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let clean = background_image
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if let Some(ref fp) = clean {
            if !Path::new(fp).is_file() {
                return Err("Selected background image file does not exist".to_string());
            }
        }
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        conn.execute(
            "UPDATE libraries SET background_image = ?1 WHERE id = ?2",
            params![clean, id],
        )
        .map_err(|e| format!("Failed to update library background: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_library(state: State<'_, AppState>, id: i64) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let comic_ids: Vec<i64> = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            let mut stmt = conn
                .prepare("SELECT id FROM comics WHERE library_id = ?1")
                .map_err(|e| e.to_string())?;
            let ids: Vec<i64> = stmt
                .query_map(params![id], |r| r.get(0))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            conn.execute("DELETE FROM libraries WHERE id = ?1", params![id])
                .map_err(|e| format!("Failed to delete library: {e}"))?;
            ids
        };

        for cid in comic_ids {
            delete_thumbnail(&app_state.cache_dir, cid);
            if let Ok(mut cache) = app_state.page_index_cache.lock() {
                cache.remove(&cid);
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn scan_library(state: State<'_, AppState>, id: i64) -> Result<ScanReport, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || scan_library_internal(&app_state, id))
        .await
        .map_err(|e| e.to_string())?
}

fn scan_library_internal(state: &AppState, library_id: i64) -> Result<ScanReport, String> {
    let lib_path_str: String = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
        conn.query_row(
            "SELECT path FROM libraries WHERE id = ?1",
            params![library_id],
            |r| r.get(0),
        )
        .map_err(|_| "Library not found".to_string())?
    };

    let root = PathBuf::from(&lib_path_str);
    if !root.is_dir() {
        return Err(format!("Library folder does not exist: {lib_path_str}"));
    }

    struct DiscoveredComic {
        file_path: String,
        relative_dir: String,
        title: String,
        format: String,
        file_size: i64,
    }

    let mut discovered = Vec::new();
    let mut found_paths = HashSet::new();

    for entry in WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            !e.file_name()
                .to_str()
                .map(|s| s.starts_with('.'))
                .unwrap_or(false)
        })
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let Some(format) = detect_format(path) else {
            continue;
        };

        let file_path_str = path.to_string_lossy().to_string();
        found_paths.insert(file_path_str.clone());

        let rel_dir = path
            .parent()
            .and_then(|p| p.strip_prefix(&root).ok())
            .map(|p| {
                p.components()
                    .map(|c| c.as_os_str().to_string_lossy().to_string())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .unwrap_or_default();

        let title = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Untitled")
            .to_string();

        let file_size = entry.metadata().map(|m| m.len() as i64).unwrap_or(0);

        discovered.push(DiscoveredComic {
            file_path: file_path_str,
            relative_dir: rel_dir,
            title,
            format,
            file_size,
        });
    }

    let now = Utc::now().to_rfc3339();
    let mut removed_ids = Vec::new();
    let comics_found = discovered.len();

    {
        let mut conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        {
            let mut select_stmt = tx
                .prepare_cached("SELECT id FROM comics WHERE file_path = ?1")
                .map_err(|e| e.to_string())?;
            let mut update_stmt = tx
                .prepare_cached(
                    "UPDATE comics SET library_id = ?1, relative_dir = ?2, title = ?3, format = ?4, file_size = ?5 WHERE id = ?6",
                )
                .map_err(|e| e.to_string())?;
            let mut insert_stmt = tx
                .prepare_cached(
                    "INSERT INTO comics (library_id, file_path, relative_dir, title, format, page_count, current_page, status, is_favorite, file_size, last_read_at, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                )
                .map_err(|e| e.to_string())?;
            let mut pending_stmt = tx
                .prepare_cached(
                    "SELECT page_count, current_page, status, is_favorite, last_read_at FROM pending_imported_stats WHERE title_key = ?1",
                )
                .map_err(|e| e.to_string())?;
            let mut del_pending_stmt = tx
                .prepare_cached("DELETE FROM pending_imported_stats WHERE title_key = ?1")
                .map_err(|e| e.to_string())?;

            for item in discovered {
                let existing: Option<i64> = select_stmt
                    .query_row(params![item.file_path], |r| r.get(0))
                    .optional()
                    .map_err(|e| e.to_string())?;

                if let Some(cid) = existing {
                    update_stmt
                        .execute(params![
                            library_id,
                            item.relative_dir,
                            item.title,
                            item.format,
                            item.file_size,
                            cid
                        ])
                        .map_err(|e| e.to_string())?;
                } else {
                    // Check if imported JSON had queued stats for a comic with the same name
                    let key = normalize_title_key(&item.title);
                    let pending: Option<(i64, i64, String, i64, Option<String>)> = pending_stmt
                        .query_row(params![key], |r| {
                            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                        })
                        .optional()
                        .map_err(|e| e.to_string())?;

                    let (page_count, current_page, status, is_fav, last_read_at) =
                        if let Some(p) = pending {
                            let _ = del_pending_stmt.execute(params![key]);
                            p
                        } else {
                            (0, 0, "unread".to_string(), 0, None)
                        };

                    insert_stmt
                        .execute(params![
                            library_id,
                            item.file_path,
                            item.relative_dir,
                            item.title,
                            item.format,
                            page_count,
                            current_page,
                            status,
                            is_fav,
                            item.file_size,
                            last_read_at,
                            now
                        ])
                        .map_err(|e| e.to_string())?;
                }
            }
        }

        let existing_in_lib: Vec<(i64, String)> = {
            let mut stmt = tx
                .prepare("SELECT id, file_path FROM comics WHERE library_id = ?1")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            rows
        };

        for (cid, fp) in existing_in_lib {
            if !found_paths.contains(&fp) {
                tx.execute("DELETE FROM comics WHERE id = ?1", params![cid])
                    .map_err(|e| e.to_string())?;
                removed_ids.push(cid);
            }
        }

        tx.execute(
            "UPDATE libraries SET last_scanned_at = ?1 WHERE id = ?2",
            params![now, library_id],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
    }

    for cid in &removed_ids {
        delete_thumbnail(&state.cache_dir, *cid);
    }

    Ok(ScanReport {
        library_id,
        comics_found,
        comics_removed: removed_ids.len(),
    })
}

#[tauri::command]
pub async fn browse_library(
    state: State<'_, AppState>,
    library_id: i64,
    subpath: String,
    search: String,
    status_filter: String,
) -> Result<LibraryBrowseResult, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        browse_library_conn(&conn, library_id, &subpath, &search, &status_filter)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_single_issues(
    state: State<'_, AppState>,
    search: String,
    status_filter: String,
) -> Result<Vec<Comic>, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let sql = format!(
            "SELECT {COMIC_SELECT_COLS} FROM comics WHERE library_id IS NULL ORDER BY COALESCE(last_read_at, created_at) DESC"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

        let q = search.trim().to_ascii_lowercase();
        let comics: Vec<Comic> = stmt
            .query_map([], row_to_comic)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|c| {
                let status_ok =
                    status_filter.is_empty() || status_filter == "all" || c.status == status_filter;
                let search_ok = q.is_empty() || c.title.to_ascii_lowercase().contains(&q);
                status_ok && search_ok
            })
            .collect();
        Ok(comics)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_favorites(
    state: State<'_, AppState>,
    search: String,
    status_filter: String,
) -> Result<Vec<Comic>, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let sql = format!(
            "SELECT {COMIC_SELECT_COLS} FROM comics WHERE is_favorite = 1 ORDER BY COALESCE(last_read_at, created_at) DESC"
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

        let q = search.trim().to_ascii_lowercase();
        let mut comics: Vec<Comic> = stmt
            .query_map([], row_to_comic)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|c| {
                let status_ok =
                    status_filter.is_empty() || status_filter == "all" || c.status == status_filter;
                let search_ok = q.is_empty()
                    || c.title.to_ascii_lowercase().contains(&q)
                    || c.relative_dir.to_ascii_lowercase().contains(&q);
                status_ok && search_ok
            })
            .collect();
        comics.sort_by(|a, b| natural_cmp(&a.title, &b.title));
        Ok(comics)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn toggle_favorite(
    state: State<'_, AppState>,
    comic_id: i64,
) -> Result<Comic, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let mut comic =
            get_comic_by_id_conn(&conn, comic_id)?.ok_or_else(|| "Comic not found".to_string())?;
        let next_fav = !comic.is_favorite;
        conn.execute(
            "UPDATE comics SET is_favorite = ?1 WHERE id = ?2",
            params![if next_fav { 1 } else { 0 }, comic_id],
        )
        .map_err(|e| e.to_string())?;
        comic.is_favorite = next_fav;
        Ok(comic)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_single_issue(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<Comic, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let raw_path = PathBuf::from(file_path.trim());
        if !raw_path.is_file() {
            return Err("File does not exist".to_string());
        }
        let format = detect_format(&raw_path).ok_or_else(|| {
            "Unsupported file format. Supported: .cbz, .cbr, .cb7, .pdf".to_string()
        })?;
        let canonical = fs::canonicalize(&raw_path).unwrap_or(raw_path);
        let file_path_str = canonical.to_string_lossy().to_string();

        let comic_id = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            if let Some(existing_id) = conn
                .query_row(
                    "SELECT id FROM comics WHERE file_path = ?1",
                    params![file_path_str],
                    |r| r.get::<_, i64>(0),
                )
                .optional()
                .map_err(|e| e.to_string())?
            {
                existing_id
            } else {
                let title = canonical
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Untitled")
                    .to_string();
                let file_size = fs::metadata(&canonical)
                    .map(|m| m.len() as i64)
                    .unwrap_or(0);
                let now = Utc::now().to_rfc3339();

                // Apply any queued imported stats matching this comic title
                let key = normalize_title_key(&title);
                let pending: Option<(i64, i64, String, i64, Option<String>)> = conn
                    .query_row(
                        "SELECT page_count, current_page, status, is_favorite, last_read_at FROM pending_imported_stats WHERE title_key = ?1",
                        params![key],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;

                let (page_count, current_page, status, is_fav, last_read_at) =
                    if let Some(p) = pending {
                        let _ = conn.execute(
                            "DELETE FROM pending_imported_stats WHERE title_key = ?1",
                            params![key],
                        );
                        (p.0, p.1, p.2, p.3, p.4.or_else(|| Some(now.clone())))
                    } else {
                        (0, 0, "unread".to_string(), 0, Some(now.clone()))
                    };

                conn.execute(
                    "INSERT INTO comics (library_id, file_path, relative_dir, title, format, page_count, current_page, status, is_favorite, file_size, last_read_at, created_at)
                     VALUES (NULL, ?1, '', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        file_path_str,
                        title,
                        format,
                        page_count,
                        current_page,
                        status,
                        is_fav,
                        file_size,
                        last_read_at,
                        now
                    ],
                )
                .map_err(|e| format!("Failed to register single issue: {e}"))?;
                conn.last_insert_rowid()
            }
        };

        open_comic_blocking(&app_state, comic_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_single_issue(
    state: State<'_, AppState>,
    comic_id: i64,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            conn.execute(
                "DELETE FROM comics WHERE id = ?1 AND library_id IS NULL",
                params![comic_id],
            )
            .map_err(|e| e.to_string())?;
        }
        delete_thumbnail(&app_state.cache_dir, comic_id);
        if let Ok(mut cache) = app_state.page_index_cache.lock() {
            cache.remove(&comic_id);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn open_comic(state: State<'_, AppState>, comic_id: i64) -> Result<Comic, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || open_comic_blocking(&app_state, comic_id))
        .await
        .map_err(|e| e.to_string())?
}

fn open_comic_blocking(state: &AppState, comic_id: i64) -> Result<Comic, String> {
    let mut comic = {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
        get_comic_by_id_conn(&conn, comic_id)?.ok_or_else(|| "Comic not found".to_string())?
    };

    let path = Path::new(&comic.file_path);
    if !path.is_file() {
        return Err(format!("Comic file is missing on disk: {}", comic.file_path));
    }

    if comic.format != "pdf" {
        let pages = get_or_load_pages(state, comic_id, path, &comic.format)?;
        let count = pages.len() as i64;
        if count != comic.page_count {
            comic.page_count = count;
            let conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
            conn.execute(
                "UPDATE comics SET page_count = ?1 WHERE id = ?2",
                params![count, comic_id],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    let now = Utc::now().to_rfc3339();
    comic.last_read_at = Some(now.clone());
    {
        let conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
        conn.execute(
            "UPDATE comics SET last_read_at = ?1 WHERE id = ?2",
            params![now, comic_id],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(comic)
}

#[tauri::command]
pub async fn update_reading_progress(
    state: State<'_, AppState>,
    comic_id: i64,
    current_page: i64,
    page_count: Option<i64>,
) -> Result<Comic, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let mut comic =
            get_comic_by_id_conn(&conn, comic_id)?.ok_or_else(|| "Comic not found".to_string())?;

        let total = page_count.filter(|&n| n > 0).unwrap_or(comic.page_count);
        let clamped_page = if total > 0 {
            current_page.clamp(0, total - 1)
        } else {
            current_page.max(0)
        };

        let status = if total > 0 && clamped_page >= total - 1 {
            "completed".to_string()
        } else if total == 1 {
            "completed".to_string()
        } else {
            "reading".to_string()
        };

        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE comics SET current_page = ?1, page_count = ?2, status = ?3, last_read_at = ?4 WHERE id = ?5",
            params![clamped_page, total, status, now, comic_id],
        )
        .map_err(|e| e.to_string())?;

        comic.current_page = clamped_page;
        comic.page_count = total;
        comic.status = status;
        comic.last_read_at = Some(now);
        Ok(comic)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_comic_status(
    state: State<'_, AppState>,
    comic_id: i64,
    status: String,
) -> Result<Comic, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let valid_status = match status.as_str() {
            "unread" | "reading" | "completed" => status,
            _ => return Err("Invalid status".to_string()),
        };
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        let mut comic =
            get_comic_by_id_conn(&conn, comic_id)?.ok_or_else(|| "Comic not found".to_string())?;

        let new_page = match valid_status.as_str() {
            "unread" => 0,
            "completed" if comic.page_count > 0 => comic.page_count - 1,
            _ => comic.current_page,
        };

        conn.execute(
            "UPDATE comics SET status = ?1, current_page = ?2 WHERE id = ?3",
            params![valid_status, new_page, comic_id],
        )
        .map_err(|e| e.to_string())?;

        comic.status = valid_status;
        comic.current_page = new_page;
        Ok(comic)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_pdf_data(
    state: State<'_, AppState>,
    comic_id: i64,
) -> Result<tauri::ipc::Response, String> {
    let app_state = state.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let file_path = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            let comic = get_comic_by_id_conn(&conn, comic_id)?
                .ok_or_else(|| "Comic not found".to_string())?;
            comic.file_path
        };
        fs::read(&file_path).map_err(|e| format!("Failed to read PDF file: {e}"))
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn cache_pdf_thumbnail(
    state: State<'_, AppState>,
    comic_id: i64,
    png_base64: String,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let clean = png_base64.split(',').next_back().unwrap_or(&png_base64);
        let raw = base64::engine::general_purpose::STANDARD
            .decode(clean)
            .map_err(|e| format!("Invalid base64 thumbnail: {e}"))?;
        let _ = save_thumbnail_from_raw(&app_state.cache_dir, comic_id, &raw)?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn list_panel_subfolders(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let base_dir = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            get_settings_conn(&conn)?.panels_base_dir
        };
        let root = PathBuf::from(&base_dir);
        if !root.is_dir() {
            return Ok(Vec::new());
        }
        let mut folders = Vec::new();
        for entry in WalkDir::new(&root)
            .min_depth(1)
            .max_depth(3)
            .into_iter()
            .filter_map(Result::ok)
        {
            if entry.file_type().is_dir() {
                if let Ok(rel) = entry.path().strip_prefix(&root) {
                    let s = rel
                        .components()
                        .map(|c| c.as_os_str().to_string_lossy().to_string())
                        .collect::<Vec<_>>()
                        .join("/");
                    if !s.is_empty() && !s.starts_with('.') {
                        folders.push(s);
                    }
                }
            }
        }
        folders.sort_by(|a, b| natural_cmp(a, b));
        Ok(folders)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_archive_panel(
    state: State<'_, AppState>,
    comic_id: i64,
    page_index: usize,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    subfolder: String,
    label: String,
    custom_base_dir: Option<String>,
) -> Result<SavedPanel, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (comic, base_dir) = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            let comic = get_comic_by_id_conn(&conn, comic_id)?
                .ok_or_else(|| "Comic not found".to_string())?;
            let settings = get_settings_conn(&conn)?;
            let base = custom_base_dir
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(settings.panels_base_dir);
            (comic, base)
        };

        let pages = get_or_load_pages(
            &app_state,
            comic_id,
            Path::new(&comic.file_path),
            &comic.format,
        )?;
        let entry_name = pages
            .get(page_index)
            .ok_or_else(|| "Page index out of range".to_string())?;

        let (page_bytes, _) =
            read_archive_page(Path::new(&comic.file_path), &comic.format, entry_name)?;

        let clean_sub = sanitize_subfolder(&subfolder);
        let target_dir = PathBuf::from(&base_dir).join(&clean_sub);

        let trimmed_label = label.trim();
        let stem = if !trimmed_label.is_empty() {
            sanitize_filename(trimmed_label)
        } else {
            format!(
                "{}_p{:03}",
                sanitize_filename(&comic.title),
                page_index + 1
            )
        };

        let output_path = unique_panel_path(&target_dir, &stem);
        crop_and_save_panel_png(&page_bytes, x, y, width, height, &output_path)?;

        record_saved_panel(
            &app_state,
            Some(comic.id),
            &comic.title,
            (page_index + 1) as i64,
            &output_path,
            &clean_sub.to_string_lossy(),
            trimmed_label,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_pdf_panel(
    state: State<'_, AppState>,
    comic_id: i64,
    page_number: i64,
    png_base64: String,
    subfolder: String,
    label: String,
    custom_base_dir: Option<String>,
) -> Result<SavedPanel, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (comic, base_dir) = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            let comic = get_comic_by_id_conn(&conn, comic_id)?
                .ok_or_else(|| "Comic not found".to_string())?;
            let settings = get_settings_conn(&conn)?;
            let base = custom_base_dir
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(settings.panels_base_dir);
            (comic, base)
        };

        let clean_b64 = png_base64.split(',').next_back().unwrap_or(&png_base64);
        let png_bytes = base64::engine::general_purpose::STANDARD
            .decode(clean_b64)
            .map_err(|e| format!("Failed to decode panel PNG data: {e}"))?;

        let clean_sub = sanitize_subfolder(&subfolder);
        let target_dir = PathBuf::from(&base_dir).join(&clean_sub);
        fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create panel destination directory: {e}"))?;

        let trimmed_label = label.trim();
        let stem = if !trimmed_label.is_empty() {
            sanitize_filename(trimmed_label)
        } else {
            format!("{}_p{:03}", sanitize_filename(&comic.title), page_number)
        };

        let output_path = unique_panel_path(&target_dir, &stem);
        fs::write(&output_path, &png_bytes)
            .map_err(|e| format!("Failed to write PDF panel PNG: {e}"))?;

        record_saved_panel(
            &app_state,
            Some(comic.id),
            &comic.title,
            page_number,
            &output_path,
            &clean_sub.to_string_lossy(),
            trimmed_label,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

fn record_saved_panel(
    state: &AppState,
    comic_id: Option<i64>,
    comic_title: &str,
    page_number: i64,
    output_path: &Path,
    subfolder: &str,
    label: &str,
) -> Result<SavedPanel, String> {
    let now = Utc::now().to_rfc3339();
    let file_path_str = output_path.to_string_lossy().to_string();
    let conn = state.db.lock().map_err(|_| "DB lock poisoned")?;
    conn.execute(
        "INSERT INTO saved_panels (comic_id, comic_title, page_number, file_path, subfolder, label, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            comic_id,
            comic_title,
            page_number,
            file_path_str,
            subfolder,
            label,
            now
        ],
    )
    .map_err(|e| format!("Failed to record saved panel: {e}"))?;
    let id = conn.last_insert_rowid();

    Ok(SavedPanel {
        id,
        comic_id,
        comic_title: comic_title.to_string(),
        page_number,
        file_path: file_path_str,
        subfolder: subfolder.to_string(),
        label: label.to_string(),
        created_at: now,
    })
}

#[tauri::command]
pub async fn list_saved_panels(state: State<'_, AppState>) -> Result<Vec<SavedPanel>, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        list_saved_panels_conn(&conn)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_saved_panel(
    state: State<'_, AppState>,
    panel_id: i64,
    delete_file: bool,
) -> Result<(), String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let file_path: Option<String> = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            let fp = conn
                .query_row(
                    "SELECT file_path FROM saved_panels WHERE id = ?1",
                    params![panel_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            conn.execute("DELETE FROM saved_panels WHERE id = ?1", params![panel_id])
                .map_err(|e| e.to_string())?;
            fp
        };

        if delete_file {
            if let Some(fp) = file_path {
                let _ = fs::remove_file(fp);
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        get_settings_conn(&conn)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        save_settings_conn(&conn, &settings)?;
        get_settings_conn(&conn)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_stats_summary(state: State<'_, AppState>) -> Result<StatsSummary, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
        get_stats_summary_conn(&conn)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_backup_json(
    state: State<'_, AppState>,
    dest_path: String,
) -> Result<String, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let payload = {
            let conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;
            build_backup_payload(&conn)?
        };
        let json = serde_json::to_string_pretty(&payload)
            .map_err(|e| format!("Failed to serialize backup JSON: {e}"))?;
        fs::write(&dest_path, json).map_err(|e| format!("Failed to write backup JSON: {e}"))?;
        Ok(dest_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_backup_json(
    state: State<'_, AppState>,
    src_path: String,
) -> Result<ImportReport, String> {
    let app_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let content =
            fs::read_to_string(&src_path).map_err(|e| format!("Failed to read backup JSON: {e}"))?;
        let payload: BackupPayload = serde_json::from_str(&content)
            .map_err(|e| format!("Invalid Panelbox backup JSON file: {e}"))?;

        let mut report = ImportReport {
            comics_matched_now: 0,
            comics_queued_for_future_scan: 0,
            favorites_restored: 0,
            settings_restored: false,
        };

        let fav_keys: HashSet<String> = payload
            .favorites
            .iter()
            .map(|t| normalize_title_key(t))
            .collect();

        // Collect all comics from v3 libraries + single_issues + legacy flat comics array
        let mut all_backup_comics: Vec<BackupComic> = Vec::new();
        for lib in &payload.libraries {
            for mut c in lib.comics.clone() {
                if c.library_name.is_none() {
                    c.library_name = Some(lib.name.clone());
                }
                all_backup_comics.push(c);
            }
        }
        all_backup_comics.extend(payload.single_issues.clone());
        all_backup_comics.extend(payload.comics.clone());

        let mut conn = app_state.db.lock().map_err(|_| "DB lock poisoned")?;

        // 1. Restore portable UI & reader settings (never overwrites local machine disk paths)
        apply_portable_settings_conn(&conn, &payload.settings)?;
        report.settings_restored = true;

        // 2. Build title lookup index of comics currently in DB
        let existing_comics: Vec<(i64, String, Option<String>, String)> = {
            let mut stmt = conn
                .prepare(
                    "SELECT c.id, c.title, l.name, c.relative_dir
                     FROM comics c
                     LEFT JOIN libraries l ON l.id = c.library_id",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .map_err(|e| e.to_string())?
                .filter_map(Result::ok)
                .collect();
            rows
        };

        let mut by_title_key: HashMap<String, Vec<(i64, Option<String>, String)>> = HashMap::new();
        for (cid, title, lib_name, rel_dir) in existing_comics {
            by_title_key
                .entry(normalize_title_key(&title))
                .or_default()
                .push((cid, lib_name, rel_dir));
        }

        // 3. Apply stats to matching comic names immediately, or queue for when folders are added later
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        for bc in all_backup_comics {
            let key = normalize_title_key(&bc.title);
            if key.is_empty() {
                continue;
            }
            let is_fav = bc.is_favorite || fav_keys.contains(&key);
            let valid_status = match bc.status.as_str() {
                "completed" | "reading" | "unread" => bc.status.as_str(),
                _ => "unread",
            };

            let matched_ids = find_matching_ids_by_name(&by_title_key, &key, &bc);

            if !matched_ids.is_empty() {
                for cid in matched_ids {
                    tx.execute(
                        "UPDATE comics
                         SET current_page = ?1,
                             page_count = CASE WHEN page_count = 0 THEN ?2 ELSE page_count END,
                             status = ?3,
                             is_favorite = CASE WHEN ?4 = 1 THEN 1 ELSE is_favorite END,
                             last_read_at = COALESCE(?5, last_read_at)
                         WHERE id = ?6",
                        params![
                            bc.current_page,
                            bc.page_count,
                            valid_status,
                            if is_fav { 1 } else { 0 },
                            bc.last_read_at,
                            cid
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                    report.comics_matched_now += 1;
                    if is_fav {
                        report.favorites_restored += 1;
                    }
                }
            } else if bc.current_page > 0 || valid_status != "unread" || is_fav {
                // Queue so when the user adds/scans their folders on a fresh PC, matching titles auto-restore!
                tx.execute(
                    "INSERT OR REPLACE INTO pending_imported_stats (title_key, page_count, current_page, status, is_favorite, last_read_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        key,
                        bc.page_count,
                        bc.current_page,
                        valid_status,
                        if is_fav { 1 } else { 0 },
                        bc.last_read_at
                    ],
                )
                .map_err(|e| e.to_string())?;
                report.comics_queued_for_future_scan += 1;
            }
        }

        tx.commit().map_err(|e| e.to_string())?;
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn find_matching_ids_by_name(
    by_title_key: &HashMap<String, Vec<(i64, Option<String>, String)>>,
    key: &str,
    bc: &BackupComic,
) -> Vec<i64> {
    let Some(candidates) = by_title_key.get(key) else {
        return Vec::new();
    };
    if candidates.len() == 1 {
        return vec![candidates[0].0];
    }
    // Prefer exact library name + subfolder match if duplicates exist
    let exact: Vec<i64> = candidates
        .iter()
        .filter(|(_, lib, rel)| lib.as_deref() == bc.library_name.as_deref() && rel == &bc.relative_dir)
        .map(|(id, _, _)| *id)
        .collect();
    if !exact.is_empty() {
        return exact;
    }
    // Otherwise apply to all comics sharing the exact same title
    candidates.iter().map(|(id, _, _)| *id).collect()
}
