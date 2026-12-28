#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use crate::win32::{cursor_composite, cursor_hide, elevation};
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, POINT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetAncestor, GetClassNameW, GetCursorInfo, GetForegroundWindow, GetSystemMetrics,
        GetWindowThreadProcessId, LoadCursorW, WindowFromPoint, CURSORINFO, CURSOR_SHOWING,
        GA_ROOT, HCURSOR, IDC_APPSTARTING, IDC_CROSS, IDC_HAND, IDC_IBEAM, IDC_NO, IDC_SIZEALL,
        IDC_SIZENESW, IDC_SIZENS, IDC_SIZENWSE, IDC_SIZEWE, IDC_WAIT, SM_REMOTESESSION,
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
            9 // 4-way move
        } else if h == std_cur.cross {
            10 // Precision crosshair
        } else if h == std_cur.no {
            11 // Forbidden / not-allowed
        } else {
            0 // Plain
        }
    }

    unsafe fn window_exe_name(hwnd: HWND) -> Option<String> {
        if hwnd.0.is_null() {
            return None;
        }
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

    unsafe fn window_class_name(hwnd: HWND) -> Option<String> {
        if hwnd.0.is_null() {
            return None;
        }
        let mut class_buf = [0u16; 128];
        let len = GetClassNameW(hwnd, &mut class_buf);
        if len <= 0 {
            return None;
        }
        Some(String::from_utf16_lossy(&class_buf[..len as usize]))
    }

    /// Dynamically queries undocumented-but-standard `user32.dll!GetWindowBand` (P0-4)
    /// to distinguish desktop band (`ZBID_DESKTOP = 1`) from immersive/shell/UIACCESS bands (`>= 3`).
    unsafe fn get_window_band(hwnd: HWND) -> Option<u32> {
        if hwnd.0.is_null() {
            return None;
        }
        type GetWindowBandFn = unsafe extern "system" fn(HWND, *mut u32) -> BOOL;
        let user32 = GetModuleHandleA(windows::core::s!("user32.dll")).ok()?;
        let proc_addr = GetProcAddress(user32, windows::core::s!("GetWindowBand"))?;
        let func: GetWindowBandFn = std::mem::transmute(proc_addr);
        let mut band: u32 = 0;
        if func(hwnd, &mut band).as_bool() {
            Some(band)
        } else {
            None
        }
    }

    /// Queries per-monitor effective DPI via dynamically loaded `shcore.dll!GetDpiForMonitor` (default 96).
    unsafe fn monitor_dpi(hmon: HMONITOR) -> u32 {
        type GetDpiForMonitorFn =
            unsafe extern "system" fn(HMONITOR, u32, *mut u32, *mut u32) -> i32;
        if let Ok(shcore) = GetModuleHandleA(windows::core::s!("shcore.dll")) {
            if let Some(proc_addr) = GetProcAddress(shcore, windows::core::s!("GetDpiForMonitor")) {
                let func: GetDpiForMonitorFn = std::mem::transmute(proc_addr);
                let mut dx: u32 = 96;
                let mut dy: u32 = 96;
                // MDT_EFFECTIVE_DPI = 0
                if func(hmon, 0, &mut dx, &mut dy) == 0 && dx >= 96 {
                    return dx;
                }
            }
        }
        96
    }

    #[derive(Copy, Clone, PartialEq, Eq)]
    enum SurfaceKind {
        None,
        /// Start Menu / Search / Taskbar / Notification Center / XAML shell panel — safe for GDI cursor composite!
        ShellPanel,
        /// Lock screen, UAC consent, Credential dialog, Task View — pure yield only (never replace cursor).
        HardYield,
    }

    /// Classifies foreground + under-cursor windows using both class/exe whitelist and `GetWindowBand` ZBID.
    unsafe fn classify_surface(pt: POINT, fg: HWND, fg_exe: Option<&str>) -> SurfaceKind {
        // 1. Check foreground window for hard yield (Lock / UAC / Credential / Multitasking)
        if !fg.0.is_null() {
            if let Some(fg_cls) = window_class_name(fg) {
                if matches!(
                    fg_cls.as_str(),
                    "MultitaskingViewFrame"
                        | "Credential Dialog Xaml Host"
                        | "LockScreenControllerProxy"
                ) {
                    return SurfaceKind::HardYield;
                }
                if let Some(exe) = fg_exe {
                    if matches!(exe, "lockapp.exe" | "consent.exe" | "credentialuibroker.exe") {
                        return SurfaceKind::HardYield;
                    }
                }
                // Start Menu / Search / Action Center / Shell Light Dismiss foreground
                if fg_cls == "Shell_LightDismissOverlay"
                    || ((fg_cls == "Windows.UI.Core.CoreWindow"
                        || fg_cls == "XamlExplorerHostIslandWindow")
                        && matches!(
                            fg_exe,
                            Some(
                                "startmenuexperiencehost.exe"
                                    | "searchhost.exe"
                                    | "searchapp.exe"
                                    | "shellexperiencehost.exe"
                            )
                        ))
                {
                    return SurfaceKind::ShellPanel;
                }
            }
        }

        // 2. Check window directly under the cursor (Taskbar, System Tray Overflow, Flyouts)
        let raw_under = WindowFromPoint(pt);
        if !raw_under.0.is_null() {
            let root = GetAncestor(raw_under, GA_ROOT);
            let target = if !root.0.is_null() { root } else { raw_under };
            if let Some(cls) = window_class_name(target) {
                let is_panel_class = matches!(
                    cls.as_str(),
                    "Shell_TrayWnd"
                        | "Shell_SecondaryTrayWnd"
                        | "NotifyIconOverflowWindow"
                        | "TopLevelWindowForOverflowXamlIsland"
                        | "Windows.UI.Core.CoreWindow"
                        | "XamlExplorerHostIslandWindow"
                );
                if is_panel_class {
                    let exe = window_exe_name(target);
                    if matches!(
                        exe.as_deref(),
                        Some(
                            "explorer.exe"
                                | "shellexperiencehost.exe"
                                | "startmenuexperiencehost.exe"
                                | "searchhost.exe"
                                | "searchapp.exe"
                        )
                    ) {
                        // Confirm high Z-band (shell/system/immersive band > ZBID_DESKTOP=1)
                        // Taskbar is typically ZBID_DESKTOP or ZBID_GENUINE_WINDOWS / ZBID_IMMERSIVE_*, always allow panel class!
                        let band = get_window_band(target).unwrap_or(1);
                        if band >= 1 {
                            return SurfaceKind::ShellPanel;
                        }
                    }
                }
            }
        }

        SurfaceKind::None
    }

    /// Detects RDP sessions or popular remote desktop client windows (SpaceX-Vision remote safety)
    /// so native system cursor hiding/compositing yields cleanly and remote operators never lose their pointer.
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
                let mut last_surface_covered = false;
                let mut last_remote = false;
                let mut last_elevated_fg = false;
                let mut last_metrics: Option<([i32; 4], [i32; 4])> = None;
                let mut surface_tick: u32 = 0;
                let mut cur_dpi: u32 = 96;
                let mut cur_pt = POINT::default();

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
                        cur_pt = info.ptScreenPos;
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

                        // 3. Per-monitor bounds & reserved taskbar strip for controls clearance + DPI tracking
                        let hmon = MonitorFromPoint(info.ptScreenPos, MONITOR_DEFAULTTONEAREST);
                        cur_dpi = monitor_dpi(hmon);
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

                    // 4. Check Windows system panels / shell surfaces, Remote Desktop safety, & UIPI (~100ms)
                    surface_tick = surface_tick.wrapping_add(1);
                    if surface_tick.is_multiple_of(2) {
                        let fg = GetForegroundWindow();
                        let fg_exe = window_exe_name(fg);

                        let remote = detect_remote_desktop(fg_exe.as_deref());
                        if remote != last_remote {
                            last_remote = remote;
                            if remote {
                                cursor_composite::leave();
                            }
                            crate::set_remote_session(&app, remote);
                        }

                        let surface_kind = classify_surface(cur_pt, fg, fg_exe.as_deref());
                        let covered = surface_kind != SurfaceKind::None;
                        if covered != last_surface_covered {
                            last_surface_covered = covered;
                            crate::set_surface_yielded(&app, covered);
                            let mut ev = GlobalInputEvent::simple("surface", 0.0, 0.0);
                            ev.surface_covered = Some(covered);
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }

                        // P0-3: When hovering a Windows shell panel (Start/Taskbar/Search/Notification Center),
                        // keep the pet visible via GDI composite cursor without requiring UAC elevation!
                        let (overlay_active, want_composite) = {
                            let st = app.state::<crate::AppState>();
                            let c = st.config.lock().unwrap();
                            (c.overlay_enabled && !c.paused, c.panel_cursor_composite)
                        };
                        if surface_kind == SurfaceKind::ShellPanel
                            && overlay_active
                            && want_composite
                            && !remote
                        {
                            let _ = cursor_composite::enter_or_renew(cur_dpi);
                        } else {
                            cursor_composite::leave();
                        }

                        if !self_elevated && surface_tick.is_multiple_of(6) {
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

                cursor_composite::leave();
            })
            .ok();
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
        cursor_composite::leave();
    }
}

#[cfg(windows)]
pub use imp::{start, stop};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn stop() {}
