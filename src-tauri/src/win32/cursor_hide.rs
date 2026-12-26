//! Native Win32 system cursor hiding with a zero-overhead crash-recovery guard process
//! (`--guard <parent_handle> <active_event>`) and manual `--restore` recovery flag.
//! Adapted from SpaceX-Vision/CatCursor `Windows/native/laser.h`.

#[cfg(windows)]
mod imp {
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{
        CloseHandle, BOOL, HANDLE, HINSTANCE, WAIT_OBJECT_0,
    };
    use windows::Win32::Security::SECURITY_ATTRIBUTES;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::{
        CreateEventW, CreateProcessW, GetCurrentProcessId, OpenProcess, ResetEvent, SetEvent,
        WaitForSingleObject, CREATE_NO_WINDOW, INFINITE, PROCESS_INFORMATION,
        PROCESS_SYNCHRONIZE, STARTUPINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CopyIcon, CreateCursor, DestroyCursor, SetSystemCursor, SystemParametersInfoW, HCURSOR,
        HICON, OCR_APPSTARTING, OCR_CROSS, OCR_HAND, OCR_IBEAM, OCR_NO, OCR_NORMAL, OCR_SIZEALL,
        OCR_SIZENESW, OCR_SIZENS, OCR_SIZENWSE, OCR_SIZEWE, OCR_WAIT, SPIF_SENDCHANGE,
        SPI_SETCURSORS, SYSTEM_CURSOR_ID,
    };

    static HIDDEN: AtomicBool = AtomicBool::new(false);
    static GENERATION: AtomicU64 = AtomicU64::new(0);
    static ACTIVE_EVENT: AtomicUsize = AtomicUsize::new(0);
    static GUARD_SPAWNED: AtomicBool = AtomicBool::new(false);

    const CURSOR_IDS: &[SYSTEM_CURSOR_ID] = &[
        OCR_NORMAL,
        OCR_IBEAM,
        OCR_HAND,
        OCR_WAIT,
        OCR_APPSTARTING,
        OCR_CROSS,
        OCR_SIZEALL,
        OCR_SIZENWSE,
        OCR_SIZENESW,
        OCR_SIZEWE,
        OCR_SIZENS,
        OCR_NO,
    ];

    unsafe fn restore_scheme_unconditional() -> bool {
        SystemParametersInfoW(SPI_SETCURSORS, 0, None, SPIF_SENDCHANGE).is_ok()
    }

    fn parse_handle_arg(raw: &str) -> Option<HANDLE> {
        let stripped = raw.strip_prefix("0x").or_else(|| raw.strip_prefix("0X"));
        let val = if let Some(hex) = stripped {
            usize::from_str_radix(hex, 16).ok()?
        } else {
            raw.parse::<usize>().ok()?
        };
        if val == 0 {
            None
        } else {
            Some(HANDLE(val as *mut _))
        }
    }

    /// Handles `--restore` and `--guard <parent> <active>` CLI flags before Tauri initializes.
    /// Returns `Some(exit_code)` when handled so the process exits immediately.
    pub fn handle_cli_flags() -> Option<i32> {
        let args: Vec<String> = std::env::args().collect();
        if args.iter().any(|a| a == "--restore") {
            let ok = unsafe { restore_scheme_unconditional() };
            return Some(if ok { 0 } else { 1 });
        }
        if let Some(pos) = args.iter().position(|a| a == "--guard") {
            if args.len() >= pos + 3 {
                if let (Some(parent), Some(active)) = (
                    parse_handle_arg(&args[pos + 1]),
                    parse_handle_arg(&args[pos + 2]),
                ) {
                    unsafe {
                        // Wait until the parent exits; if `active` is still signaled, the parent
                        // died while system cursors were hidden -> restore them immediately!
                        if WaitForSingleObject(parent, INFINITE) == WAIT_OBJECT_0
                            && WaitForSingleObject(active, 0) == WAIT_OBJECT_0
                        {
                            let _ = restore_scheme_unconditional();
                        }
                        let _ = CloseHandle(parent);
                        let _ = CloseHandle(active);
                    }
                    return Some(0);
                }
            }
            return Some(1);
        }
        None
    }

