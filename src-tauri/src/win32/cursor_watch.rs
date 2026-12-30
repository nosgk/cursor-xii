#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use crate::win32::{cursor_composite, cursor_hide, elevation};
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::{w, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, GetAncestor, GetClassNameW, GetCursorInfo, GetCursorPos, GetForegroundWindow,
        GetGUIThreadInfo, GetSystemMetrics, GetWindow, GetWindowLongPtrW, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible, LoadCursorW, SetWindowPos,
        WindowFromPoint, CURSORINFO, CURSOR_SHOWING, GA_ROOT, GUITHREADINFO, GUI_INMENUMODE,
        GUI_INMOVESIZE, GUI_POPUPMENUMODE, GUI_SYSTEMMENUMODE, GWL_EXSTYLE, GW_HWNDPREV, HCURSOR,
        HWND_TOPMOST, IDC_APPSTARTING, IDC_ARROW, IDC_CROSS, IDC_HAND, IDC_IBEAM, IDC_NO,
        IDC_SIZEALL, IDC_SIZENESW, IDC_SIZENS, IDC_SIZENWSE, IDC_SIZEWE, IDC_WAIT,
        SM_REMOTESESSION, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSENDCHANGING,
        SWP_NOSIZE, WS_EX_TRANSPARENT,
    };

    static RUNNING: AtomicBool = AtomicBool::new(false);

    struct StandardCursors {
        arrow: Option<HCURSOR>,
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
            arrow: LoadCursorW(None, IDC_ARROW).ok(),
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

    /// Returns true if `other` sits above `overlay` in the current Win32 Z-order.
    unsafe fn is_window_above_overlay(overlay: HWND, other: HWND) -> bool {
        if overlay.0.is_null() || other.0.is_null() || overlay == other {
            return false;
        }
        let mut cur = GetWindow(overlay, GW_HWNDPREV).unwrap_or_default();
        let mut steps = 0usize;
        while !cur.0.is_null() && steps < 96 {
            if cur == other {
                return true;
            }
            cur = GetWindow(cur, GW_HWNDPREV).unwrap_or_default();
            steps += 1;
        }
        false
    }

    /// Re-raises the click-through overlay to the top of its Z-band without stealing focus.
    unsafe fn raise_overlay_above_taskbar(overlay: HWND, taskbar: HWND) {
        if !overlay.0.is_null() && is_window_above_overlay(overlay, taskbar) {
            let _ = SetWindowPos(
                overlay,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOACTIVATE
                    | SWP_NOOWNERZORDER
                    | SWP_NOSENDCHANGING,
            );
        }
    }

    /// Classifies foreground + under-cursor windows using both class/exe whitelist and `GetWindowBand` ZBID.
    /// Crucially, `Shell_TrayWnd` / `Shell_SecondaryTrayWnd` live in `ZBID_DESKTOP` (band 1) on Windows 10/11,
    /// the exact same band as our `WS_EX_TOPMOST` overlay — so we keep the live animated 3D pet rendering
    /// directly above the taskbar instead of hiding it behind a static 64x64 cursor icon!
    unsafe fn classify_surface(
        pt: POINT,
        fg: HWND,
        fg_exe: Option<&str>,
        overlay_hwnd: HWND,
    ) -> SurfaceKind {
        let overlay_band = get_window_band(overlay_hwnd).unwrap_or(1);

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
                // Start Menu / Search / Action Center / Shell Light Dismiss foreground (higher Z-band)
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
                    let fg_band = get_window_band(fg).unwrap_or(overlay_band + 1);
                    if fg_band > overlay_band {
                        return SurfaceKind::ShellPanel;
                    }
                }
            }
        }

        // 2. Check window directly under the cursor (Taskbar, System Tray Overflow, Flyouts)
        let raw_under = WindowFromPoint(pt);
        if !raw_under.0.is_null() {
            let root = GetAncestor(raw_under, GA_ROOT);
            let target = if !root.0.is_null() { root } else { raw_under };
            if let Some(cls) = window_class_name(target) {
                let is_taskbar_class =
                    matches!(cls.as_str(), "Shell_TrayWnd" | "Shell_SecondaryTrayWnd");
                let is_panel_class = is_taskbar_class
                    || matches!(
                        cls.as_str(),
                        "NotifyIconOverflowWindow"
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
                        let target_band = get_window_band(target).unwrap_or(1);
                        if target_band > overlay_band {
                            return SurfaceKind::ShellPanel;
                        }
                        // Same Z-band (e.g. Windows 10/11 Taskbar = ZBID_DESKTOP = 1):
                        // keep our live animated 3D overlay on top of the taskbar!
                        if is_taskbar_class {
                            raise_overlay_above_taskbar(overlay_hwnd, target);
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

    /// Detects whether the user is currently dragging a real Windows payload (Explorer/Desktop
    /// file or folder via `SysDragImage` / OLE drag cursors, window titlebar move/resize via
    /// `GUI_INMOVESIZE` or foreground rect movement, text selection I-beam, or UI/tool drags)
    /// so the desktop overlay hides the yarn ball / Deathroot and stays out of productivity flows.
    unsafe fn detect_drag_payload(
        pt: POINT,
        fg: HWND,
        cur_cursor: Option<HCURSOR>,
        hint: u8,
        std_cur: &StandardCursors,
        fg_drag_anchor: &mut Option<(isize, RECT)>,
    ) -> bool {
        // 1. Any non-plain contextual cursor (I-beam text select, resize, move, hand, cross, no)
        if hint != 0 {
            return true;
        }

        // 2. Active OLE/app custom drag cursor (e.g. Explorer move/copy/link/no-drop cursor)
        if let (Some(hcur), Some(arrow)) = (cur_cursor, std_cur.arrow) {
            if !hcur.0.is_null() && hcur != arrow {
                return true;
            }
        }

        // 3. Windows Shell file/folder drag thumbnail window (`SysDragImage`)
        if let Ok(drag_img) = FindWindowW(w!("SysDragImage"), PCWSTR::null()) {
            if !drag_img.0.is_null() && IsWindowVisible(drag_img).as_bool() {
                return true;
            }
        }

        // 4. Drag ghost window directly under cursor (e.g. Chromium/Electron/WinUI drag ghost)
        let raw_under = WindowFromPoint(pt);
        if !raw_under.0.is_null() {
            if let Some(cls) = window_class_name(raw_under) {
                if cls.contains("Drag") || cls.contains("DropTarget") {
                    return true;
                }
            }
            let root = GetAncestor(raw_under, GA_ROOT);
            if !root.0.is_null() && root != raw_under {
                if let Some(cls) = window_class_name(root) {
                    if cls.contains("Drag") || cls.contains("DropTarget") {
                        return true;
                    }
                }
            }
        }

        // 5. Window move/resize or active menu mode (`GetGUIThreadInfo`)
        if !fg.0.is_null() {
            let fg_tid = GetWindowThreadProcessId(fg, None);
            if fg_tid != 0 {
                let mut gti = GUITHREADINFO {
                    cbSize: size_of::<GUITHREADINFO>() as u32,
                    ..Default::default()
                };
                if GetGUIThreadInfo(fg_tid, &mut gti).is_ok() {
                    let busy_flags = GUI_INMOVESIZE.0
                        | GUI_INMENUMODE.0
                        | GUI_POPUPMENUMODE.0
                        | GUI_SYSTEMMENUMODE.0;
                    if (gti.flags.0 & busy_flags) != 0 {
                        return true;
                    }
                }
            }

            // 6. Custom-titlebar window movement/resizing (Chrome, VS Code, Electron, Tauri)
            let is_desktop = window_class_name(fg)
                .map(|c| matches!(c.as_str(), "Progman" | "WorkerW"))
                .unwrap_or(false);
            if !is_desktop {
                let mut rect = RECT::default();
                if GetWindowRect(fg, &mut rect).is_ok() {
                    let fg_key = fg.0 as isize;
                    match *fg_drag_anchor {
                        Some((prev_key, prev_rect)) if prev_key == fg_key => {
                            let moved = (rect.left - prev_rect.left).abs() >= 2
                                || (rect.top - prev_rect.top).abs() >= 2
                                || (rect.right - prev_rect.right).abs() >= 2
                                || (rect.bottom - prev_rect.bottom).abs() >= 2;
                            if moved {
                                return true;
                            }
                        }
                        _ => {
                            *fg_drag_anchor = Some((fg_key, rect));
                        }
                    }
                }
            }
        }

        false
    }

    /// Queries `dwmapi.dll!DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED=14)` to skip invisible
    /// cloaked UWP/WinUI shell windows sitting in the Z-order above `main`.
    unsafe fn is_window_cloaked(hwnd: HWND) -> bool {
        type DwmGetWindowAttributeFn =
            unsafe extern "system" fn(HWND, u32, *mut core::ffi::c_void, u32) -> i32;
        if let Ok(dwm) = GetModuleHandleA(windows::core::s!("dwmapi.dll")) {
            if let Some(proc_addr) = GetProcAddress(dwm, windows::core::s!("DwmGetWindowAttribute"))
            {
                let func: DwmGetWindowAttributeFn = std::mem::transmute(proc_addr);
                let mut cloaked: u32 = 0;
                if func(
                    hwnd,
                    14, // DWMWA_CLOAKED
                    (&mut cloaked as *mut u32).cast(),
                    size_of::<u32>() as u32,
                ) == 0
                {
                    return cloaked != 0;
                }
            }
        }
        false
    }

    /// Authoritative Z-order check (ignoring our own `overlay` window and click-through/cloaked
    /// helpers!) to determine whether `pt` is over the visible `main` (`Cat cursor`) window while
    /// `main` is displaying a live-pet stage (`#play`, `#sheet`, `#square`).
    /// Using Z-order + `GetWindowRect` instead of `WindowFromPoint` completely avoids the Win32
    /// quirk where `WindowFromPoint` hits our topmost WebView2 overlay child HWND and caused
    /// rapid 30Hz Playground pet flickering!
    unsafe fn is_cursor_on_main_stage(app: &AppHandle, pt: POINT) -> bool {
        let stage_active = app
            .state::<crate::AppState>()
            .main_stage_active
            .load(Ordering::Acquire);
        if !stage_active {
            return false;
        }
        let Some(main_win) = app.get_webview_window("main") else {
            return false;
        };
        let Ok(raw_hwnd) = main_win.hwnd() else {
            return false;
        };
        let main_hwnd = HWND(raw_hwnd.0);
        if main_hwnd.0.is_null()
            || !IsWindowVisible(main_hwnd).as_bool()
            || IsIconic(main_hwnd).as_bool()
        {
            return false;
        }
        let mut main_rect = RECT::default();
        if GetWindowRect(main_hwnd, &mut main_rect).is_err() {
            return false;
        }
        if pt.x < main_rect.left
            || pt.x >= main_rect.right
            || pt.y < main_rect.top
            || pt.y >= main_rect.bottom
        {
            return false;
        }

        let overlay_hwnd = app
            .get_webview_window("overlay")
            .and_then(|w| w.hwnd().ok())
            .map(|h| HWND(h.0));

        // Walk top-level windows above `main_hwnd` to see if any real opaque window occludes `pt`
        let mut cur = GetWindow(main_hwnd, GW_HWNDPREV).unwrap_or_default();
        let mut steps = 0usize;
        while !cur.0.is_null() && steps < 256 {
            steps += 1;
            if Some(cur) != overlay_hwnd
                && IsWindowVisible(cur).as_bool()
                && !IsIconic(cur).as_bool()
            {
                let ex = GetWindowLongPtrW(cur, GWL_EXSTYLE) as u32;
                let click_through = (ex & WS_EX_TRANSPARENT.0) != 0;
                if !click_through {
                    let mut r = RECT::default();
                    if GetWindowRect(cur, &mut r).is_ok()
                        && r.right > r.left
                        && r.bottom > r.top
                        && pt.x >= r.left
                        && pt.x < r.right
                        && pt.y >= r.top
                        && pt.y < r.bottom
                        && !is_window_cloaked(cur)
                    {
                        return false;
                    }
                }
            }
            cur = GetWindow(cur, GW_HWNDPREV).unwrap_or_default();
        }
        true
    }

    pub fn refresh_in_app_stage(app: &AppHandle) {
        unsafe {
            let mut pt = POINT::default();
            if GetCursorPos(&mut pt).is_ok() {
                let on_stage = is_cursor_on_main_stage(app, pt);
                crate::set_in_app_stage(app, on_stage);
            }
        }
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
                let mut last_drag_payload = false;
                let mut drag_payload_latched = false;
                let mut fg_drag_anchor: Option<(isize, RECT)> = None;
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

                    let mut cur_cursor: Option<HCURSOR> = None;
                    let mut cur_hint: u8 = last_hint;

                    let mut info = CURSORINFO {
                        cbSize: size_of::<CURSORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetCursorInfo(&mut info).is_ok() && (info.flags.0 & CURSOR_SHOWING.0) != 0 {
                        cur_pt = info.ptScreenPos;
                        cur_cursor = Some(info.hCursor);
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
                        cur_hint = hint;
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

                    // 3b. Real-time drag payload check (file/OLE/window/text drag -> hide yarn ball)
                    let lbutton_down =
                        (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0;
                    let drag_payload = if lbutton_down {
                        if drag_payload_latched {
                            true
                        } else {
                            let fg_now = GetForegroundWindow();
                            let detected = detect_drag_payload(
                                cur_pt,
                                fg_now,
                                cur_cursor,
                                cur_hint,
                                &std_cur,
                                &mut fg_drag_anchor,
                            );
                            if detected {
                                drag_payload_latched = true;
                            }
                            detected
                        }
                    } else {
                        fg_drag_anchor = None;
                        drag_payload_latched = false;
                        false
                    };
                    if drag_payload != last_drag_payload {
                        last_drag_payload = drag_payload;
                        let mut ev = GlobalInputEvent::simple(
                            "drag_payload",
                            cur_pt.x as f64,
                            cur_pt.y as f64,
                        );
                        ev.drag_payload = Some(drag_payload);
                        let _ = app.emit_to("overlay", "pet://input", ev);
                    }

                    // 3c. Authoritative single-pet check: yield overlay when cursor is over main app's Playground
                    let on_main_stage = is_cursor_on_main_stage(&app, cur_pt);
                    crate::set_in_app_stage(&app, on_main_stage);

                    // 4. Check Windows system panels / shell surfaces, main window visibility, Remote Desktop safety, & UIPI (~100ms)
                    surface_tick = surface_tick.wrapping_add(1);
                    if surface_tick.is_multiple_of(2) {
                        // Sync native visibility/minimized state of Control Center (`main`) so its WebView2
                        // completely suspends rAF/WebGL when minimized or hidden to tray (since
                        // CalculateNativeWinOcclusion is disabled for the shared WebView2 profile).
                        let main_active = app
                            .get_webview_window("main")
                            .and_then(|w| w.hwnd().ok())
                            .map(|h| {
                                let mh = HWND(h.0);
                                !mh.0.is_null()
                                    && IsWindowVisible(mh).as_bool()
                                    && !IsIconic(mh).as_bool()
                            })
                            .unwrap_or(false);
                        crate::set_main_window_active(&app, main_active);

                        let overlay_hwnd = app
                            .get_webview_window("overlay")
                            .and_then(|w| w.hwnd().ok())
                            .map(|h| HWND(h.0))
                            .unwrap_or_default();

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

                        let surface_kind =
                            classify_surface(cur_pt, fg, fg_exe.as_deref(), overlay_hwnd);
                        let (overlay_active, want_composite, is_sleeping) = {
                            let st = app.state::<crate::AppState>();
                            let c = st.config.lock().unwrap();
                            let sleeping = st
                                .overlay_status
                                .lock()
                                .map(|s| s.as_str() == "sleeping")
                                .unwrap_or(false);
                            (
                                c.overlay_enabled && !c.paused,
                                c.panel_cursor_composite,
                                sleeping,
                            )
                        };

                        // Only suspend the overlay for higher-band shell surfaces (Start/Search/Action Center)
                        // or HardYield (Lock/UAC/TaskView). When deeply asleep, never replace the cursor
                        // with a pet sticker or disturb the sleeping pet for non-HardYield panels.
                        let covered = surface_kind == SurfaceKind::HardYield
                            || (surface_kind == SurfaceKind::ShellPanel && !is_sleeping);
                        if covered != last_surface_covered {
                            last_surface_covered = covered;
                            crate::set_surface_yielded(&app, covered);
                            let mut ev = GlobalInputEvent::simple("surface", 0.0, 0.0);
                            ev.surface_covered = Some(covered);
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }

                        if surface_kind == SurfaceKind::ShellPanel
                            && overlay_active
                            && want_composite
                            && !remote
                            && !is_sleeping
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

                    thread::sleep(Duration::from_millis(if lbutton_down { 30 } else { 50 }));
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
pub use imp::{refresh_in_app_stage, start, stop};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn stop() {}

#[cfg(not(windows))]
pub fn refresh_in_app_stage(_app: &tauri::AppHandle) {}
