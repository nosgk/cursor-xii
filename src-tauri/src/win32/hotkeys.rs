//! Native Win32 Global Hotkey Manager (P2-1).
//!
//! Supports:
//! - Customizable toggle shortcut (default `Ctrl+Alt+P`, requires >= 2 modifiers or F-key)
//! - Up to 9 customizable action shortcuts (`move`, `click`, `drag`, `scroll`, `shake`, `purr`, `rest`, `meow`, `busy`)
//! - Reserved-shortcut protection (`Ctrl+A/C/V/X/Z/Q/W`, `Alt+F4`)
//! - Conflict detection & reporting back to the Control Center UI
//! - Automatic pause while user is recording a shortcut, plus bare-key foreground exclusion when Control Center is focused.

use serde::{Deserialize, Serialize};
#[cfg(not(windows))]
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyApplyResult {
    pub failed_toggle: bool,
    pub failed_actions: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedShortcut {
    pub modifiers: u32,
    pub vk: u32,
    pub has_modifier: bool,
}

pub const MOD_ALT_BIT: u32 = 0x0001;
pub const MOD_CTRL_BIT: u32 = 0x0002;
pub const MOD_SHIFT_BIT: u32 = 0x0004;
pub const MOD_WIN_BIT: u32 = 0x0008;

/// Checks whether a normalized shortcut string is reserved by Windows / essential editing commands.
pub fn is_reserved_combo(combo: &str) -> bool {
    let Some(p) = parse_shortcut(combo) else {
        return false;
    };
    // Ctrl/Win + A, C, V, X, Z, Q, W (with no Alt/Shift)
    if (p.modifiers == MOD_CTRL_BIT || p.modifiers == MOD_WIN_BIT)
        && matches!(p.vk, 0x41 | 0x43 | 0x56 | 0x58 | 0x5A | 0x51 | 0x57)
    {
        return true;
    }
    // Alt + F4
    if p.modifiers == MOD_ALT_BIT && p.vk == 0x73 {
        return true;
    }
    false
}

/// Parses both classic (`Ctrl+Alt+P`, `Alt+Shift+C`) and DOM `event.code` (`Control+KeyP`, `Alt+Digit1`, `F8`) formats.
pub fn parse_shortcut(raw: &str) -> Option<ParsedShortcut> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 48 {
        return None;
    }
    let parts: Vec<&str> = trimmed.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        return None;
    }

    let mut modifiers: u32 = 0;
    let key_part = *parts.last()?;
    for &m in &parts[..parts.len() - 1] {
        match m.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => modifiers |= MOD_CTRL_BIT,
            "alt" => modifiers |= MOD_ALT_BIT,
            "shift" => modifiers |= MOD_SHIFT_BIT,
            "meta" | "win" | "super" | "cmd" => modifiers |= MOD_WIN_BIT,
            _ => return None,
        }
    }

    let vk = parse_vk(key_part)?;
    Some(ParsedShortcut {
        modifiers,
        vk,
        has_modifier: modifiers != 0,
    })
}

fn parse_vk(token: &str) -> Option<u32> {
    if let Some(ch) = token.strip_prefix("Key") {
        let b = ch.as_bytes();
        if b.len() == 1 && b[0].is_ascii_alphabetic() {
            return Some(b[0].to_ascii_uppercase() as u32);
        }
        return None;
    }
    if let Some(d) = token.strip_prefix("Digit") {
        let b = d.as_bytes();
        if b.len() == 1 && b[0].is_ascii_digit() {
            return Some(b[0] as u32);
        }
        return None;
    }
    if token.len() == 1 {
        let b = token.as_bytes()[0];
        if b.is_ascii_alphabetic() {
            return Some(b.to_ascii_uppercase() as u32);
        }
        if b.is_ascii_digit() {
            return Some(b as u32);
        }
    }
    let up = token.to_ascii_uppercase();
    if let Some(rest) = up.strip_prefix('F') {
        if let Ok(n) = rest.parse::<u32>() {
            if (1..=24).contains(&n) {
                return Some(0x70 + (n - 1));
            }
        }
    }
    match token {
        "Space" | "space" => Some(0x20),
        "Enter" | "enter" => Some(0x0D),
        "ArrowLeft" | "Left" => Some(0x25),
        "ArrowUp" | "Up" => Some(0x26),
        "ArrowRight" | "Right" => Some(0x27),
        "ArrowDown" | "Down" => Some(0x28),
        "Minus" => Some(0xBD),
        "Equal" => Some(0xBB),
        "BracketLeft" => Some(0xDB),
        "BracketRight" => Some(0xDD),
        "Backslash" => Some(0xDC),
        "Semicolon" => Some(0xBA),
        "Quote" => Some(0xDE),
        "Comma" => Some(0xBC),
        "Period" => Some(0xBE),
        "Slash" => Some(0xBF),
        "Backquote" => Some(0xC0),
        _ => None,
    }
}

