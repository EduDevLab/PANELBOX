use std::cmp::Ordering;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::process::Command;

fn silent_command(program: &str) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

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

pub fn is_supported_image(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if lower.contains("__macosx/") || lower.starts_with("__macosx/") {
        return false;
    }
    let file_name = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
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
    let mut entries = match format {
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
    let bytes = match format {
        "cbz" => read_zip_page(path, entry_name)?,
        "cbr" => read_rar_page(path, entry_name)?,
        "cb7" => read_7z_page(path, entry_name)?,
        other => return Err(format!("Unsupported archive format: {other}")),
    };
    Ok((bytes, mime_from_name(entry_name)))
}

fn list_zip_pages(path: &Path) -> Result<Vec<String>, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open CBZ: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Invalid CBZ archive: {e}"))?;
    let mut pages = Vec::new();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(i) {
            let name = entry.name().to_string();
            if !entry.is_dir() && is_supported_image(&name) {
                pages.push(name);
            }
        }
    }
    Ok(pages)
}

fn read_zip_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let file = File::open(path).map_err(|e| format!("Failed to open CBZ: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Invalid CBZ archive: {e}"))?;
    let mut entry = archive
        .by_name(entry_name)
        .map_err(|e| format!("Page entry not found: {e}"))?;
    let mut buf = Vec::with_capacity(entry.size() as usize);
    entry
        .read_to_end(&mut buf)
        .map_err(|e| format!("Failed to read CBZ page: {e}"))?;
    Ok(buf)
}

fn list_rar_pages(path: &Path) -> Result<Vec<String>, String> {
    let output = silent_command("unrar")
        .arg("lb")
        .arg("--")
        .arg(path)
        .output();

    if let Ok(out) = output {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let pages: Vec<String> = stdout
                .lines()
                .map(|l| l.trim().to_string())
                .filter(|l| !l.is_empty() && is_supported_image(l))
                .collect();
            return Ok(pages);
        }
    }
    // Fallback to 7z if unrar failed or is not installed
    list_7z_pages(path)
}

fn read_rar_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let output = silent_command("unrar")
        .arg("p")
        .arg("-inul")
        .arg("--")
        .arg(path)
        .arg(entry_name)
        .output();

    if let Ok(out) = output {
        if out.status.success() && !out.stdout.is_empty() {
            return Ok(out.stdout);
        }
    }
    read_7z_page(path, entry_name)
}

fn list_7z_pages(path: &Path) -> Result<Vec<String>, String> {
    let out = silent_command("7z")
        .arg("l")
        .arg("-slt")
        .arg("--")
        .arg(path)
        .output()
        .map_err(|e| format!("Failed to invoke 7z: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "7z failed to list archive: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }

    let stdout = String::from_utf8_lossy(&out.stdout);
    let mut pages = Vec::new();
    let mut current_path: Option<String> = None;
    let mut is_folder = false;

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if let Some(p) = current_path.take() {
                if !is_folder && is_supported_image(&p) {
                    pages.push(p);
                }
            }
            is_folder = false;
        } else if let Some(rest) = trimmed.strip_prefix("Path = ") {
            current_path = Some(rest.to_string());
        } else if trimmed == "Folder = +" {
            is_folder = true;
        }
    }
    if let Some(p) = current_path.take() {
        if !is_folder && is_supported_image(&p) {
            pages.push(p);
        }
    }
    Ok(pages)
}

fn read_7z_page(path: &Path, entry_name: &str) -> Result<Vec<u8>, String> {
    let out = silent_command("7z")
        .arg("x")
        .arg("-so")
        .arg("--")
        .arg(path)
        .arg(entry_name)
        .output()
        .map_err(|e| format!("Failed to invoke 7z: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "7z failed to extract page: {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::natural_cmp;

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
}
