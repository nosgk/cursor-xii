#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorInfo, LoadCursorW, CURSORINFO, CURSOR_SHOWING, IDC_APPSTARTING, IDC_WAIT,
    };

    static RUNNING: AtomicBool = AtomicBool::new(false);

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }

        thread::Builder::new()
            .name("win32-cursor-watch".into())
            .spawn(move || unsafe {
                let wait_cursor = LoadCursorW(None, IDC_WAIT).ok();
                let appstart_cursor = LoadCursorW(None, IDC_APPSTARTING).ok();
                let mut was_busy = false;

                while RUNNING.load(Ordering::Relaxed) {
                    let mut info = CURSORINFO {
                        cbSize: size_of::<CURSORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetCursorInfo(&mut info).is_ok() && (info.flags.0 & CURSOR_SHOWING.0) != 0 {
                        let is_busy = Some(info.hCursor) == wait_cursor
                            || Some(info.hCursor) == appstart_cursor;
                        if is_busy != was_busy {
                            was_busy = is_busy;
                            let _ = app.emit_to(
                                "overlay",
                                "pet://input",
                                GlobalInputEvent {
                                    kind: "busy".to_string(),
                                    x: info.ptScreenPos.x as f64,
                                    y: info.ptScreenPos.y as f64,
                                    delta: None,
                                    busy: Some(is_busy),
                                    volume: None,
                                    muted: None,
                                },
                            );
                        }
                    }
                    thread::sleep(Duration::from_millis(160));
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