#[cfg(windows)]
mod imp {
    use super::{is_reserved_combo, parse_shortcut, HotkeyApplyResult};
    use std::collections::BTreeMap;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::{Mutex, OnceLock};
    use std::thread;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::Win32::Foundation::{HWND, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PeekMessageW,
        PostThreadMessageW, MSG, PM_NOREMOVE, WM_APP, WM_HOTKEY, WM_QUIT,
    };

    const WM_RECONCILE: u32 = WM_APP + 11;
    const TOGGLE_ID: i32 = 1;
    const ACTION_BASE_ID: i32 = 100;

    #[derive(Clone, Default)]
    struct DesiredBindings {
        toggle: String,
        actions: BTreeMap<String, String>,
        global_enabled: bool,
        recording: bool,
    }

    struct ActiveBinding {
        id: i32,
        action: Option<String>, // None = toggle
        bare_key: bool,
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static THREAD_ID: AtomicU32 = AtomicU32::new(0);
    static RUNNING: AtomicBool = AtomicBool::new(false);
    static DESIRED: OnceLock<Mutex<DesiredBindings>> = OnceLock::new();
    static LAST_RESULT: OnceLock<Mutex<HotkeyApplyResult>> = OnceLock::new();

    fn desired() -> &'static Mutex<DesiredBindings> {
        DESIRED.get_or_init(|| Mutex::new(DesiredBindings::default()))
    }

    fn last_result() -> &'static Mutex<HotkeyApplyResult> {
        LAST_RESULT.get_or_init(|| Mutex::new(HotkeyApplyResult::default()))
    }

    fn notify_reconcile() {
        let tid = THREAD_ID.load(Ordering::Acquire);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_RECONCILE, WPARAM(0), windows::Win32::Foundation::LPARAM(0));
            }
        }
    }

    unsafe fn reconcile_on_thread(active: &mut Vec<ActiveBinding>) {
        // 1. Unregister all previously active hotkeys
        for b in active.drain(..) {
            let _ = UnregisterHotKey(HWND::default(), b.id);
        }

        let cfg = desired().lock().unwrap().clone();
        let mut result = HotkeyApplyResult::default();

        if cfg.recording {
            *last_result().lock().unwrap() = result.clone();
            if let Some(app) = APP.get() {
                let _ = app.emit("pet://hotkey-conflicts", result);
            }
            return;
        }

        // 2. Register toggle hotkey (always active unless empty or invalid)
        let mut toggle_parsed = None;
        if !cfg.toggle.trim().is_empty() {
            if let Some(p) = parse_shortcut(&cfg.toggle) {
                if !is_reserved_combo(&cfg.toggle) {
                    let mods = HOT_KEY_MODIFIERS(p.modifiers | MOD_NOREPEAT.0);
                    if RegisterHotKey(HWND::default(), TOGGLE_ID, mods, p.vk).is_ok() {
                        active.push(ActiveBinding {
                            id: TOGGLE_ID,
                            action: None,
                            bare_key: !p.has_modifier,
                        });
                        toggle_parsed = Some(p);
                    } else {
                        result.failed_toggle = true;
                    }
                } else {
                    result.failed_toggle = true;
                }
            } else {
                result.failed_toggle = true;
            }
        }

        // 3. Register action hotkeys (when global shortcuts enabled)
        if cfg.global_enabled {
            let mut next_id = ACTION_BASE_ID;
            let mut seen_combos = Vec::new();
            if let Some(tp) = toggle_parsed {
                seen_combos.push((tp.modifiers, tp.vk));
            }

            for (action_id, combo) in &cfg.actions {
                let Some(p) = parse_shortcut(combo) else {
                    result.failed_actions.push(action_id.clone());
                    continue;
                };
                if is_reserved_combo(combo) || seen_combos.contains(&(p.modifiers, p.vk)) {
                    result.failed_actions.push(action_id.clone());
                    continue;
                }
                let mods = HOT_KEY_MODIFIERS(p.modifiers | MOD_NOREPEAT.0);
                let id = next_id;
                next_id += 1;
                if RegisterHotKey(HWND::default(), id, mods, p.vk).is_ok() {
                    seen_combos.push((p.modifiers, p.vk));
                    active.push(ActiveBinding {
                        id,
                        action: Some(action_id.clone()),
                        bare_key: !p.has_modifier,
                    });
                } else {
                    result.failed_actions.push(action_id.clone());
                }
            }
        }

        *last_result().lock().unwrap() = result.clone();
        if let Some(app) = APP.get() {
            let _ = app.emit("pet://hotkey-conflicts", result);
        }
    }

    unsafe fn foreground_belongs_to_self() -> bool {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return false;
        }
        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(fg, Some(&mut pid as *mut u32));
        pid == std::process::id()
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = APP.set(app.clone());

        thread::Builder::new()
            .name("win32-hotkeys".into())
            .spawn(move || unsafe {
                // Force creation of this thread's message queue before publishing thread ID
                let mut init_msg = MSG::default();
                let _ = PeekMessageW(&mut init_msg, HWND::default(), 0, 0, PM_NOREMOVE);

                let tid = GetCurrentThreadId();
                THREAD_ID.store(tid, Ordering::Release);

                let mut active: Vec<ActiveBinding> = Vec::new();
                reconcile_on_thread(&mut active);

                let mut msg = MSG::default();
                while RUNNING.load(Ordering::Relaxed)
                    && GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool()
                {
                    if msg.message == WM_RECONCILE {
                        reconcile_on_thread(&mut active);
                    } else if msg.message == WM_HOTKEY {
                        let hk_id = msg.wParam.0 as i32;
                        if let Some(binding) = active.iter().find(|b| b.id == hk_id) {
                            if binding.bare_key && foreground_belongs_to_self() {
                                continue;
                            }
                            match &binding.action {
                                None => {
                                    let st = app.state::<crate::AppState>();
                                    let mut cfg = st.config.lock().unwrap().clone();
                                    cfg.paused = !cfg.paused;
                                    crate::apply_and_broadcast_config(&app, cfg);
                                }
                                Some(action_id) => {
                                    let _ = app.emit_to(
                                        "overlay",
                                        "pet://hotkey-action",
                                        action_id.clone(),
                                    );
                                }
                            }
                        }
                    }
                }

                for b in active.drain(..) {
                    let _ = UnregisterHotKey(HWND::default(), b.id);
                }
                THREAD_ID.store(0, Ordering::Release);
            })
            .ok();
    }

    pub fn sync_config(toggle: String, actions: BTreeMap<String, String>, global_enabled: bool) {
        {
            let mut d = desired().lock().unwrap();
            d.toggle = toggle;
            d.actions = actions;
            d.global_enabled = global_enabled;
        }
        notify_reconcile();
    }

    pub fn set_recording(recording: bool) {
        {
            let mut d = desired().lock().unwrap();
            if d.recording == recording {
                return;
            }
            d.recording = recording;
        }
        notify_reconcile();
    }

    pub fn get_conflicts() -> HotkeyApplyResult {
        last_result().lock().unwrap().clone()
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
        let tid = THREAD_ID.load(Ordering::Acquire);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), windows::Win32::Foundation::LPARAM(0));
            }
        }
    }
}

