//! Native Win32 Middle-Mouse-Button 1000ms Hold Quick Menu (P2-2).
//!
//! Holding the middle mouse button still (<= 6px travel) for 1000ms pops a crisp native Win32
//! popup menu directly at the cursor without interfering with normal middle-click (tab close)
//! or middle-drag autoscroll:
//! - Hide / Show companion
//! - Choose companion submenu (built-in + custom ZIP pets, localized)
//! - Contextual "Disable '<current action>' reaction" when pet is actively playing a reaction
//! - Open Control Center

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickMenuPetItem {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickMenuStateDto {
    pub language: String,
    pub enabled: bool,
    pub active_species: String,
    pub current_action: Option<String>,
    pub middle_menu_enabled: bool,
    pub pets: Vec<QuickMenuPetItem>,
}

#[cfg(windows)]
mod imp {
    use super::QuickMenuStateDto;
    use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
    use std::sync::{Mutex, OnceLock};
    use std::thread;
    use tauri::{AppHandle, Emitter};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu, DestroyWindow,
        DispatchMessageW, GetCursorPos, GetMessageW, KillTimer, PostMessageW, RegisterClassW,
        SetForegroundWindow, SetTimer, TrackPopupMenuEx, TranslateMessage, HMENU, MF_CHECKED,
        MF_POPUP, MF_SEPARATOR, MF_STRING, MSG, TPM_LEFTALIGN, TPM_NONOTIFY, TPM_RETURNCMD,
        TPM_TOPALIGN, WM_APP, WM_CLOSE, WM_NULL, WM_TIMER, WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    const WM_HOLD_START: u32 = WM_APP + 21;
    const WM_HOLD_CANCEL: u32 = WM_APP + 22;
    const TIMER_HOLD_ID: usize = 42;
    const HOLD_DELAY_MS: u32 = 1000;
    const MOVE_CANCEL_PX: i32 = 6;

    const CMD_TOGGLE: u32 = 1001;
    const CMD_OPEN: u32 = 1002;
    const CMD_DISABLE_ACTION: u32 = 1003;
    const CMD_PET_BASE: u32 = 2000;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static STATE: OnceLock<Mutex<QuickMenuStateDto>> = OnceLock::new();
    static MENU_HWND: AtomicIsize = AtomicIsize::new(0);
    static RUNNING: AtomicBool = AtomicBool::new(false);
    static HOLDING: AtomicBool = AtomicBool::new(false);
    static START_X: AtomicU32 = AtomicU32::new(0);
    static START_Y: AtomicU32 = AtomicU32::new(0);

    fn state() -> &'static Mutex<QuickMenuStateDto> {
        STATE.get_or_init(|| Mutex::new(QuickMenuStateDto::default()))
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn action_label(action: &str, zh: bool) -> &'static str {
        if zh {
            match action {
                "move" => "移动",
                "click" => "点击",
                "drag" => "拖拽",
                "scroll" => "滚轮",
                "shake" => "剧烈晃动",
                "purr" => "轻晃呼噜",
                "rest" => "休息睡觉",
                "meow" => "音量叫声",
                "busy" => "系统忙碌",
                _ => "当前动作",
            }
        } else {
            match action {
                "move" => "Move",
                "click" => "Click",
                "drag" => "Drag",
                "scroll" => "Scroll",
                "shake" => "Hard shake",
                "purr" => "Gentle shake",
                "rest" => "Rest",
                "meow" => "Volume call",
                "busy" => "Busy spinner",
                _ => "current action",
            }
        }
    }

    unsafe fn show_popup_menu(hwnd: HWND) {
        let snap = state().lock().unwrap().clone();
        if !snap.middle_menu_enabled {
            return;
        }
        let zh = snap.language != "en";

        let Ok(root_menu) = CreatePopupMenu() else {
            return;
        };

        let toggle_text = if snap.enabled {
            if zh { "隐藏伙伴" } else { "Hide companion" }
        } else if zh {
            "显示伙伴"
        } else {
            "Show companion"
        };
        let w_toggle = to_wide(toggle_text);
        let _ = AppendMenuW(root_menu, MF_STRING, CMD_TOGGLE as usize, PCWSTR(w_toggle.as_ptr()));

        // Pet chooser submenu
        let pets_capped: Vec<_> = snap.pets.iter().take(80).collect();
        let mut sub_menu: Option<HMENU> = None;
        if !pets_capped.is_empty() {
            if let Ok(sub) = CreatePopupMenu() {
                for (idx, item) in pets_capped.iter().enumerate() {
                    let mut flags = MF_STRING;
                    if item.id == snap.active_species {
                        flags |= MF_CHECKED;
                    }
                    let w_lbl = to_wide(&item.label);
                    let _ = AppendMenuW(
                        sub,
                        flags,
                        (CMD_PET_BASE as usize) + idx,
                        PCWSTR(w_lbl.as_ptr()),
                    );
                }
                let sub_title = to_wide(if zh { "切换伙伴" } else { "Choose companion" });
                let _ = AppendMenuW(
                    root_menu,
                    MF_POPUP,
                    sub.0 as usize,
                    PCWSTR(sub_title.as_ptr()),
                );
                sub_menu = Some(sub);
            }
        }

        // Contextual "Disable <action> reaction"
        if snap.enabled {
            if let Some(ref act) = snap.current_action {
                let text = if zh {
                    format!("关闭「{}」反应", action_label(act, true))
                } else {
                    format!("Disable \"{}\" reaction", action_label(act, false))
                };
                let w_dis = to_wide(&text);
                let _ = AppendMenuW(
                    root_menu,
                    MF_STRING,
                    CMD_DISABLE_ACTION as usize,
                    PCWSTR(w_dis.as_ptr()),
                );
            }
        }

        let _ = AppendMenuW(root_menu, MF_SEPARATOR, 0, PCWSTR::null());
        let w_open = to_wide(if zh { "打开控制中心" } else { "Open Control Center" });
        let _ = AppendMenuW(root_menu, MF_STRING, CMD_OPEN as usize, PCWSTR(w_open.as_ptr()));

        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let _ = SetForegroundWindow(hwnd);
        let chosen = TrackPopupMenuEx(
            root_menu,
            (TPM_LEFTALIGN | TPM_TOPALIGN | TPM_RETURNCMD | TPM_NONOTIFY).0,
            pt.x,
            pt.y,
            hwnd,
            None,
        )
        .0 as u32;
        let _ = PostMessageW(hwnd, WM_NULL, WPARAM(0), LPARAM(0));

        if let Some(sub) = sub_menu {
            let _ = DestroyMenu(sub);
        }
        let _ = DestroyMenu(root_menu);

        if chosen == 0 {
            return;
        }
        let Some(app) = APP.get() else {
            return;
        };

        let cmd = if chosen == CMD_TOGGLE {
            if snap.enabled {
                "hide".to_string()
            } else {
                "show".to_string()
            }
        } else if chosen == CMD_OPEN {
            crate::show_control_center_window(app);
            "open".to_string()
        } else if chosen == CMD_DISABLE_ACTION {
            if let Some(act) = snap.current_action {
                format!("disable:{act}")
            } else {
                return;
            }
        } else if chosen >= CMD_PET_BASE {
            let idx = (chosen - CMD_PET_BASE) as usize;
            if let Some(item) = pets_capped.get(idx) {
                format!("animal:{}", item.id)
            } else {
                return;
            }
        } else {
            return;
        };

        let _ = app.emit("pet://quick-menu", cmd);
    }

    unsafe extern "system" fn menu_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_HOLD_START => {
                let _ = SetTimer(hwnd, TIMER_HOLD_ID, HOLD_DELAY_MS, None);
                LRESULT(0)
            }
            WM_HOLD_CANCEL => {
                let _ = KillTimer(hwnd, TIMER_HOLD_ID);
                LRESULT(0)
            }
            WM_TIMER if wparam.0 == TIMER_HOLD_ID => {
                let _ = KillTimer(hwnd, TIMER_HOLD_ID);
                if HOLDING.swap(false, Ordering::SeqCst) {
                    show_popup_menu(hwnd);
                }
                LRESULT(0)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = APP.set(app);

        thread::Builder::new()
            .name("win32-quick-menu".into())
            .spawn(|| unsafe {
                let hinst = GetModuleHandleW(None)
                    .map(|m| HINSTANCE(m.0))
                    .unwrap_or_default();
                let class_name = to_wide("CursorXIIQuickMenuHost");
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(menu_wnd_proc),
                    hInstance: hinst,
                    lpszClassName: PCWSTR(class_name.as_ptr()),
                    ..Default::default()
                };
                let _ = RegisterClassW(&wc);

                let Ok(hwnd) = CreateWindowExW(
                    WS_EX_TOOLWINDOW,
                    PCWSTR(class_name.as_ptr()),
                    PCWSTR::null(),
                    WS_POPUP,
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    hinst,
                    None,
                ) else {
                    RUNNING.store(false, Ordering::SeqCst);
                    return;
                };

                MENU_HWND.store(hwnd.0 as isize, Ordering::Release);

                let mut msg = MSG::default();
                while RUNNING.load(Ordering::Relaxed)
                    && GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool()
                {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                MENU_HWND.store(0, Ordering::Release);
                let _ = DestroyWindow(hwnd);
            })
            .ok();
    }

    pub fn sync_state(next: QuickMenuStateDto) {
        *state().lock().unwrap() = next;
    }

    pub fn on_middle_down(x: i32, y: i32) {
        let enabled = state().lock().unwrap().middle_menu_enabled;
        if !enabled {
            return;
        }
        START_X.store(x as u32, Ordering::Relaxed);
        START_Y.store(y as u32, Ordering::Relaxed);
        HOLDING.store(true, Ordering::Release);
        let raw = MENU_HWND.load(Ordering::Acquire);
        if raw != 0 {
            unsafe {
                let _ = PostMessageW(HWND(raw as *mut _), WM_HOLD_START, WPARAM(0), LPARAM(0));
            }
        }
    }

    pub fn on_middle_move(x: i32, y: i32) {
        if !HOLDING.load(Ordering::Acquire) {
            return;
        }
        let sx = START_X.load(Ordering::Relaxed) as i32;
        let sy = START_Y.load(Ordering::Relaxed) as i32;
        if (x - sx).abs() > MOVE_CANCEL_PX || (y - sy).abs() > MOVE_CANCEL_PX {
            on_middle_up();
        }
    }

    pub fn on_middle_up() {
        if HOLDING.swap(false, Ordering::SeqCst) {
            let raw = MENU_HWND.load(Ordering::Acquire);
            if raw != 0 {
                unsafe {
                    let _ = PostMessageW(HWND(raw as *mut _), WM_HOLD_CANCEL, WPARAM(0), LPARAM(0));
                }
            }
        }
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
        on_middle_up();
        let raw = MENU_HWND.load(Ordering::Acquire);
        if raw != 0 {
            unsafe {
                let _ = PostMessageW(HWND(raw as *mut _), WM_CLOSE, WPARAM(0), LPARAM(0));
            }
        }
    }
}

#[cfg(windows)]
pub use imp::{on_middle_down, on_middle_move, on_middle_up, start, stop, sync_state};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}
#[cfg(not(windows))]
pub fn sync_state(_next: QuickMenuStateDto) {}
#[cfg(not(windows))]
pub fn on_middle_down(_x: i32, _y: i32) {}
#[cfg(not(windows))]
pub fn on_middle_move(_x: i32, _y: i32) {}
#[cfg(not(windows))]
pub fn on_middle_up() {}
#[cfg(not(windows))]
pub fn stop() {}