    /// Lazily spawns the lightweight inherited-handle crash guard process the first time
    /// system cursors are replaced. Even if Task Manager kills the main app, the guard wakes
    /// immediately and calls `SPI_SETCURSORS` if cursors were hidden.
    unsafe fn ensure_guard() {
        if GUARD_SPAWNED.swap(true, Ordering::SeqCst) {
            return;
        }
        let Ok(exe) = std::env::current_exe() else {
            return;
        };

        let sa = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: std::ptr::null_mut(),
            bInheritHandle: BOOL(1),
        };

        let Ok(active) = CreateEventW(Some(&sa), true, false, PCWSTR::null()) else {
            return;
        };
        let Ok(parent) = OpenProcess(PROCESS_SYNCHRONIZE, true, GetCurrentProcessId()) else {
            let _ = CloseHandle(active);
            return;
        };

        let exe_str = exe.as_os_str().to_string_lossy();
        let exe_wide: Vec<u16> = exe_str.encode_utf16().chain(std::iter::once(0)).collect();
        let cmd_str = format!(
            "\"{}\" --guard 0x{:x} 0x{:x}",
            exe_str, parent.0 as usize, active.0 as usize
        );
        let mut cmd_wide: Vec<u16> = cmd_str.encode_utf16().chain(std::iter::once(0)).collect();

        let si = STARTUPINFOW {
            cb: size_of::<STARTUPINFOW>() as u32,
            ..Default::default()
        };
        let mut pi = PROCESS_INFORMATION::default();

        let spawned = CreateProcessW(
            PCWSTR::from_raw(exe_wide.as_ptr()),
            PWSTR::from_raw(cmd_wide.as_mut_ptr()),
            None,
            None,
            true,
            CREATE_NO_WINDOW,
            None,
            PCWSTR::null(),
            &si,
            &mut pi,
        )
        .is_ok();

        let _ = CloseHandle(parent);
        if spawned {
            let _ = CloseHandle(pi.hThread);
            let _ = CloseHandle(pi.hProcess);
            ACTIVE_EVENT.store(active.0 as usize, Ordering::Release);
        } else {
            let _ = CloseHandle(active);
        }
    }

    unsafe fn signal_active_event(active: bool) {
        let raw = ACTIVE_EVENT.load(Ordering::Acquire);
        if raw == 0 {
            return;
        }
        let h = HANDLE(raw as *mut _);
        if active {
            let _ = SetEvent(h);
        } else {
            let _ = ResetEvent(h);
        }
    }

    pub fn generation() -> u64 {
        GENERATION.load(Ordering::Acquire)
    }

    pub fn set_hidden(hide: bool) {
        if hide {
            if HIDDEN.swap(true, Ordering::SeqCst) {
                return;
            }
            unsafe {
                ensure_guard();
                signal_active_event(true);

                let hinst = GetModuleHandleW(None)
                    .map(|m| HINSTANCE(m.0))
                    .unwrap_or_default();
                let and_mask: [u8; 4] = [0xFF, 0xFF, 0xFF, 0xFF];
                let xor_mask: [u8; 4] = [0x00, 0x00, 0x00, 0x00];
                let Ok(blank) = CreateCursor(
                    hinst,
                    0,
                    0,
                    1,
                    1,
                    and_mask.as_ptr() as *const _,
                    xor_mask.as_ptr() as *const _,
                ) else {
                    signal_active_event(false);
                    HIDDEN.store(false, Ordering::SeqCst);
                    return;
                };

                for &cid in CURSOR_IDS {
                    if let Ok(dup_icon) = CopyIcon(HICON(blank.0)) {
                        let _ = SetSystemCursor(HCURSOR(dup_icon.0), cid);
                    }
                }
                let _ = DestroyCursor(blank);
            }
            GENERATION.fetch_add(1, Ordering::Release);
        } else {
            restore_system_cursors();
        }
    }

    pub fn restore_system_cursors() {
        if HIDDEN.swap(false, Ordering::SeqCst) {
            unsafe {
                let _ = restore_scheme_unconditional();
                signal_active_event(false);
            }
            GENERATION.fetch_add(1, Ordering::Release);
        }
    }
}

#[cfg(windows)]
pub use imp::{generation, handle_cli_flags, restore_system_cursors, set_hidden};

#[cfg(not(windows))]
pub fn generation() -> u64 {
    0
}

#[cfg(not(windows))]
pub fn handle_cli_flags() -> Option<i32> {
    None
}

#[cfg(not(windows))]
pub fn set_hidden(_hide: bool) {}

#[cfg(not(windows))]
pub fn restore_system_cursors() {}
