use crate::db::{get_comic_by_id_conn, get_settings_conn, AppState};
use crate::formats::{list_archive_pages, mime_from_name, read_archive_page};
use crate::imaging::{save_thumbnail_from_raw, thumb_path};
use rusqlite::params;
use std::fs;
use std::path::Path;
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Manager, UriSchemeResponder};

pub fn handle_panelbox_protocol_async(
    app: &AppHandle,
    request: tauri::http::Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let path = request.uri().path().trim_start_matches('/').to_string();
    let state = app.state::<AppState>().inner().clone();

    tauri::async_runtime::spawn(async move {
        let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();

        let response = match segments.as_slice() {
            ["thumb", comic_id_str] => {
                if let Ok(comic_id) = comic_id_str.parse::<i64>() {
                    serve_thumbnail_async(state, comic_id).await
                } else {
                    text_response(StatusCode::BAD_REQUEST, "Invalid comic id")
                }
            }
            ["page", comic_id_str, page_idx_str] => {
                if let (Ok(comic_id), Ok(page_idx)) =
                    (comic_id_str.parse::<i64>(), page_idx_str.parse::<usize>())
                {
                    tauri::async_runtime::spawn_blocking(move || {
                        serve_page(&state, comic_id, page_idx)
                    })
                    .await
                    .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "Task error"))
                } else {
                    text_response(StatusCode::BAD_REQUEST, "Invalid page params")
                }
            }
            ["panel", panel_id_str] => {
                if let Ok(panel_id) = panel_id_str.parse::<i64>() {
                    tauri::async_runtime::spawn_blocking(move || serve_saved_panel(&state, panel_id))
                        .await
                        .unwrap_or_else(|_| {
                            text_response(StatusCode::INTERNAL_SERVER_ERROR, "Task error")
                        })
                } else {
                    text_response(StatusCode::BAD_REQUEST, "Invalid panel id")
                }
            }
            ["library-bg", library_id_str] => {
                if let Ok(library_id) = library_id_str.parse::<i64>() {
                    tauri::async_runtime::spawn_blocking(move || {
                        serve_library_bg(&state, library_id)
                    })
                    .await
                    .unwrap_or_else(|_| {
                        text_response(StatusCode::INTERNAL_SERVER_ERROR, "Task error")
                    })
                } else {
                    text_response(StatusCode::BAD_REQUEST, "Invalid library id")
                }
            }
            ["single-issue-bg"] => {
                tauri::async_runtime::spawn_blocking(move || serve_single_issue_bg(&state))
                    .await
                    .unwrap_or_else(|_| {
                        text_response(StatusCode::INTERNAL_SERVER_ERROR, "Task error")
                    })
            }
            _ => text_response(StatusCode::NOT_FOUND, "Unknown panelbox resource"),
        };

        responder.respond(response);
    });
}

async fn serve_thumbnail_async(state: AppState, comic_id: i64) -> Response<Vec<u8>> {
    // Fast path: already cached on disk (no semaphore needed)
    let cached = thumb_path(&state.cache_dir, comic_id);
    if cached.exists() {
        let cached_clone = cached.clone();
        if let Ok(Ok(bytes)) =
            tauri::async_runtime::spawn_blocking(move || fs::read(&cached_clone)).await
        {
            return binary_response(bytes, "image/jpeg", "public, max-age=86400");
        }
    }

    // Throttle heavy on-demand archive decode + resize so scrolling stays silky smooth
    let _permit = match state.thumb_semaphore.clone().acquire_owned().await {
        Ok(p) => p,
        Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "Semaphore closed"),
    };

    tauri::async_runtime::spawn_blocking(move || serve_thumbnail_blocking(&state, comic_id))
        .await
        .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "Thumbnail task failed"))
}

fn serve_thumbnail_blocking(state: &AppState, comic_id: i64) -> Response<Vec<u8>> {
    let cached = thumb_path(&state.cache_dir, comic_id);
    if cached.exists() {
        if let Ok(bytes) = fs::read(&cached) {
            return binary_response(bytes, "image/jpeg", "public, max-age=86400");
        }
    }

    let comic = {
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "DB lock failed"),
        };
        match get_comic_by_id_conn(&conn, comic_id) {
            Ok(Some(c)) => c,
            _ => return text_response(StatusCode::NOT_FOUND, "Comic not found"),
        }
    };

    if comic.format == "pdf" {
        return text_response(StatusCode::NOT_FOUND, "PDF thumbnail not cached yet");
    }

    let pages = match get_or_load_pages(state, comic_id, Path::new(&comic.file_path), &comic.format)
    {
        Ok(p) => p,
        Err(e) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, &e),
    };

    // Opportunistically persist page_count once discovered
    if comic.page_count == 0 && !pages.is_empty() {
        if let Ok(conn) = state.db.lock() {
            let _ = conn.execute(
                "UPDATE comics SET page_count = ?1 WHERE id = ?2 AND page_count = 0",
                params![pages.len() as i64, comic_id],
            );
        }
    }

    let Some(first_entry) = pages.first() else {
        return text_response(StatusCode::NOT_FOUND, "Comic has no image pages");
    };

    let (raw_bytes, _) =
        match read_archive_page(Path::new(&comic.file_path), &comic.format, first_entry) {
            Ok(v) => v,
            Err(e) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, &e),
        };

    match save_thumbnail_from_raw(&state.cache_dir, comic_id, &raw_bytes) {
        Ok(jpg) => binary_response(jpg, "image/jpeg", "public, max-age=86400"),
        Err(_) => binary_response(raw_bytes, "image/jpeg", "public, max-age=3600"),
    }
}

