//! Native Win32 system cursor hiding with a zero-overhead crash-recovery guard process
//! (`--guard <parent_handle> <active_event>`) and manual `--restore` recovery flag.
//! Enhanced with explorer.exe parent reparenting (P3-2) so the recovery guard survives
//! process-tree termination, plus unified coordination with `cursor_composite`.

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
    use std::sync::Mutex;
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::{
        CloseHandle, DuplicateHandle, BOOL, DUPLICATE_SAME_ACCESS, HANDLE, HINSTANCE, WAIT_OBJECT_0,
    };
    use windows::Win32::Security::SECURITY_ATTRIBUTES;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::{
        CreateEventW, CreateProcessW, DeleteProcThreadAttributeList, GetCurrentProcess,
        GetCurrentProcessId, InitializeProcThreadAttributeList, OpenProcess, ResetEvent, SetEvent,
        UpdateProcThreadAttribute, WaitForSingleObject, CREATE_NO_WINDOW,
        EXTENDED_STARTUPINFO_PRESENT, INFINITE, LPPROC_THREAD_ATTRIBUTE_LIST,
        PROCESS_CREATE_PROCESS, PROCESS_DUP_HANDLE, PROCESS_INFORMATION, PROCESS_SYNCHRONIZE,
        PROC_THREAD_ATTRIBUTE_PARENT_PROCESS, STARTUPINFOEXW, STARTUPINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CopyIcon, CreateCursor, DestroyCursor, GetShellWindow, GetWindowThreadProcessId,
        SetSystemCursor, SystemParametersInfoW, HCURSOR, HICON, OCR_APPSTARTING, OCR_CROSS,
        OCR_HAND, OCR_IBEAM, OCR_NO, OCR_NORMAL, OCR_SIZEALL, OCR_SIZENESW, OCR_SIZENS,
        OCR_SIZENWSE, OCR_SIZEWE, OCR_WAIT, SPIF_SENDCHANGE, SPI_SETCURSORS, SYSTEM_CURSOR_ID,
    };

    static CURSOR_LOCK: Mutex<()> = Mutex::new(());
    static HIDDEN: AtomicBool = AtomicBool::new(false);
    static COMPOSITE_ACTIVE: AtomicBool = AtomicBool::new(false);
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

    /// Unconditionally reloads the active Windows cursor scheme from the registry.
    ///
    /// # Safety
    /// Calls Win32 `SystemParametersInfoW(SPI_SETCURSORS, ...)` directly.
    pub unsafe fn restore_scheme_unconditional() -> bool {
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
                        // died while system cursors were replaced -> restore them immediately!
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

    /// Attempts to spawn `--guard` reparented under `explorer.exe` via `PROC_THREAD_ATTRIBUTE_PARENT_PROCESS`
    /// so even external process-tree kills cannot suppress cursor recovery.
    /// Falls back cleanly to standard child `CreateProcessW` if shell reparenting is unavailable.
    unsafe fn try_spawn_reparented_guard(
        exe_wide: &[u16],
        exe_str: &str,
        parent: HANDLE,
        active: HANDLE,
    ) -> bool {
        let shell_hwnd = GetShellWindow();
        if shell_hwnd.0.is_null() {
            return false;
        }
        let mut shell_pid: u32 = 0;
        let _ = GetWindowThreadProcessId(shell_hwnd, Some(&mut shell_pid as *mut u32));
        if shell_pid == 0 {
            return false;
        }
        let Ok(shell_proc) = OpenProcess(
            PROCESS_CREATE_PROCESS | PROCESS_DUP_HANDLE,
            false,
            shell_pid,
        ) else {
            return false;
        };

        // Duplicate `parent` and `active` into `shell_proc` with bInheritHandle=true so the
        // reparented child process inherits valid handle values!
        let cur_proc = GetCurrentProcess();
        let mut dup_parent = HANDLE::default();
        let mut dup_active = HANDLE::default();
        let ok_dup1 = DuplicateHandle(
            cur_proc,
            parent,
            shell_proc,
            &mut dup_parent,
            0,
            true,
            DUPLICATE_SAME_ACCESS,
        )
        .is_ok();
        let ok_dup2 = ok_dup1
            && DuplicateHandle(
                cur_proc,
                active,
                shell_proc,
                &mut dup_active,
                0,
                true,
                DUPLICATE_SAME_ACCESS,
            )
            .is_ok();
        if !ok_dup2 {
            let _ = CloseHandle(shell_proc);
            return false;
        }

        let mut attr_size: usize = 0;
        let _ = InitializeProcThreadAttributeList(
            LPPROC_THREAD_ATTRIBUTE_LIST::default(),
            1,
            0,
            &mut attr_size,
        );
        if attr_size == 0 {
            let _ = CloseHandle(shell_proc);
            return false;
        }

        let mut attr_buf = vec![0u8; attr_size];
        let attr_list = LPPROC_THREAD_ATTRIBUTE_LIST(attr_buf.as_mut_ptr() as *mut c_void);
        if InitializeProcThreadAttributeList(attr_list, 1, 0, &mut attr_size).is_err() {
            let _ = CloseHandle(shell_proc);
            return false;
        }

        let mut shell_handle_val = shell_proc;
        let upd_ok = UpdateProcThreadAttribute(
            attr_list,
            0,
            PROC_THREAD_ATTRIBUTE_PARENT_PROCESS as usize,
            Some(&mut shell_handle_val as *mut HANDLE as *const c_void),
            size_of::<HANDLE>(),
            None,
            None,
        )
        .is_ok();

        let mut spawned = false;
        if upd_ok {
            let cmd_str = format!(
                "\"{}\" --guard 0x{:x} 0x{:x}",
                exe_str, dup_parent.0 as usize, dup_active.0 as usize
            );
            let mut cmd_wide: Vec<u16> = cmd_str.encode_utf16().chain(std::iter::once(0)).collect();
            let mut si_ex = STARTUPINFOEXW::default();
            si_ex.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
            si_ex.lpAttributeList = attr_list;
            let mut pi = PROCESS_INFORMATION::default();
            if CreateProcessW(
                PCWSTR::from_raw(exe_wide.as_ptr()),
                PWSTR::from_raw(cmd_wide.as_mut_ptr()),
                None,
                None,
                true,
                CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT,
                None,
                PCWSTR::null(),
                &si_ex.StartupInfo,
                &mut pi,
            )
            .is_ok()
            {
                let _ = CloseHandle(pi.hThread);
                let _ = CloseHandle(pi.hProcess);
                spawned = true;
            }
        }

        DeleteProcThreadAttributeList(attr_list);
        let _ = CloseHandle(shell_proc);
        spawned
    }

    /// Lazily spawns the lightweight inherited-handle crash guard process the first time
    /// system cursors are replaced (either hidden or panel-composited).
    pub unsafe fn ensure_guard() {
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

        // Try explorer.exe reparenting first, fallback to direct child process
        let mut spawned = try_spawn_reparented_guard(&exe_wide, &exe_str, parent, active);
        if !spawned {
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
            spawned = CreateProcessW(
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
            if spawned {
                let _ = CloseHandle(pi.hThread);
                let _ = CloseHandle(pi.hProcess);
            }
        }

        let _ = CloseHandle(parent);
        if spawned {
            ACTIVE_EVENT.store(active.0 as usize, Ordering::Release);
        } else {
            let _ = CloseHandle(active);
        }
    }

    unsafe fn refresh_guard_event() {
        let dirty = HIDDEN.load(Ordering::Acquire) || COMPOSITE_ACTIVE.load(Ordering::Acquire);
        let raw = ACTIVE_EVENT.load(Ordering::Acquire);
        if raw == 0 {
            return;
        }
        let h = HANDLE(raw as *mut _);
        if dirty {
            let _ = SetEvent(h);
        } else {
            let _ = ResetEvent(h);
        }
    }

    pub fn generation() -> u64 {
        GENERATION.load(Ordering::Acquire)
    }

    pub fn bump_generation() {
        GENERATION.fetch_add(1, Ordering::Release);
    }

    pub fn is_hidden() -> bool {
        HIDDEN.load(Ordering::Acquire)
    }

    pub fn set_composite_flag(active: bool) {
        let _lock = CURSOR_LOCK.lock().unwrap();
        unsafe {
            if active {
                ensure_guard();
            }
            COMPOSITE_ACTIVE.store(active, Ordering::Release);
            refresh_guard_event();
        }
    }

    pub fn set_hidden(hide: bool) {
        let _lock = CURSOR_LOCK.lock().unwrap();
        if hide {
            if HIDDEN.swap(true, Ordering::SeqCst) {
                return;
            }
            // Clear composite flag if transitioning directly to blank-hide
            COMPOSITE_ACTIVE.store(false, Ordering::Release);
            unsafe {
                ensure_guard();
                refresh_guard_event();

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
                    HIDDEN.store(false, Ordering::SeqCst);
                    refresh_guard_event();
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
        } else if HIDDEN.swap(false, Ordering::SeqCst) {
            unsafe {
                let _ = restore_scheme_unconditional();
                refresh_guard_event();
            }
            GENERATION.fetch_add(1, Ordering::Release);
        }
    }

    pub fn restore_system_cursors() {
        let _lock = CURSOR_LOCK.lock().unwrap();
        let was_hidden = HIDDEN.swap(false, Ordering::SeqCst);
        let was_comp = COMPOSITE_ACTIVE.swap(false, Ordering::SeqCst);
        if was_hidden || was_comp {
            unsafe {
                let _ = restore_scheme_unconditional();
                refresh_guard_event();
            }
            GENERATION.fetch_add(1, Ordering::Release);
        }
    }
}

#[cfg(windows)]
pub use imp::{
    bump_generation, generation, handle_cli_flags, is_hidden, restore_scheme_unconditional,
    restore_system_cursors, set_composite_flag, set_hidden,
};

#[cfg(not(windows))]
pub fn generation() -> u64 {
    0
}
#[cfg(not(windows))]
pub fn bump_generation() {}
#[cfg(not(windows))]
pub fn is_hidden() -> bool {
    false
}
#[cfg(not(windows))]
pub fn set_composite_flag(_active: bool) {}
#[cfg(not(windows))]
pub fn handle_cli_flags() -> Option<i32> {
    None
}
#[cfg(not(windows))]
pub fn set_hidden(_hide: bool) {}
#[cfg(not(windows))]
pub fn restore_system_cursors() {}