#[cfg(windows)]
pub use imp::{get_conflicts, set_recording, start, stop, sync_config};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}
#[cfg(not(windows))]
pub fn sync_config(_toggle: String, _actions: BTreeMap<String, String>, _global_enabled: bool) {}
#[cfg(not(windows))]
pub fn set_recording(_recording: bool) {}
#[cfg(not(windows))]
pub fn get_conflicts() -> HotkeyApplyResult {
    HotkeyApplyResult::default()
}
#[cfg(not(windows))]
pub fn stop() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_classic_and_dom_code_shortcuts() {
        let p1 = parse_shortcut("Ctrl+Alt+P").unwrap();
        assert_eq!(p1.modifiers, MOD_CTRL_BIT | MOD_ALT_BIT);
        assert_eq!(p1.vk, b'P' as u32);
        assert!(p1.has_modifier);

        let p2 = parse_shortcut("Control+Shift+KeyK").unwrap();
        assert_eq!(p2.modifiers, MOD_CTRL_BIT | MOD_SHIFT_BIT);
        assert_eq!(p2.vk, b'K' as u32);

        let p3 = parse_shortcut("F9").unwrap();
        assert_eq!(p3.modifiers, 0);
        assert_eq!(p3.vk, 0x78);
        assert!(!p3.has_modifier);
    }

    #[test]
    fn blocks_reserved_system_combos() {
        assert!(is_reserved_combo("Ctrl+C"));
        assert!(is_reserved_combo("Control+KeyV"));
        assert!(is_reserved_combo("Alt+F4"));
        assert!(!is_reserved_combo("Ctrl+Alt+P"));
        assert!(!is_reserved_combo("Ctrl+Shift+C"));
    }
}
