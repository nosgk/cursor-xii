use crate::events::OverlayBounds;
use tauri::WebviewWindow;

#[cfg(windows)]
use windows::Win32::Foundation::HWND;
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE,
    HWND_TOPMOST, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
    WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
};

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

            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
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

#[cfg(windows)]
pub fn reinforce_topmost(window: &WebviewWindow) {
    if let Ok(hwnd_raw) = window.hwnd() {
        let hwnd = HWND(hwnd_raw.0);
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(windows))]
pub fn reinforce_topmost(_window: &WebviewWindow) {}
