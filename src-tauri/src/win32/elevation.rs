//! Windows elevation, UIPI integrity detection, UAC relaunch, and single-instance handoff.
//! Adapted from SpaceX-Vision/CatCursor PR #17 & PR #12.

#[cfg(windows)]
mod imp {
    use crate::win32::autostart::log_startup_error;
    use std::mem::size_of;
    use std::thread;
    use std::time::Duration;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, HANDLE,
        WAIT_OBJECT_0,
    };
    use windows::Win32::Security::{
        GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TokenElevation,
        TokenIntegrityLevel, SECURITY_MAX_SID_SIZE, TOKEN_ELEVATION, TOKEN_MANDATORY_LABEL,
        TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{
        CreateEventW, CreateMutexW, GetCurrentProcess, OpenEventW, OpenProcess, OpenProcessToken,
        SetEvent, WaitForSingleObject, EVENT_MODIFY_STATE, INFINITE,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
        ShowWindow, SW_RESTORE, SW_SHOW, SW_SHOWNORMAL,
    };

    const SINGLE_INSTANCE_MUTEX: PCWSTR = w!("Local\\CursorXII.SingleInstance");
    const EXIT_REQUEST_EVENT: PCWSTR = w!("Local\\CursorXII.RequestExit");
    const SHOW_REQUEST_EVENT: PCWSTR = w!("Local\\CursorXII.RequestShow");

    pub struct SingleInstanceGuard {
        handle: HANDLE,
    }

    // Mutex is created with `bInitialOwner = false`, so handle lifetime is process-wide and safe to close from any thread.
    unsafe impl Send for SingleInstanceGuard {}

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            if !self.handle.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
                self.handle = HANDLE::default();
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
    /// allowing the new instance to take over cleanly from this instance.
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

    fn signal_named_event(name: PCWSTR) -> bool {
        unsafe {
            let Ok(ev) = OpenEventW(EVENT_MODIFY_STATE, false, name) else {
                return false;
            };
            let ok = SetEvent(ev).is_ok();
            let _ = CloseHandle(ev);
            ok
        }
    }

    fn focus_existing_control_center() {
        let _ = signal_named_event(SHOW_REQUEST_EVENT);
        unsafe {
            for title in [
                w!("Cat cursor — Control Center"),
                w!("Cat cursor — Windows 11 Desktop Pet & Playground"),
                w!("猫咪光标 — 3D 骨骼桌面宠物与互动游乐场"),
                w!("Cat cursor"),
            ] {
                if let Ok(hwnd) = FindWindowW(None, title) {
                    if !hwnd.0.is_null() {
                        let _ = ShowWindow(hwnd, SW_SHOW);
                        let _ = ShowWindow(hwnd, SW_RESTORE);
                        let _ = SetForegroundWindow(hwnd);
                        break;
                    }
                }
            }
        }
    }

    /// Watches `Local\CursorXII.RequestExit` (for non-elevated instances so a newly launched
    /// Administrator instance can cleanly take over even when hidden in the tray) and
    /// `Local\CursorXII.RequestShow` (so duplicate normal launches un-hide the tray window).
    pub fn start_instance_signal_watchers(app: tauri::AppHandle, self_elevated: bool) {
        if !self_elevated {
            let exit_app = app.clone();
            thread::Builder::new()
                .name("win32-exit-handoff".into())
                .spawn(move || unsafe {
                    let Ok(ev) = CreateEventW(None, false, false, EXIT_REQUEST_EVENT) else {
                        return;
                    };
                    if WaitForSingleObject(ev, INFINITE) == WAIT_OBJECT_0 {
                        crate::graceful_handoff_exit(&exit_app);
                    }
                    let _ = CloseHandle(ev);
                })
                .ok();
        }

        thread::Builder::new()
            .name("win32-show-window-signal".into())
            .spawn(move || unsafe {
                let Ok(ev) = CreateEventW(None, false, false, SHOW_REQUEST_EVENT) else {
                    return;
                };
                loop {
                    if WaitForSingleObject(ev, INFINITE) != WAIT_OBJECT_0 {
                        break;
                    }
                    crate::show_control_center_window(&app);
                }
                let _ = CloseHandle(ev);
            })
            .ok();
    }

    /// Acquires the per-session single-instance mutex (`Local\CursorXII.SingleInstance`).
    ///
    /// - When `elevated_takeover` is true (either `--elevated` relaunch or the user manually
    ///   launched the executable via "Run as Administrator"), signals `Local\CursorXII.RequestExit`
    ///   to ask any running non-elevated instance (including one hidden in the tray) to release
    ///   its mutex and exit, waiting up to ~10 seconds before giving up.
    /// - On normal duplicate launches, asks the running instance to show its Control Center.
    pub fn acquire_single_instance(elevated_takeover: bool) -> Option<SingleInstanceGuard> {
        let tries = if elevated_takeover { 250 } else { 1 };
        let mut exit_signaled = false;
        let mut last_err_code: u32 = 0;

        for attempt in 0..tries {
            unsafe {
                match CreateMutexW(None, false, SINGLE_INSTANCE_MUTEX) {
                    Ok(handle) => {
                        if GetLastError() != ERROR_ALREADY_EXISTS {
                            return Some(SingleInstanceGuard { handle });
                        }
                        last_err_code = ERROR_ALREADY_EXISTS.0;
                        let _ = CloseHandle(handle);
                    }
                    Err(err) => {
                        let code = err.code().0 as u32 & 0xFFFF;
                        last_err_code = code;
                        if !elevated_takeover {
                            if code == ERROR_ACCESS_DENIED.0 {
                                // An elevated instance already holds the mutex.
                                focus_existing_control_center();
                            } else {
                                log_startup_error(&format!(
                                    "single-instance CreateMutexW failed (code=0x{:08X}): {err}",
                                    err.code().0 as u32
                                ));
                            }
                            return None;
                        }
                    }
                }
            }

            if elevated_takeover {
                if (!exit_signaled || attempt % 25 == 0) && signal_named_event(EXIT_REQUEST_EVENT) {
                    exit_signaled = true;
                }
                thread::sleep(Duration::from_millis(40));
            }
        }

        if elevated_takeover {
            log_startup_error(&format!(
                "elevated launch timed out waiting for previous instance mutex (last_err={}, exit_signaled={})",
                last_err_code, exit_signaled
            ));
        } else {
            focus_existing_control_center();
        }
        None
    }
}

#[cfg(windows)]
pub use imp::{
    acquire_single_instance, current_integrity_level, foreground_is_higher_integrity, is_elevated,
    relaunch_elevated, start_instance_signal_watchers, SingleInstanceGuard,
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
pub fn start_instance_signal_watchers(_app: tauri::AppHandle, _self_elevated: bool) {}

#[cfg(not(windows))]
pub fn acquire_single_instance(_elevated_takeover: bool) -> Option<SingleInstanceGuard> {
    Some(SingleInstanceGuard)
}
