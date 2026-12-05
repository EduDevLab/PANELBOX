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

fn default_accent_color_val() -> String {
    "#3b82f6".to_string()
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
    pub is_favorite: bool,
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
    #[serde(default = "default_accent_color_val")]
    pub accent_color: String,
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
    pub total_favorites: i64,
    pub by_library: Vec<LibraryStat>,
}

/// Portable UI/reader settings stored in JSON backup (no machine-specific disk paths).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableSettings {
    #[serde(default = "default_fit_mode_val")]
    pub default_fit_mode: String,
    #[serde(default = "default_grid_zoom_val")]
    pub grid_zoom: i64,
    #[serde(default = "default_bg_blur_val")]
    pub reader_bg_blur: i64,
    #[serde(default = "default_accent_color_val")]
    pub accent_color: String,
}

/// Path-free library structure + stats snapshot.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupLibrary {
    pub name: String,
    #[serde(default)]
    pub subfolders: Vec<String>,
    #[serde(default)]
    pub comic_count: i64,
    #[serde(default)]
    pub completed_count: i64,
    #[serde(default)]
    pub comics: Vec<BackupComic>,
}

/// Path-free comic statistics & progress matched by comic title on import.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupComic {
    pub title: String,
    #[serde(default)]
    pub library_name: Option<String>,
    #[serde(default)]
    pub relative_dir: String,
    #[serde(default)]
    pub format: String,
    #[serde(default)]
    pub page_count: i64,
    #[serde(default)]
    pub current_page: i64,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub is_favorite: bool,
    #[serde(default)]
    pub last_read_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPanel {
    pub comic_title: String,
    pub page_number: i64,
    #[serde(default)]
    pub subfolder: String,
    #[serde(default)]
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
    pub settings: PortableSettings,
    pub stats_summary: StatsSummary,
    #[serde(default)]
    pub libraries: Vec<BackupLibrary>,
    #[serde(default)]
    pub single_issues: Vec<BackupComic>,
    #[serde(default)]
    pub favorites: Vec<String>,
    /// Legacy flat comics field (accepted on import for backward compatibility, omitted on v3 export)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub comics: Vec<BackupComic>,
    #[serde(default)]
    pub saved_panels: Vec<BackupPanel>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub comics_matched_now: usize,
    pub comics_queued_for_future_scan: usize,
    pub favorites_restored: usize,
    pub settings_restored: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub library_id: i64,
    pub comics_found: usize,
    pub comics_removed: usize,
}
