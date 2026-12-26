//! Windows HKCU Run registry launch-at-startup helper & silent startup error logging (PR #20).

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn log_startup_error(message: &str) {
    let Some(base) = dirs::config_dir() else {
        return;
    };
    let dir: PathBuf = base.join("CursorXII");
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("startup.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(file, "[{ts}] {message}");
    }
}

#[cfg(windows)]
mod imp {
    use windows::core::w;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ, REG_VALUE_TYPE,
    };

    pub fn is_launch_at_startup_enabled() -> bool {
        unsafe {
            let mut key = HKEY::default();
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
                0,
                KEY_QUERY_VALUE,
                &mut key,
            )
            .is_err()
            {
                return false;
            }
            let mut kind = REG_VALUE_TYPE::default();
            let mut len = 0u32;
            let exists = RegQueryValueExW(
                key,
                w!("CursorXII"),
                None,
                Some(&mut kind),
                None,
                Some(&mut len),
            )
            .is_ok()
                && kind == REG_SZ
                && len > 2;
            let _ = RegCloseKey(key);
            exists
        }
    }

    pub fn set_launch_at_startup(enabled: bool) {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        unsafe {
            let mut key = HKEY::default();
            if RegOpenKeyExW(
                HKEY_CURRENT_USER,
                w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
                0,
                KEY_SET_VALUE,
                &mut key,
            )
            .is_err()
            {
                return;
            }

            if enabled {
                let cmd = format!("\"{}\" --minimized --startup", exe.display());
                let wide: Vec<u16> = cmd.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes =
                    std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                let _ = RegSetValueExW(key, w!("CursorXII"), 0, REG_SZ, Some(bytes));
            } else {
                let _ = RegDeleteValueW(key, w!("CursorXII"));
            }

            let _ = RegCloseKey(key);
        }
    }
}

#[cfg(windows)]
pub use imp::{is_launch_at_startup_enabled, set_launch_at_startup};

#[cfg(not(windows))]
pub fn is_launch_at_startup_enabled() -> bool {
    false
}

#[cfg(not(windows))]
pub fn set_launch_at_startup(_enabled: bool) {}
