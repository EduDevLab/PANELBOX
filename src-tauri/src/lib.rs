mod commands;
mod db;
mod formats;
mod imaging;
mod models;
mod protocol;

use db::{init_db, AppState};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::Manager;
use tokio::sync::Semaphore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("panelbox", |ctx, request, responder| {
            protocol::handle_panelbox_protocol_async(ctx.app_handle(), request, responder);
        })
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve Tauri app data directory");
            let db_path = app_data_dir.join("panelbox.db");
            let cache_dir = app_data_dir.join("thumbnails");

            let conn = init_db(&db_path).expect("Failed to initialize Panelbox SQLite database");

            app.manage(AppState {
                db: Arc::new(Mutex::new(conn)),
                cache_dir: Arc::new(cache_dir),
                page_index_cache: Arc::new(Mutex::new(HashMap::new())),
                thumb_semaphore: Arc::new(Semaphore::new(8)),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_libraries,
            commands::add_library,
            commands::rename_library,
            commands::set_library_background,
            commands::delete_library,
            commands::scan_library,
            commands::browse_library,
            commands::list_single_issues,
            commands::list_favorites,
            commands::toggle_favorite,
            commands::open_single_issue,
            commands::remove_single_issue,
            commands::open_comic,
            commands::update_reading_progress,
            commands::set_comic_status,
            commands::get_pdf_data,
            commands::cache_pdf_thumbnail,
            commands::list_panel_subfolders,
            commands::save_archive_panel,
            commands::save_pdf_panel,
            commands::list_saved_panels,
            commands::delete_saved_panel,
            commands::get_settings,
            commands::update_settings,
            commands::get_stats_summary,
            commands::export_backup_json,
            commands::import_backup_json,
        ])
        .run(tauri::generate_context!())
        .expect("Error while running Panelbox");
}