fn serve_page(state: &AppState, comic_id: i64, page_idx: usize) -> Response<Vec<u8>> {
    let comic = {
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "DB lock failed"),
        };
        match get_comic_by_id_conn(&conn, comic_id) {
            Ok(Some(c)) => c,
            _ => return text_response(StatusCode::NOT_FOUND, "Comic not found"),
        }
    };

    let pages = match get_or_load_pages(state, comic_id, Path::new(&comic.file_path), &comic.format)
    {
        Ok(p) => p,
        Err(e) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, &e),
    };

    let Some(entry_name) = pages.get(page_idx) else {
        return text_response(StatusCode::NOT_FOUND, "Page out of range");
    };

    match read_archive_page(Path::new(&comic.file_path), &comic.format, entry_name) {
        Ok((bytes, mime)) => binary_response(bytes, &mime, "public, max-age=3600"),
        Err(e) => text_response(StatusCode::INTERNAL_SERVER_ERROR, &e),
    }
}

fn serve_saved_panel(state: &AppState, panel_id: i64) -> Response<Vec<u8>> {
    let file_path: Option<String> = {
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "DB lock failed"),
        };
        conn.query_row(
            "SELECT file_path FROM saved_panels WHERE id = ?1",
            params![panel_id],
            |r| r.get(0),
        )
        .ok()
    };

    let Some(fp) = file_path else {
        return text_response(StatusCode::NOT_FOUND, "Saved panel not found");
    };

    match fs::read(&fp) {
        Ok(bytes) => binary_response(bytes, "image/png", "public, max-age=86400"),
        Err(_) => text_response(StatusCode::NOT_FOUND, "Saved panel file missing on disk"),
    }
}

fn serve_library_bg(state: &AppState, library_id: i64) -> Response<Vec<u8>> {
    let bg_path: Option<String> = {
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "DB lock failed"),
        };
        conn.query_row(
            "SELECT background_image FROM libraries WHERE id = ?1",
            params![library_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
    };

    serve_bg_file(bg_path.as_deref())
}

fn serve_single_issue_bg(state: &AppState) -> Response<Vec<u8>> {
    let bg_path: String = {
        let conn = match state.db.lock() {
            Ok(c) => c,
            Err(_) => return text_response(StatusCode::INTERNAL_SERVER_ERROR, "DB lock failed"),
        };
        get_settings_conn(&conn)
            .map(|s| s.single_issue_bg_image)
            .unwrap_or_default()
    };

    let opt = if bg_path.trim().is_empty() {
        None
    } else {
        Some(bg_path.as_str())
    };
    serve_bg_file(opt)
}

fn serve_bg_file(path_opt: Option<&str>) -> Response<Vec<u8>> {
    let Some(fp) = path_opt.filter(|s| !s.trim().is_empty()) else {
        return text_response(StatusCode::NOT_FOUND, "No background image configured");
    };
    match fs::read(fp) {
        Ok(bytes) => {
            let mime = mime_from_name(fp);
            binary_response(bytes, &mime, "no-cache")
        }
        Err(_) => text_response(StatusCode::NOT_FOUND, "Background image file not found"),
    }
}

pub fn get_or_load_pages(
    state: &AppState,
    comic_id: i64,
    path: &Path,
    format: &str,
) -> Result<Vec<String>, String> {
    if let Ok(cache) = state.page_index_cache.lock() {
        if let Some(entries) = cache.get(&comic_id) {
            return Ok(entries.clone());
        }
    }
    let pages = list_archive_pages(path, format)?;
    if let Ok(mut cache) = state.page_index_cache.lock() {
        if cache.len() > 64 {
            cache.clear();
        }
        cache.insert(comic_id, pages.clone());
    }
    Ok(pages)
}

fn binary_response(bytes: Vec<u8>, content_type: &str, cache_control: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", content_type)
        .header("Cache-Control", cache_control)
        .header("Access-Control-Allow-Origin", "*")
        .body(bytes)
        .unwrap()
}

fn text_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", "text/plain; charset=utf-8")
        .header("Access-Control-Allow-Origin", "*")
        .body(msg.as_bytes().to_vec())
        .unwrap()
}
