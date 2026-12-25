#[cfg(windows)]
mod imp {
    use windows::core::w;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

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
                let cmd = format!("\"{}\" --minimized", exe.display());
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
pub use imp::set_launch_at_startup;

#[cfg(not(windows))]
pub fn set_launch_at_startup(_enabled: bool) {}
