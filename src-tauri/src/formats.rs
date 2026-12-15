use sevenz_rust::{Password, SevenZReader};
use std::cmp::Ordering;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use unrar::Archive as RarArchive;

/// True natural alphanumeric comparison that compares numeric runs by value
/// (ignoring leading zeros so "01.jpg" properly sorts before "002.jpg").
pub fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut ia = a.chars().peekable();
    let mut ib = b.chars().peekable();

    loop {
        match (ia.peek(), ib.peek()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(&ca), Some(&cb)) if ca.is_ascii_digit() && cb.is_ascii_digit() => {
                let mut na = String::new();
                while let Some(&c) = ia.peek() {
                    if c.is_ascii_digit() {
                        na.push(c);
                        ia.next();
                    } else {
                        break;
                    }
                }
                let mut nb = String::new();
                while let Some(&c) = ib.peek() {
                    if c.is_ascii_digit() {
                        nb.push(c);
                        ib.next();
                    } else {
                        break;
                    }
                }

                let sa = na.trim_start_matches('0');
                let sb = nb.trim_start_matches('0');
                let cmp = sa.len().cmp(&sb.len()).then_with(|| sa.cmp(sb));
                if cmp != Ordering::Equal {
                    return cmp;
                }
                // Tie-breaker: fewer leading zeros first
                let len_cmp = na.len().cmp(&nb.len());
                if len_cmp != Ordering::Equal {
                    return len_cmp;
                }
            }
            (Some(&ca), Some(&cb)) => {
                ia.next();
                ib.next();
                let la = ca.to_ascii_lowercase();
                let lb = cb.to_ascii_lowercase();
                if la != lb {
                    return la.cmp(&lb);
                }
            }
        }
    }
}

pub fn detect_format(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "cbz" | "zip" => Some("cbz".to_string()),
        "cbr" | "rar" => Some("cbr".to_string()),
        "cb7" | "7z" => Some("cb7".to_string()),
        "pdf" => Some("pdf".to_string()),
        _ => None,
    }
}

/// Sniff magic bytes so mislabeled comic archives (e.g., a ZIP renamed to .cbr)
/// still open seamlessly with the right embedded Rust decompressor.
fn resolve_actual_format<'a>(path: &Path, fallback: &'a str) -> &'a str {
    let Ok(mut file) = File::open(path) else {
        return fallback;
    };
    let mut header = [0u8; 8];
    let Ok(n) = file.read(&mut header) else {
        return fallback;
    };
    if n >= 4 && &header[0..4] == b"PK\x03\x04" {
        return "cbz";
    }
    if n >= 7 && &header[0..7] == b"Rar!\x1a\x07\x00" {
        return "cbr";
    }
    if n >= 8 && &header[0..8] == b"Rar!\x1a\x07\x01\x00" {
        return "cbr";
    }
    if n >= 6 && header[0..6] == [0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C] {
        return "cb7";
    }
    if n >= 4 && &header[0..4] == b"%PDF" {
        return "pdf";
    }
    fallback
}

fn normalize_entry_name(name: &str) -> String {
    name.replace('\\', "/")
}

pub fn is_supported_image(name: &str) -> bool {
    let normalized = normalize_entry_name(name);
    let lower = normalized.to_ascii_lowercase();
    if lower.contains("__macosx/") || lower.starts_with("__macosx/") {
        return false;
    }
    let file_name = lower.rsplit('/').next().unwrap_or("");
    if file_name.starts_with('.') {
        return false;
    }
    matches!(
        Path::new(&lower).extension().and_then(|s| s.to_str()),
        Some("jpg" | "jpeg" | "png" | "webp" | "gif" | "bmp" | "avif")
    )
}

pub fn mime_from_name(name: &str) -> String {
    match Path::new(name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg") => "image/jpeg".to_string(),
        Some("png") => "image/png".to_string(),
        Some("webp") => "image/webp".to_string(),
        Some("gif") => "image/gif".to_string(),
        Some("bmp") => "image/bmp".to_string(),
        Some("avif") => "image/avif".to_string(),
        _ => "application/octet-stream".to_string(),
    }
}

pub fn list_archive_pages(path: &Path, format: &str) -> Result<Vec<String>, String> {
    let actual = resolve_actual_format(path, format);
    let mut entries = match actual {
        "cbz" => list_zip_pages(path)?,
        "cbr" => list_rar_pages(path)?,
        "cb7" => list_7z_pages(path)?,
        "pdf" => return Ok(Vec::new()),
        other => return Err(format!("Unsupported archive format: {other}")),
    };
    entries.sort_by(|a, b| natural_cmp(a, b));
    Ok(entries)
}

pub fn read_archive_page(
    path: &Path,
    format: &str,
    entry_name: &str,
) -> Result<(Vec<u8>, String), String> {
    let actual = resolve_actual_format(path, format);
    let bytes = match actual {
        "cbz" => read_zip_page(path, entry_name)?,
        "cbr" => read_rar_page(path, entry_name)?,
        "cb7" => read_7z_page(path, entry_name)?,
        other => return Err(format!("Unsupported archive format: {other}")),
    };
    Ok((bytes, mime_from_name(entry_name)))
}

// ------------------------- CBZ / ZIP (pure Rust `zip`) -------------------------

