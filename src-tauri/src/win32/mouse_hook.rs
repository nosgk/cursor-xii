#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::OnceLock;
    use std::thread;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Emitter};
    use windows::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
        UnhookWindowsHookEx, HHOOK, MSG, MSLLHOOKSTRUCT, WH_MOUSE_LL, WM_LBUTTONDOWN,
        WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_RBUTTONDOWN,
        WM_RBUTTONUP,
    };

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static LAST_MOVE_MS: AtomicU64 = AtomicU64::new(0);
    static RUNNING: AtomicBool = AtomicBool::new(false);

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    unsafe extern "system" fn low_level_mouse_proc(
        code: i32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if code >= 0 {
            let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
            let x = info.pt.x as f64;
            let y = info.pt.y as f64;
            let msg = wparam.0 as u32;

            let event = match msg {
                WM_MOUSEMOVE => {
                    let t = now_ms();
                    let prev = LAST_MOVE_MS.load(Ordering::Relaxed);
                    // ~120Hz smooth throttling so WebView IPC remains ultra-light
                    if t.saturating_sub(prev) >= 8 {
                        LAST_MOVE_MS.store(t, Ordering::Relaxed);
                        Some(GlobalInputEvent {
                            kind: "move".to_string(),
                            x,
                            y,
                            delta: None,
                            busy: None,
                            volume: None,
                            muted: None,
                        })
                    } else {
                        None
                    }
                }
                WM_LBUTTONDOWN => Some(GlobalInputEvent {
                    kind: "left_down".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_LBUTTONUP => Some(GlobalInputEvent {
                    kind: "left_up".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_RBUTTONDOWN => Some(GlobalInputEvent {
                    kind: "right_down".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_RBUTTONUP => Some(GlobalInputEvent {
                    kind: "right_up".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_MBUTTONDOWN => Some(GlobalInputEvent {
                    kind: "middle_down".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_MBUTTONUP => Some(GlobalInputEvent {
                    kind: "middle_up".to_string(),
                    x,
                    y,
                    delta: None,
                    busy: None,
                    volume: None,
                    muted: None,
                }),
                WM_MOUSEWHEEL => {
                    let delta = ((info.mouseData >> 16) & 0xffff) as i16 as i32;
                    Some(GlobalInputEvent {
                        kind: "wheel".to_string(),
                        x,
                        y,
                        delta: Some(delta),
                        busy: None,
                        volume: None,
                        muted: None,
                    })
                }
                _ => None,
            };

            if let (Some(ev), Some(app)) = (event, APP_HANDLE.get()) {
                let _ = app.emit_to("overlay", "pet://input", ev);
            }
        }
        CallNextHookEx(HHOOK::default(), code, wparam, lparam)
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = APP_HANDLE.set(app);

        thread::Builder::new()
            .name("win32-mouse-hook".into())
            .spawn(|| unsafe {
                let hinst = GetModuleHandleW(None)
                    .map(|m| HINSTANCE(m.0))
                    .unwrap_or_default();
                let hook =
                    match SetWindowsHookExW(WH_MOUSE_LL, Some(low_level_mouse_proc), hinst, 0) {
                    Ok(h) => h,
                    Err(_) => {
                        RUNNING.store(false, Ordering::SeqCst);
                        return;
                    }
                };

                let mut msg = MSG::default();
                while RUNNING.load(Ordering::Relaxed) && GetMessageW(&mut msg, None, 0, 0).as_bool()
                {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                let _ = UnhookWindowsHookEx(hook);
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
