//! Windows elevation, UIPI integrity detection, UAC relaunch, and single-instance mutex.
//! Adapted from SpaceX-Vision/CatCursor PR #17 & PR #12.

#[cfg(windows)]
mod imp {
    use std::mem::size_of;
    use std::thread;
    use std::time::Duration;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
    use windows::Win32::Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenElevation,
        TokenIntegrityLevel, SECURITY_MAX_SID_SIZE, TOKEN_ELEVATION, TOKEN_MANDATORY_LABEL,
        TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{
        CreateMutexW, GetCurrentProcess, OpenProcess, OpenProcessToken,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
        ShowWindow, SW_RESTORE, SW_SHOWNORMAL,
    };

    pub struct SingleInstanceGuard {
        handle: HANDLE,
    }

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            if !self.handle.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
            }
        }
    }

    pub fn is_elevated() -> bool {
        unsafe {
            let mut token = HANDLE::default();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
                return false;
            }
            let mut elevation = TOKEN_ELEVATION::default();
            let mut ret_len = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                Some(&mut elevation as *mut _ as *mut _),
                size_of::<TOKEN_ELEVATION>() as u32,
                &mut ret_len,
            )
            .is_ok();
            let _ = CloseHandle(token);
            ok && elevation.TokenIsElevated != 0
        }
    }

    unsafe fn process_integrity_level(process: HANDLE) -> u32 {
        let mut token = HANDLE::default();
        if OpenProcessToken(process, TOKEN_QUERY, &mut token).is_err() {
            return 0;
        }
        const BUF_LEN: usize = size_of::<TOKEN_MANDATORY_LABEL>() + SECURITY_MAX_SID_SIZE as usize;
        let mut buf = [0u64; BUF_LEN.div_ceil(8)];
        let mut ret_len = 0u32;
        let mut level = 0u32;
        if GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buf.as_mut_ptr() as *mut _),
            (buf.len() * 8) as u32,
            &mut ret_len,
        )
        .is_ok()
        {
            let label = &*(buf.as_ptr() as *const TOKEN_MANDATORY_LABEL);
            let sid = label.Label.Sid;
            if !sid.0.is_null() {
                let count_ptr = GetSidSubAuthorityCount(sid);
                if !count_ptr.is_null() {
                    let count = *count_ptr;
                    if count > 0 {
                        let sub = GetSidSubAuthority(sid, (count - 1) as u32);
                        if !sub.is_null() {
                            level = *sub;
                        }
                    }
                }
            }
        }
        let _ = CloseHandle(token);
        level
    }

    pub fn current_integrity_level() -> u32 {
        unsafe { process_integrity_level(GetCurrentProcess()) }
    }

    /// Returns true if the current foreground window belongs to a higher-integrity (elevated)
    /// process than `self_il`, in which case Windows UIPI blocks low-level/raw input delivery.
    pub fn foreground_is_higher_integrity(self_il: u32) -> bool {
        if self_il == 0 {
            return false;
        }
        unsafe {
            let fg = GetForegroundWindow();
            if fg.0.is_null() {
                return false;
            }
            let mut pid = 0u32;
            let _ = GetWindowThreadProcessId(fg, Some(&mut pid as *mut u32));
            if pid == 0 {
                return false;
            }
            let Ok(proc_handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            let level = process_integrity_level(proc_handle);
            let _ = CloseHandle(proc_handle);
            level > self_il
        }
    }

    /// Relaunches the current executable with UAC elevation (`runas`) and `--elevated`,
    /// allowing the new instance to wait briefly for this instance's single-instance mutex.
    pub fn relaunch_elevated() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_wide: Vec<u16> = exe
            .as_os_str()
            .to_string_lossy()
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();

        unsafe {
            let mut info = SHELLEXECUTEINFOW {
                cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI,
                lpVerb: w!("runas"),
                lpFile: PCWSTR::from_raw(exe_wide.as_ptr()),
                lpParameters: w!("--elevated"),
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };

            if ShellExecuteExW(&mut info).is_ok() {
                if !info.hProcess.is_invalid() {
                    let _ = CloseHandle(info.hProcess);
                }
                Ok(())
            } else {
                Err("UAC elevation was cancelled or failed".to_string())
            }
        }
    }

    fn focus_existing_control_center() {
        unsafe {
            for title in [w!("Cat cursor — Control Center"), w!("Cat cursor")] {
                if let Ok(hwnd) = FindWindowW(None, title) {
                    if !hwnd.0.is_null() {
                        let _ = ShowWindow(hwnd, SW_RESTORE);
                        let _ = SetForegroundWindow(hwnd);
                        break;
                    }
                }
            }
        }
    }

    /// Acquires the per-session single-instance mutex (`Local\CursorXII.SingleInstance`).
    /// When `wait_for_previous` is true (`--elevated`), waits up to ~6 seconds for the
    /// outgoing instance to exit and release its mutex.
    pub fn acquire_single_instance(wait_for_previous: bool) -> Option<SingleInstanceGuard> {
        let tries = if wait_for_previous { 150 } else { 1 };
        for _ in 0..tries {
            unsafe {
                let Ok(handle) = CreateMutexW(None, false, w!("Local\\CursorXII.SingleInstance"))
                else {
                    return None;
                };
                if GetLastError() != ERROR_ALREADY_EXISTS {
                    return Some(SingleInstanceGuard { handle });
                }
                let _ = CloseHandle(handle);
            }
            if wait_for_previous {
                thread::sleep(Duration::from_millis(40));
            }
        }
        if !wait_for_previous {
            focus_existing_control_center();
        }
        None
    }
}

#[cfg(windows)]
pub use imp::{
    acquire_single_instance, current_integrity_level, foreground_is_higher_integrity, is_elevated,
    relaunch_elevated, SingleInstanceGuard,
};

#[cfg(not(windows))]
pub struct SingleInstanceGuard;

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    false
}

#[cfg(not(windows))]
pub fn current_integrity_level() -> u32 {
    0
}

#[cfg(not(windows))]
pub fn foreground_is_higher_integrity(_self_il: u32) -> bool {
    false
}

#[cfg(not(windows))]
pub fn relaunch_elevated() -> Result<(), String> {
    Err("Elevation is only supported on Windows".to_string())
}

#[cfg(not(windows))]
pub fn acquire_single_instance(_wait_for_previous: bool) -> Option<SingleInstanceGuard> {
    Some(SingleInstanceGuard)
}
