use crate::events::OverlayBounds;
use tauri::WebviewWindow;

#[cfg(windows)]
use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, GetSystemMetrics, GetWindowLongPtrW, IsWindowVisible, SetWindowLongPtrW,
    SetWindowPos, ShowWindow, GWL_EXSTYLE, HWND_TOPMOST, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN,
    SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER,
    SWP_NOSENDCHANGING, SWP_NOSIZE, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE, WS_EX_LAYERED,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

#[cfg(windows)]
unsafe extern "system" fn make_child_transparent_proc(hwnd: HWND, _lparam: LPARAM) -> BOOL {
    let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    let wanted = WS_EX_TRANSPARENT.0 as isize;
    if (ex & wanted) != wanted {
        let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | wanted);
    }
    BOOL(1)
}

/// Ensures nested WebView2 `Chrome_WidgetWin_*` child windows also carry `WS_EX_TRANSPARENT`
/// so desktop icon drag-and-drop and clicks always pass straight through (PR #3).
#[cfg(windows)]
unsafe fn apply_click_through_children(parent: HWND) {
    let _ = EnumChildWindows(parent, Some(make_child_transparent_proc), LPARAM(0));
}

#[cfg(windows)]
pub fn virtual_screen_bounds(window: &WebviewWindow) -> OverlayBounds {
    unsafe {
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let width = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(800);
        let height = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(600);
        let scale_factor = window.scale_factor().unwrap_or(1.0);
        OverlayBounds {
            x,
            y,
            width,
            height,
            scale_factor,
        }
    }
}

#[cfg(not(windows))]
pub fn virtual_screen_bounds(window: &WebviewWindow) -> OverlayBounds {
    let scale_factor = window.scale_factor().unwrap_or(1.0);
    OverlayBounds {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        scale_factor,
    }
}

#[cfg(windows)]
pub fn configure_overlay_window(window: &WebviewWindow) -> OverlayBounds {
    let bounds = virtual_screen_bounds(window);
    let _ = window.set_ignore_cursor_events(true);

    if let Ok(hwnd_raw) = window.hwnd() {
        let hwnd = HWND(hwnd_raw.0);
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let target_flags = (WS_EX_LAYERED.0
                | WS_EX_TRANSPARENT.0
                | WS_EX_TOPMOST.0
                | WS_EX_TOOLWINDOW.0
                | WS_EX_NOACTIVATE.0) as isize;
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | target_flags);
            apply_click_through_children(hwnd);

            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER,
            );
        }
    }
    bounds
}

#[cfg(not(windows))]
pub fn configure_overlay_window(window: &WebviewWindow) -> OverlayBounds {
    let _ = window.set_ignore_cursor_events(true);
    virtual_screen_bounds(window)
}

/// Topmost + visibility + click-through + monitor-hotplug guard adapted from SpaceX-Vision PR #16 & PR #3.
/// Re-asserts `WS_EX_TOPMOST` when cleared by Windows/window managers, restores hidden overlays without
/// stealing focus (`SW_SHOWNOACTIVATE`), keeps child WebView surfaces click-through, and resizes the
/// overlay if virtual screen metrics change (display hotplug or DPI change).
/// Returns `Some(new_bounds)` when bounds changed.
#[cfg(windows)]
pub fn reinforce_topmost(
    window: &WebviewWindow,
    current_bounds: &mut OverlayBounds,
) -> Option<OverlayBounds> {
    let Ok(hwnd_raw) = window.hwnd() else {
        return None;
    };
    let hwnd = HWND(hwnd_raw.0);
    let next_bounds = virtual_screen_bounds(window);
    let bounds_changed = next_bounds != *current_bounds;

    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let required_flags = (WS_EX_LAYERED.0
            | WS_EX_TRANSPARENT.0
            | WS_EX_TOOLWINDOW.0
            | WS_EX_NOACTIVATE.0) as isize;
        if (ex_style & required_flags) != required_flags {
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | required_flags);
        }

        if bounds_changed {
            *current_bounds = next_bounds;
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                next_bounds.x,
                next_bounds.y,
                next_bounds.width,
                next_bounds.height,
                SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_NOSENDCHANGING,
            );
            apply_click_through_children(hwnd);
        } else if (ex_style & (WS_EX_TOPMOST.0 as isize)) == 0 {
            let _ = SetWindowPos(
                hwnd,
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

        if !IsWindowVisible(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            apply_click_through_children(hwnd);
        }
    }

    bounds_changed.then_some(next_bounds)
}

#[cfg(not(windows))]
pub fn reinforce_topmost(
    _window: &WebviewWindow,
    _current_bounds: &mut OverlayBounds,
) -> Option<OverlayBounds> {
    None
}
