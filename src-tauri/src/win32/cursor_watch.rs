#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use crate::win32::{cursor_hide, elevation};
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, HWND};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetCursorInfo, GetForegroundWindow, GetSystemMetrics,
        GetWindowThreadProcessId, LoadCursorW, CURSORINFO, CURSOR_SHOWING, HCURSOR,
        IDC_APPSTARTING, IDC_CROSS, IDC_HAND, IDC_IBEAM, IDC_NO, IDC_SIZEALL, IDC_SIZENESW,
        IDC_SIZENS, IDC_SIZENWSE, IDC_SIZEWE, IDC_WAIT, SM_REMOTESESSION,
    };

    static RUNNING: AtomicBool = AtomicBool::new(false);

    struct StandardCursors {
        wait: Option<HCURSOR>,
        appstart: Option<HCURSOR>,
        hand: Option<HCURSOR>,
        ibeam: Option<HCURSOR>,
        size_we: Option<HCURSOR>,
        size_ns: Option<HCURSOR>,
        size_nwse: Option<HCURSOR>,
        size_nesw: Option<HCURSOR>,
        size_all: Option<HCURSOR>,
        cross: Option<HCURSOR>,
        no: Option<HCURSOR>,
    }

    unsafe fn load_standard_cursors() -> StandardCursors {
        StandardCursors {
            wait: LoadCursorW(None, IDC_WAIT).ok(),
            appstart: LoadCursorW(None, IDC_APPSTARTING).ok(),
            hand: LoadCursorW(None, IDC_HAND).ok(),
            ibeam: LoadCursorW(None, IDC_IBEAM).ok(),
            size_we: LoadCursorW(None, IDC_SIZEWE).ok(),
            size_ns: LoadCursorW(None, IDC_SIZENS).ok(),
            size_nwse: LoadCursorW(None, IDC_SIZENWSE).ok(),
            size_nesw: LoadCursorW(None, IDC_SIZENESW).ok(),
            size_all: LoadCursorW(None, IDC_SIZEALL).ok(),
            cross: LoadCursorW(None, IDC_CROSS).ok(),
            no: LoadCursorW(None, IDC_NO).ok(),
        }
    }

    fn classify_hint(cursor: HCURSOR, std_cur: &StandardCursors) -> u8 {
        let h = Some(cursor);
        if h == std_cur.hand {
            1 // Link
        } else if h == std_cur.size_we {
            4 // Horizontal resize
        } else if h == std_cur.size_ns {
            5 // Vertical resize
        } else if h == std_cur.size_nwse {
            6 // Descending diagonal (\)
        } else if h == std_cur.size_nesw {
            7 // Ascending diagonal (/)
        } else if h == std_cur.ibeam {
            8 // Text caret (I-beam)
        } else if h == std_cur.size_all {
            9 // 4-way move (PR #15)
        } else if h == std_cur.cross {
            10 // Precision crosshair (PR #15)
        } else if h == std_cur.no {
            11 // Forbidden / not-allowed (PR #15)
        } else {
            0 // Plain
        }
    }

    unsafe fn foreground_exe_name(hwnd: HWND) -> Option<String> {
        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid as *mut u32));
        if pid == 0 {
            return None;
        }
        let proc_handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path_buf = [0u16; 260];
        let mut size = path_buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            proc_handle,
            PROCESS_NAME_WIN32,
            PWSTR::from_raw(path_buf.as_mut_ptr()),
            &mut size,
        )
        .is_ok();
        let _ = CloseHandle(proc_handle);
        if !ok || size == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&path_buf[..size as usize]);
        Some(
            path.rsplit('\\')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase(),
        )
    }

    /// Detects Windows system overlays/prompts (Task View, Start/Search, Credential/UAC, Lock)
    /// locally via foreground window class & process image filename only — never reading window titles.
    unsafe fn detect_system_surface(fg: HWND, fg_exe: Option<&str>) -> bool {
        if fg.0.is_null() {
            return false;
        }
        let mut class_buf = [0u16; 128];
        let len = GetClassNameW(fg, &mut class_buf);
        if len <= 0 {
            return false;
        }
        let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
        if matches!(
            class_name.as_str(),
            "MultitaskingViewFrame"
                | "Credential Dialog Xaml Host"
                | "LockScreenControllerProxy"
                | "Shell_LightDismissOverlay"
        ) {
            return true;
        }

        if class_name == "Windows.UI.Core.CoreWindow"
            || class_name == "XamlExplorerHostIslandWindow"
        {
            if let Some(exe) = fg_exe {
                if matches!(
                    exe,
                    "startmenuexperiencehost.exe"
                        | "searchhost.exe"
                        | "searchapp.exe"
                        | "shellexperiencehost.exe"
                        | "lockapp.exe"
                        | "consent.exe"
                        | "credentialuibroker.exe"
                ) {
                    return true;
                }
            }
        }
        false
    }

    /// Detects RDP sessions or popular remote desktop client windows (SpaceX-Vision remote safety)
    /// so native system cursor hiding yields cleanly and remote operators never lose their pointer.
    unsafe fn detect_remote_desktop(fg_exe: Option<&str>) -> bool {
        if GetSystemMetrics(SM_REMOTESESSION) != 0 {
            return true;
        }
        let Some(exe) = fg_exe else {
            return false;
        };
        const REMOTE_PREFIXES: &[&str] = &[
            "uuremote",
            "sunlogin",
            "todesk",
            "rustdesk",
            "teamviewer",
            "anydesk",
            "parsecd",
            "splashtop",
            "mstsc",
        ];
        REMOTE_PREFIXES.iter().any(|p| exe.starts_with(p))
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }

        thread::Builder::new()
            .name("win32-cursor-watch".into())
            .spawn(move || unsafe {
                let mut cached_gen = cursor_hide::generation();
                let mut std_cur = load_standard_cursors();
                let mut was_busy = false;
                let mut last_hint: u8 = 0;
                let mut last_surface = false;
                let mut last_remote = false;
                let mut last_elevated_fg = false;
                let mut last_metrics: Option<([i32; 4], [i32; 4])> = None;
                let mut surface_tick: u32 = 0;

                let self_elevated = elevation::is_elevated();
                let self_il = elevation::current_integrity_level();

                while RUNNING.load(Ordering::Relaxed) {
                    let cur_gen = cursor_hide::generation();
                    if cur_gen != cached_gen {
                        cached_gen = cur_gen;
                        std_cur = load_standard_cursors();
                    }

                    let mut info = CURSORINFO {
                        cbSize: size_of::<CURSORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetCursorInfo(&mut info).is_ok() && (info.flags.0 & CURSOR_SHOWING.0) != 0 {
                        let px = info.ptScreenPos.x as f64;
                        let py = info.ptScreenPos.y as f64;

                        // 1. Busy cursor state (IDC_WAIT / IDC_APPSTARTING)
                        let is_busy = Some(info.hCursor) == std_cur.wait
                            || Some(info.hCursor) == std_cur.appstart;
                        if is_busy != was_busy {
                            was_busy = is_busy;
                            let mut ev = GlobalInputEvent::simple("busy", px, py);
                            ev.busy = Some(is_busy);
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }

                        // 2. Contextual pointer hint (link, text caret, resize, move, crosshair, forbidden)
                        let hint = classify_hint(info.hCursor, &std_cur);
                        if hint != last_hint {
                            last_hint = hint;
                            let mut ev = GlobalInputEvent::simple("cursor_hint", px, py);
                            ev.cursor_hint = Some(hint);
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }

                        // 3. Per-monitor bounds & reserved taskbar strip for controls clearance
                        let hmon = MonitorFromPoint(info.ptScreenPos, MONITOR_DEFAULTTONEAREST);
                        let mut mi = MONITORINFO {
                            cbSize: size_of::<MONITORINFO>() as u32,
                            ..Default::default()
                        };
                        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                            let mon = [
                                mi.rcMonitor.left,
                                mi.rcMonitor.top,
                                mi.rcMonitor.right,
                                mi.rcMonitor.bottom,
                            ];
                            let insets = [
                                (mi.rcWork.left - mi.rcMonitor.left).max(0),
                                (mi.rcMonitor.right - mi.rcWork.right).max(0),
                                (mi.rcWork.top - mi.rcMonitor.top).max(0),
                                (mi.rcMonitor.bottom - mi.rcWork.bottom).max(0),
                            ];
                            if last_metrics != Some((mon, insets)) {
                                last_metrics = Some((mon, insets));
                                let mut ev = GlobalInputEvent::simple("metrics", px, py);
                                ev.monitor_rect = Some([
                                    mon[0] as f64,
                                    mon[1] as f64,
                                    mon[2] as f64,
                                    mon[3] as f64,
                                ]);
                                ev.taskbar_insets = Some([
                                    insets[0] as f64,
                                    insets[1] as f64,
                                    insets[2] as f64,
                                    insets[3] as f64,
                                ]);
                                let _ = app.emit_to("overlay", "pet://input", ev);
                            }
                        }
                    }

                    // 4. Periodically check Windows system surfaces, Remote Desktop safety, & UIPI elevated windows (~150ms)
                    surface_tick = surface_tick.wrapping_add(1);
                    if surface_tick % 3 == 0 {
                        let fg = GetForegroundWindow();
                        let fg_exe = if fg.0.is_null() {
                            None
                        } else {
                            foreground_exe_name(fg)
                        };

                        let covered = detect_system_surface(fg, fg_exe.as_deref());
                        if covered != last_surface {
                            last_surface = covered;
                            crate::set_surface_yielded(&app, covered);
                            let mut ev = GlobalInputEvent::simple("surface", 0.0, 0.0);
                            ev.surface_covered = Some(covered);
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }

                        let remote = detect_remote_desktop(fg_exe.as_deref());
                        if remote != last_remote {
                            last_remote = remote;
                            crate::set_remote_session(&app, remote);
                        }

                        if !self_elevated && surface_tick % 6 == 0 {
                            let elevated_fg = elevation::foreground_is_higher_integrity(self_il);
                            if elevated_fg != last_elevated_fg {
                                last_elevated_fg = elevated_fg;
                                crate::set_elevated_foreground(&app, elevated_fg);
                                let mut ev = GlobalInputEvent::simple("elevated_window", 0.0, 0.0);
                                ev.elevated = Some(elevated_fg);
                                let _ = app.emit_to("main", "pet://input", ev);
                            }
                        }
                    }

                    thread::sleep(Duration::from_millis(50));
                }
            })
            .ok();
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

#[cfg(windows)]
pub use imp::{start, stop};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn stop() {}