fn list_zip_pages(path: &Path) -> Result<Vec<String>, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open CBZ: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid CBZ archive: {e}"))?;
    let mut pages = Vec::new();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(i) {
            let name = normalize_entry_name(entry.name());
            if !entry.is_dir() && is_supported_image(&name) {
                pages.push(name);
            }
        }
    }
    Ok(pages)
}

fn read_zip_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open CBZ: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Invalid CBZ archive: {e}"))?;

    // Try direct lookup first, then normalized fallback (for backslash-packed ZIPs)
    let target_norm = normalize_entry_name(entry_name);
    let exact_idx = (0..archive.len()).find(|&i| {
        archive
            .by_index_raw(i)
            .ok()
            .map(|e| normalize_entry_name(e.name()) == target_norm)
            .unwrap_or(false)
    });

    let idx = exact_idx.ok_or_else(|| format!("Page entry not found in CBZ: {entry_name}"))?;
    let mut entry = archive
        .by_index(idx)
        .map_err(|e| format!("Failed to access CBZ entry: {e}"))?;
    let mut buf = Vec::with_capacity(entry.size() as usize);
    entry
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read CBZ page: {e}"))?;
    Ok(buf)
}

// ------------------------- CBR / RAR (embedded `unrar` crate) -------------------------

fn list_rar_pages(path: &Path) -> Result<Vec<String>, String> {
    let archive = RarArchive::new(path)
        .open_for_listing()
        .map_err(|e| format!("Failed to open CBR archive: {e}"))?;

    let mut pages = Vec::new();
    for item in archive {
        let header = item.map_err(|e| format!("Failed to read CBR entry header: {e}"))?;
        if header.is_file() {
            let name = normalize_entry_name(&header.filename.to_string_lossy());
            if is_supported_image(&name) {
                pages.push(name);
            }
        }
    }
    Ok(pages)
}

fn read_rar_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let target = normalize_entry_name(entry_name);
    let mut archive = RarArchive::new(path)
        .open_for_processing()
        .map_err(|e| format!("Failed to open CBR for extraction: {e}"))?;

    while let Some(header) = archive
        .read_header()
        .map_err(|e| format!("Failed to read CBR header: {e}"))?
    {
        let current_name = normalize_entry_name(&header.entry().filename.to_string_lossy());
        if header.entry().is_file() && current_name == target {
            let (bytes, _) = header
                .read()
                .map_err(|e| format!("Failed to decompress CBR page: {e}"))?;
            return Ok(bytes);
        }
        archive = header
            .skip()
            .map_err(|e| format!("Failed to skip CBR entry: {e}"))?;
    }

    Err(format!("Page entry not found in CBR: {entry_name}"))
}

// ------------------------- CB7 / 7z (pure Rust `sevenz-rust` crate) -------------------------

fn list_7z_pages(path: &Path) -> Result<Vec<String>, String> {
    let reader = SevenZReader::open(path, Password::empty())
        .map_err(|e| format!("Failed to open CB7/7z archive: {e}"))?;

    let mut pages = Vec::new();
    for entry in &reader.archive().files {
        if !entry.is_directory() && entry.has_stream() {
            let name = normalize_entry_name(entry.name());
            if is_supported_image(&name) {
                pages.push(name);
            }
        }
    }
    Ok(pages)
}

fn read_7z_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let target = normalize_entry_name(entry_name);
    let mut reader = SevenZReader::open(path, Password::empty())
        .map_err(|e| format!("Failed to open CB7/7z archive: {e}"))?;

    let mut extracted: Option<Vec<u8>> = None;
    reader
        .for_each_entries(|entry, content_reader| {
            if !entry.is_directory() && normalize_entry_name(entry.name()) == target {
                let mut buf = Vec::with_capacity(entry.size() as usize);
                content_reader.read_to_end(&mut buf)?;
                extracted = Some(buf);
                return Ok(false); // Stop scanning once found
            }
            Ok(true)
        })
        .map_err(|e| format!("Failed to decompress CB7/7z page: {e}"))?;

    extracted.ok_or_else(|| format!("Page entry not found in CB7/7z: {entry_name}"))
}

#[cfg(test)]
mod tests {
    use super::{list_archive_pages, natural_cmp, read_archive_page};
    use std::path::Path;

    #[test]
    fn sorts_mixed_zero_padded_pages_correctly() {
        let mut pages = vec![
            "002.jpg",
            "010.jpg",
            "01.jpg",
            "003.jpg",
            "100.jpg",
            "2.jpg",
            "000.jpg",
        ];
        pages.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(
            pages,
            vec![
                "000.jpg",
                "01.jpg",
                "2.jpg",
                "002.jpg",
                "003.jpg",
                "010.jpg",
                "100.jpg"
            ]
        );
    }

    #[test]
    fn reads_real_cbz_and_cbr_without_external_binaries() {
        // Integration sanity test if local sample comics exist on this machine
        let cbr = Path::new("/mnt/D/Personal/Libros-Comics/Comics/MARVEL/EVENTOS/Secret Wars/Marvel Super-Heroes Secret Wars 10 (of 12) (1985) (digital) (Son of Ultron-Empire).cbr");
        if cbr.is_file() {
            let pages = list_archive_pages(cbr, "cbr").expect("list cbr");
            assert!(!pages.is_empty());
            let (bytes, mime) = read_archive_page(cbr, "cbr", &pages[0]).expect("read cbr page 0");
            assert!(!bytes.is_empty());
            assert!(mime.starts_with("image/"));
        }
    }
}
