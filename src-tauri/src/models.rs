use serde::{Deserialize, Serialize};

fn default_fit_mode_val() -> String {
    "fit-width".to_string()
}

fn default_grid_zoom_val() -> i64 {
    100
}

fn default_bg_blur_val() -> i64 {
    20
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Library {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub background_image: Option<String>,
    pub created_at: String,
    pub last_scanned_at: Option<String>,
    pub comic_count: i64,
    pub completed_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comic {
    pub id: i64,
    pub library_id: Option<i64>,
    pub file_path: String,
    pub relative_dir: String,
    pub title: String,
    pub format: String,
    pub page_count: i64,
    pub current_page: i64,
    pub status: String,
    pub file_size: i64,
    pub last_read_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderItem {
    pub name: String,
    pub relative_path: String,
    pub comic_count: i64,
    pub completed_count: i64,
    pub cover_comic_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryBrowseResult {
    pub folders: Vec<FolderItem>,
    pub comics: Vec<Comic>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPanel {
    pub id: i64,
    pub comic_id: Option<i64>,
    pub comic_title: String,
    pub page_number: i64,
    pub file_path: String,
    pub subfolder: String,
    pub label: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub panels_base_dir: String,
    #[serde(default = "default_fit_mode_val")]
    pub default_fit_mode: String,
    #[serde(default = "default_grid_zoom_val")]
    pub grid_zoom: i64,
    #[serde(default)]
    pub single_issue_bg_image: String,
    #[serde(default = "default_bg_blur_val")]
    pub reader_bg_blur: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStat {
    pub library_id: Option<i64>,
    pub library_name: String,
    pub total: i64,
    pub completed: i64,
    pub reading: i64,
    pub unread: i64,
    pub completion_percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsSummary {
    pub total_comics: i64,
    pub completed_comics: i64,
    pub reading_comics: i64,
    pub unread_comics: i64,
    pub overall_completion_percent: f64,
    pub total_saved_panels: i64,
    pub by_library: Vec<LibraryStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupLibrary {
    pub name: String,
    pub path: String,
    #[serde(default)]
    pub background_image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupComic {
    pub file_path: String,
    pub library_name: Option<String>,
    pub relative_dir: String,
    pub title: String,
    pub format: String,
    pub page_count: i64,
    pub current_page: i64,
    pub status: String,
    pub last_read_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPanel {
    pub comic_title: String,
    pub page_number: i64,
    pub file_path: String,
    pub subfolder: String,
    pub label: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPayload {
    pub schema_version: u32,
    pub app_name: String,
    pub app_version: String,
    pub exported_at: String,
    pub settings: AppSettings,
    pub stats_summary: StatsSummary,
    pub libraries: Vec<BackupLibrary>,
    pub comics: Vec<BackupComic>,
    pub saved_panels: Vec<BackupPanel>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub libraries_imported: usize,
    pub libraries_existing: usize,
    pub comics_updated: usize,
    pub comics_skipped: usize,
    pub panels_imported: usize,
    pub settings_restored: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub library_id: i64,
    pub comics_found: usize,
    pub comics_removed: usize,
}
