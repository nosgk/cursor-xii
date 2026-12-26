use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_PACK_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredAnimalPackDto {
    pub id: String,
    pub filename: String,
    pub base64: String,
    pub imported_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PackMeta {
    id: String,
    filename: String,
    imported_at: u64,
}

fn animals_dir() -> Option<PathBuf> {
    let base = dirs::config_dir()?;
    Some(base.join("CursorXII").join("animals"))
}

fn sanitize_id(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(48)
        .collect();
    if cleaned.is_empty() {
        format!("pet-{}", now_millis())
    } else {
        cleaned
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((n >> 18) & 63) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut table = [255u8; 256];
    for (i, &b) in B64_TABLE.iter().enumerate() {
        table[b as usize] = i as u8;
    }

    let bytes: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if bytes.len() % 4 != 0 {
        return Err("Invalid base64 payload length".to_string());
    }

    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks_exact(4) {
        let a = table[chunk[0] as usize];
        let b = table[chunk[1] as usize];
        if a == 255 || b == 255 {
            return Err("Invalid base64 character".to_string());
        }
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = table[chunk[2] as usize];
            if c == 255 {
                return Err("Invalid base64 character".to_string());
            }
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = table[chunk[3] as usize];
                if d == 255 {
                    return Err("Invalid base64 character".to_string());
                }
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

pub fn save_animal_pack(id: &str, filename: &str, base64_zip: &str) -> Result<String, String> {
    let bytes = decode_base64(base64_zip)?;
    if bytes.len() < 22 || bytes.len() > MAX_PACK_BYTES {
        return Err("ZIP size out of bounds".to_string());
    }
    if !(bytes[0] == 0x50 && bytes[1] == 0x4B && (bytes[2] == 0x03 || bytes[2] == 0x05)) {
        return Err("Invalid ZIP file signature".to_string());
    }

    let safe_id = sanitize_id(id);
    let Some(dir) = animals_dir() else {
        return Err("Unable to resolve config directory".to_string());
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let zip_path = dir.join(format!("{safe_id}.zip"));
    let meta_path = dir.join(format!("{safe_id}.json"));

    fs::write(&zip_path, &bytes).map_err(|e| e.to_string())?;
    let meta = PackMeta {
        id: safe_id.clone(),
        filename: filename.to_string(),
        imported_at: now_millis(),
    };
    if let Ok(meta_json) = serde_json::to_string_pretty(&meta) {
        let _ = fs::write(&meta_path, meta_json);
    }
    Ok(safe_id)
}

pub fn list_animal_packs() -> Vec<StoredAnimalPackDto> {
    let Some(dir) = animals_dir() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("zip") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if bytes.len() < 22 || bytes.len() > MAX_PACK_BYTES {
            continue;
        }

        let meta_path = dir.join(format!("{stem}.json"));
        let meta = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<PackMeta>(&raw).ok());

        out.push(StoredAnimalPackDto {
            id: meta.as_ref().map(|m| m.id.clone()).unwrap_or_else(|| stem.to_string()),
            filename: meta
                .as_ref()
                .map(|m| m.filename.clone())
                .unwrap_or_else(|| format!("{stem}.zip")),
            base64: encode_base64(&bytes),
            imported_at: meta.as_ref().map(|m| m.imported_at).unwrap_or(0),
        });
    }
    out.sort_by_key(|p| p.imported_at);
    out
}

pub fn delete_animal_pack(id: &str) -> Result<(), String> {
    let safe_id = sanitize_id(id);
    let Some(dir) = animals_dir() else {
        return Ok(());
    };
    let _ = fs::remove_file(dir.join(format!("{safe_id}.zip")));
    let _ = fs::remove_file(dir.join(format!("{safe_id}.json")));
    Ok(())
}
