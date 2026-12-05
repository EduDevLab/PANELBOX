use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::ImageFormat;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

pub fn thumb_path(cache_dir: &Path, comic_id: i64) -> PathBuf {
    cache_dir.join(format!("comic_{comic_id}_v2.jpg"))
}

pub fn generate_thumbnail_bytes(raw_image: &[u8]) -> Result<Vec<u8>, String> {
    let img = image::load_from_memory(raw_image)
        .map_err(|e| format!("Failed to decode cover image: {e}"))?;
    let resized = img.resize(440, 660, FilterType::CatmullRom);
    let rgb = resized.to_rgb8();
    let mut buf = Cursor::new(Vec::new());
    let mut encoder = JpegEncoder::new_with_quality(&mut buf, 88);
    encoder
        .encode_image(&rgb)
        .map_err(|e| format!("Failed to encode thumbnail: {e}"))?;
    Ok(buf.into_inner())
}

pub fn save_thumbnail_from_raw(
    cache_dir: &Path,
    comic_id: i64,
    raw_image: &[u8],
) -> Result<Vec<u8>, String> {
    fs::create_dir_all(cache_dir).map_err(|e| format!("Failed to create thumb cache dir: {e}"))?;
    let jpg_bytes = generate_thumbnail_bytes(raw_image)?;
    let dest = thumb_path(cache_dir, comic_id);
    fs::write(&dest, &jpg_bytes).map_err(|e| format!("Failed to write thumbnail: {e}"))?;
    Ok(jpg_bytes)
}

pub fn delete_thumbnail(cache_dir: &Path, comic_id: i64) {
    let _ = fs::remove_file(thumb_path(cache_dir, comic_id));
    let _ = fs::remove_file(cache_dir.join(format!("comic_{comic_id}.jpg")));
}

pub fn crop_and_save_panel_png(
    page_bytes: &[u8],
    norm_x: f64,
    norm_y: f64,
    norm_w: f64,
    norm_h: f64,
    output_path: &Path,
) -> Result<(), String> {
    let img = image::load_from_memory(page_bytes)
        .map_err(|e| format!("Failed to decode source page for crop: {e}"))?;

    let img_w = img.width() as f64;
    let img_h = img.height() as f64;

    let x = (norm_x.clamp(0.0, 1.0) * img_w).round() as u32;
    let y = (norm_y.clamp(0.0, 1.0) * img_h).round() as u32;
    let max_w = img.width().saturating_sub(x);
    let max_h = img.height().saturating_sub(y);
    let w = ((norm_w.clamp(0.0, 1.0) * img_w).round() as u32)
        .max(1)
        .min(max_w.max(1));
    let h = ((norm_h.clamp(0.0, 1.0) * img_h).round() as u32)
        .max(1)
        .min(max_h.max(1));

    if x >= img.width() || y >= img.height() {
        return Err("Crop selection is out of bounds".to_string());
    }

    let cropped = img.crop_imm(x, y, w, h);

    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create panel output directory: {e}"))?;
    }

    cropped
        .save_with_format(output_path, ImageFormat::Png)
        .map_err(|e| format!("Failed to save cropped panel PNG: {e}"))?;

    Ok(())
}

pub fn sanitize_filename(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim().replace(' ', "_");
    if trimmed.is_empty() {
        "panel".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

pub fn sanitize_subfolder(input: &str) -> PathBuf {
    let mut pb = PathBuf::new();
    for segment in input.split(&['/', '\\'][..]) {
        let s = segment.trim();
        if s.is_empty() || s == "." || s == ".." {
            continue;
        }
        let clean: String = s
            .chars()
            .filter(|c| *c != '\0' && *c != ':' && *c != '*' && *c != '?' && *c != '"' && *c != '<' && *c != '>' && *c != '|')
            .collect();
        if !clean.is_empty() {
            pb.push(clean);
        }
    }
    pb
}

pub fn unique_panel_path(dir: &Path, stem: &str) -> PathBuf {
    let candidate = dir.join(format!("{stem}.png"));
    if !candidate.exists() {
        return candidate;
    }
    for i in 2..10000 {
        let numbered = dir.join(format!("{stem}_{i:02}.png"));
        if !numbered.exists() {
            return numbered;
        }
    }
    dir.join(format!("{stem}_{}.png", chrono::Utc::now().timestamp()))
}
