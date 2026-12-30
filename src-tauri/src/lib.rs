pub mod animals;
pub mod config;
pub mod events;
pub mod tray;
pub mod win32;

use animals::StoredAnimalPackDto;
use config::{load_config, save_config, PetConfig};
use events::{GlobalInputEvent, OverlayBounds, RuntimeStatus};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
#[cfg(not(windows))]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use win32::hotkeys::HotkeyApplyResult;
use win32::quick_menu::QuickMenuStateDto;

pub struct AppState {
    pub config: Mutex<PetConfig>,
    pub overlay_bounds: Mutex<OverlayBounds>,
    pub idle_cursor_hidden: AtomicBool,
    pub surface_yielded: AtomicBool,
    pub main_stage_active: AtomicBool,
    pub in_app_stage: AtomicBool,
    pub main_window_active: AtomicBool,
    pub remote_session: AtomicBool,
    pub elevated: bool,
    pub elevated_foreground: AtomicBool,
    pub overlay_status: Mutex<String>,
    pub language: Mutex<String>,
    pub single_instance: Mutex<Option<win32::elevation::SingleInstanceGuard>>,
}

pub fn set_main_window_active(app: &AppHandle, active: bool) {
    let state = app.state::<AppState>();
    let prev = state.main_window_active.swap(active, Ordering::SeqCst);
    if prev != active {
        let mut ev = GlobalInputEvent::simple("main_window", 0.0, 0.0);
        ev.main_window_active = Some(active);
        let _ = app.emit_to("main", "pet://input", ev);
    }
}

pub fn show_control_center_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        set_main_window_active(app, true);
    }
}

pub fn sync_native_cursor_hidden(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = state.config.lock().unwrap().clone();
    let overlay_active = cfg.overlay_enabled && !cfg.paused;
    let yielded = state.surface_yielded.load(Ordering::Acquire);
    let in_app_stage = state.in_app_stage.load(Ordering::Acquire);
    let remote = state.remote_session.load(Ordering::Acquire);
    let idle_hidden = state.idle_cursor_hidden.load(Ordering::Acquire);
    let should_hide = overlay_active
        && !yielded
        && !in_app_stage
        && !remote
        && (cfg.uses_custom_pointer() || (cfg.hide_pointer_on_idle && idle_hidden));
    if should_hide {
        win32::cursor_composite::leave();
    }
    win32::cursor_hide::set_hidden(should_hide);
}

pub fn set_surface_yielded(app: &AppHandle, yielded: bool) {
    let state = app.state::<AppState>();
    let prev = state.surface_yielded.swap(yielded, Ordering::SeqCst);
    if prev != yielded {
        if yielded {
            state.idle_cursor_hidden.store(false, Ordering::Release);
        } else {
            win32::cursor_composite::leave();
        }
        sync_native_cursor_hidden(app);
    }
}

pub fn set_in_app_stage(app: &AppHandle, in_stage: bool) {
    let state = app.state::<AppState>();
    let prev = state.in_app_stage.swap(in_stage, Ordering::SeqCst);
    if prev != in_stage {
        if in_stage {
            state.idle_cursor_hidden.store(false, Ordering::Release);
            win32::cursor_composite::leave();
        }
        sync_native_cursor_hidden(app);
        let mut ev = GlobalInputEvent::simple("app_stage", 0.0, 0.0);
        ev.in_app_stage = Some(in_stage);
        let _ = app.emit_to("overlay", "pet://input", ev.clone());
        let _ = app.emit_to("main", "pet://input", ev);
    }
}

pub fn set_remote_session(app: &AppHandle, remote: bool) {
    let state = app.state::<AppState>();
    let prev = state.remote_session.swap(remote, Ordering::SeqCst);
    if prev != remote {
        if remote {
            win32::cursor_composite::leave();
        }
        sync_native_cursor_hidden(app);
        tray::update_tray_tooltip(app);
    }
}

pub fn set_elevated_foreground(app: &AppHandle, elevated_fg: bool) {
    let state = app.state::<AppState>();
    state
        .elevated_foreground
        .store(elevated_fg, Ordering::Release);
}

pub fn graceful_handoff_exit(app: &AppHandle) {
    win32::stop_all_hooks();
    // Release the single-instance mutex BEFORE WebView2 teardown so an incoming
    // elevated process can immediately acquire it without timing out.
    if let Some(state) = app.try_state::<AppState>() {
        if let Ok(mut guard) = state.single_instance.lock() {
            let _ = guard.take();
        }
    }
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.hide();
    }
    app.exit(0);
}

pub fn relaunch_as_admin_internal(app: &AppHandle) -> Result<(), String> {
    win32::elevation::relaunch_elevated()?;
    graceful_handoff_exit(app);
    Ok(())
}

pub fn apply_and_broadcast_config(app: &AppHandle, raw_cfg: PetConfig) {
    let next_cfg = raw_cfg.normalized();
    let state = app.state::<AppState>();
    let prev_cfg = {
        let mut guard = state.config.lock().unwrap();
        let prev = guard.clone();
        *guard = next_cfg.clone();
        prev
    };
    save_config(&next_cfg);

    let prev_overlay_active = prev_cfg.overlay_enabled && !prev_cfg.paused;
    let overlay_active = next_cfg.overlay_enabled && !next_cfg.paused;
    if !overlay_active || !next_cfg.hide_pointer_on_idle {
        state.idle_cursor_hidden.store(false, Ordering::Release);
    }
    if !overlay_active || !next_cfg.panel_cursor_composite {
        win32::cursor_composite::leave();
    }

    if let Some(overlay) = app.get_webview_window("overlay") {
        if prev_cfg.hide_on_screenshot != next_cfg.hide_on_screenshot {
            let _ = win32::overlay::set_exclude_from_capture(&overlay, next_cfg.hide_on_screenshot);
        }
        if overlay_active {
            if !prev_overlay_active {
                win32::overlay::show_overlay_noactivate(&overlay);
                let mut bounds_guard = state.overlay_bounds.lock().unwrap();
                let _ = win32::overlay::reinforce_topmost(&overlay, &mut bounds_guard);
            }
        } else if prev_overlay_active {
            let _ = overlay.hide();
        }
    }

    win32::hotkeys::sync_config(
        next_cfg.toggle_hotkey.clone(),
        next_cfg.action_hotkeys.clone(),
        next_cfg.global_shortcuts_enabled && overlay_active,
    );

    sync_native_cursor_hidden(app);
    if win32::autostart::is_launch_at_startup_enabled() != next_cfg.launch_at_startup {
        win32::autostart::set_launch_at_startup(next_cfg.launch_at_startup);
    }
    tray::refresh_tray_menu(app);

    let _ = app.emit("pet://config", next_cfg);
}

#[tauri::command]
fn get_config(state: tauri::State<AppState>) -> PetConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn update_config(app: AppHandle, config: PetConfig) {
    apply_and_broadcast_config(&app, config);
}

#[tauri::command]
fn toggle_pause(app: AppHandle, state: tauri::State<AppState>) -> bool {
    let mut cfg = state.config.lock().unwrap().clone();
    cfg.paused = !cfg.paused;
    let paused = cfg.paused;
    apply_and_broadcast_config(&app, cfg);
    paused
}

#[tauri::command]
fn set_idle_cursor_hidden(app: AppHandle, state: tauri::State<AppState>, hidden: bool) {
    state.idle_cursor_hidden.store(hidden, Ordering::Release);
    sync_native_cursor_hidden(&app);
}

#[tauri::command]
fn set_main_stage_state(
    app: AppHandle,
    state: tauri::State<AppState>,
    stage_active: bool,
    pointer_inside: Option<bool>,
) {
    state.main_stage_active.store(stage_active, Ordering::Release);
    if !stage_active || pointer_inside == Some(false) {
        set_in_app_stage(&app, false);
    } else {
        // Always evaluate via the same authoritative Z-order check so main & cursor_watch never ping-pong
        win32::cursor_watch::refresh_in_app_stage(&app);
    }
}

#[tauri::command]
fn set_overlay_status(app: AppHandle, state: tauri::State<AppState>, status: String) {
    {
        let mut st = state.overlay_status.lock().unwrap();
        if *st == status {
            return;
        }
        *st = status;
    }
    tray::update_tray_tooltip(&app);
}

#[tauri::command]
fn set_panel_pet_bitmap(rgba: Vec<u8>, size_pct: u8) {
    win32::cursor_composite::set_pet_bitmap(rgba, size_pct);
}

#[tauri::command]
fn set_hotkey_recording(recording: bool) {
    win32::hotkeys::set_recording(recording);
}

#[tauri::command]
fn get_hotkey_conflicts() -> HotkeyApplyResult {
    win32::hotkeys::get_conflicts()
}

#[tauri::command]
fn sync_quick_menu_state(
    app: AppHandle,
    state: tauri::State<AppState>,
    menu_state: QuickMenuStateDto,
) {
    let normalized_lang = if tray::is_zh_language(&menu_state.language) {
        "zh-CN".to_string()
    } else {
        "en".to_string()
    };
    let lang_changed = {
        let mut lang_guard = state.language.lock().unwrap();
        if *lang_guard != normalized_lang {
            *lang_guard = normalized_lang;
            true
        } else {
            false
        }
    };
    win32::quick_menu::sync_state(menu_state);
    if lang_changed {
        tray::refresh_tray_menu(&app);
    }
}

#[tauri::command]
fn set_ui_language(app: AppHandle, state: tauri::State<AppState>, language: String) {
    let normalized = if tray::is_zh_language(&language) {
        "zh-CN".to_string()
    } else {
        "en".to_string()
    };
    let changed = {
        let mut guard = state.language.lock().unwrap();
        if *guard != normalized {
            *guard = normalized;
            true
        } else {
            false
        }
    };
    if changed {
        tray::refresh_tray_menu(&app);
    }
}

#[tauri::command]
fn get_runtime_status(state: tauri::State<AppState>) -> RuntimeStatus {
    RuntimeStatus {
        elevated: state.elevated,
        elevated_foreground: state.elevated_foreground.load(Ordering::Acquire),
        remote_session: state.remote_session.load(Ordering::Acquire),
    }
}

#[tauri::command]
fn get_main_window_active(state: tauri::State<AppState>) -> bool {
    state.main_window_active.load(Ordering::Acquire)
}

#[tauri::command]
fn relaunch_as_admin(app: AppHandle) -> Result<(), String> {
    relaunch_as_admin_internal(&app)
}

#[tauri::command]
fn get_overlay_bounds(state: tauri::State<AppState>) -> OverlayBounds {
    *state.overlay_bounds.lock().unwrap()
}

#[tauri::command]
fn list_animal_packs() -> Vec<StoredAnimalPackDto> {
    animals::list_animal_packs()
}

#[tauri::command]
fn import_animal_pack(
    app: AppHandle,
    id: String,
    filename: String,
    base64: String,
) -> Result<String, String> {
    let saved = animals::save_animal_pack(&id, &filename, &base64)?;
    let _ = app.emit("pet://animals", saved.clone());
    Ok(saved)
}

#[tauri::command]
fn delete_animal_pack(app: AppHandle, id: String) -> Result<(), String> {
    animals::delete_animal_pack(&id)?;
    let _ = app.emit("pet://animals", id);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Handle `--restore` and `--guard <parent> <active>` recovery flags before GUI startup
    if let Some(exit_code) = win32::cursor_hide::handle_cli_flags() {
        std::process::exit(exit_code);
    }

    let args: Vec<String> = std::env::args().collect();
    let is_elevated_relaunch = args.iter().any(|a| a == "--elevated");
    let is_startup = args.iter().any(|a| a == "--startup");
    let start_minimized = is_startup || args.iter().any(|a| a == "--minimized");
    let self_elevated = win32::elevation::is_elevated();

    // Safety net: always restore Windows system cursors & log panics before doing anything else
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        win32::cursor_composite::leave();
        win32::cursor_hide::restore_system_cursors();
        win32::autostart::log_startup_error(&format!(
            "panic ({}, elevated={}): {info}",
            if is_startup { "startup" } else { "runtime" },
            self_elevated
        ));
        prev_hook(info);
    }));

    // Enforce single instance; elevated launches (either `--elevated` or manual "Run as Admin")
    // signal any running non-elevated instance to exit cleanly and wait up to 10s to take over.
    let elevated_takeover = is_elevated_relaunch || self_elevated;
    let Some(single_instance_guard) =
        win32::elevation::acquire_single_instance(elevated_takeover)
    else {
        return;
    };

    let initial_cfg = load_config();

    let builder = tauri::Builder::default();
    #[cfg(not(windows))]
    let builder = builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.paused = !cfg.paused;
                    apply_and_broadcast_config(app, cfg);
                }
            })
            .build(),
    );

    let build_res = builder
        .manage(AppState {
            config: Mutex::new(initial_cfg.clone()),
            overlay_bounds: Mutex::new(OverlayBounds::default()),
            idle_cursor_hidden: AtomicBool::new(false),
            surface_yielded: AtomicBool::new(false),
            main_stage_active: AtomicBool::new(true),
            in_app_stage: AtomicBool::new(false),
            main_window_active: AtomicBool::new(!start_minimized),
            remote_session: AtomicBool::new(false),
            elevated: self_elevated,
            elevated_foreground: AtomicBool::new(false),
            overlay_status: Mutex::new("active".to_string()),
            language: Mutex::new("zh-CN".to_string()),
            single_instance: Mutex::new(Some(single_instance_guard)),
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            update_config,
            toggle_pause,
            set_idle_cursor_hidden,
            set_main_stage_state,
            set_overlay_status,
            set_panel_pet_bitmap,
            set_hotkey_recording,
            get_hotkey_conflicts,
            sync_quick_menu_state,
            set_ui_language,
            get_runtime_status,
            get_main_window_active,
            relaunch_as_admin,
            get_overlay_bounds,
            list_animal_packs,
            import_animal_pack,
            delete_animal_pack,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            // Listen for cross-instance show requests and elevated takeover handoffs
            win32::elevation::start_instance_signal_watchers(handle.clone(), self_elevated);

            // Isolate elevated WebView2 userDataFolder so High-IL never collides with a
            // Medium-IL `msedgewebview2.exe` flushing `%LOCALAPPDATA%\...\EBWebView`
            // (and never writes High-IL ACLs that would break subsequent standard launches).
            #[cfg(windows)]
            let elevated_data_dir = if self_elevated {
                app.path()
                    .app_local_data_dir()
                    .ok()
                    .map(|dir| dir.join("EBWebView-Elevated"))
            } else {
                None
            };
            #[cfg(windows)]
            if let Some(ref dir) = elevated_data_dir {
                let _ = std::fs::create_dir_all(dir);
            }

            let initial_overlay_active = initial_cfg.overlay_enabled && !initial_cfg.paused;
            let window_configs = app.config().app.windows.clone();
            for win_cfg in &window_configs {
                if app.get_webview_window(&win_cfg.label).is_some() {
                    continue;
                }
                let mut builder = tauri::WebviewWindowBuilder::from_config(&handle, win_cfg)?;
                if start_minimized && win_cfg.label == "main" {
                    builder = builder.visible(false);
                }
                if !initial_overlay_active && win_cfg.label == "overlay" {
                    builder = builder.visible(false);
                }
                #[cfg(windows)]
                if let Some(ref dir) = elevated_data_dir {
                    builder = builder.data_directory(dir.clone());
                }
                if let Err(err) = builder.build() {
                    win32::autostart::log_startup_error(&format!(
                        "failed to build webview window `{}` (elevated={}): {err}",
                        win_cfg.label, self_elevated
                    ));
                    return Err(err.into());
                }
            }

            // Configure Windows 11 system tray
            tray::setup_tray(&handle)?;

            // Non-Windows fallback shortcut (Windows uses native `win32::hotkeys`)
            #[cfg(not(windows))]
            {
                let pause_shortcut =
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP);
                let _ = app.global_shortcut().register(pause_shortcut);
            }

            // Configure multi-monitor transparent click-through overlay & screenshot privacy
            if let Some(overlay) = app.get_webview_window("overlay") {
                let bounds = win32::overlay::configure_overlay_window(&overlay);
                let _ = win32::overlay::set_exclude_from_capture(
                    &overlay,
                    initial_cfg.hide_on_screenshot,
                );
                *app.state::<AppState>().overlay_bounds.lock().unwrap() = bounds;
                if !initial_overlay_active {
                    let _ = overlay.hide();
                }
            }

            if start_minimized {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
            }

            // Apply initial cursor hiding, startup sync, and customizable global hotkeys
            sync_native_cursor_hidden(&handle);
            if win32::autostart::is_launch_at_startup_enabled() != initial_cfg.launch_at_startup {
                win32::autostart::set_launch_at_startup(initial_cfg.launch_at_startup);
            }
            win32::hotkeys::sync_config(
                initial_cfg.toggle_hotkey.clone(),
                initial_cfg.action_hotkeys.clone(),
                initial_cfg.global_shortcuts_enabled
                    && initial_cfg.overlay_enabled
                    && !initial_cfg.paused,
            );

            // Start native Win32 hooks (mouse coalescer, quick menu, hotkeys, touchpad, cursor watch, audio)
            win32::start_all_hooks(handle.clone());

            // PR #16 + Monitor Hotplug Guard
            let topmost_handle = handle.clone();
            thread::Builder::new()
                .name("overlay-topmost-guard".into())
                .spawn(move || loop {
                    thread::sleep(Duration::from_millis(350));
                    let active_now = {
                        let st = topmost_handle.state::<AppState>();
                        let c = st.config.lock().unwrap();
                        c.overlay_enabled
                            && !c.paused
                            && !st.surface_yielded.load(Ordering::Acquire)
                    };
                    if active_now {
                        if let Some(ov) = topmost_handle.get_webview_window("overlay") {
                            let st = topmost_handle.state::<AppState>();
                            let changed = {
                                let mut bounds_guard = st.overlay_bounds.lock().unwrap();
                                win32::overlay::reinforce_topmost(&ov, &mut bounds_guard)
                            };
                            if let Some(b) = changed {
                                let mut ev = GlobalInputEvent::simple("bounds", 0.0, 0.0);
                                ev.overlay_bounds = Some([
                                    b.x as f64,
                                    b.y as f64,
                                    b.width as f64,
                                    b.height as f64,
                                    b.scale_factor,
                                ]);
                                let _ = topmost_handle.emit_to("overlay", "pet://input", ev);
                            }
                        }
                    }
                })
                .ok();

            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the Control Center window hides it to tray so the desktop pet keeps roaming
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    set_main_window_active(window.app_handle(), false);
                }
            }
        })
        .build(tauri::generate_context!());

    let app = match build_res {
        Ok(app) => app,
        Err(err) => {
            win32::autostart::log_startup_error(&format!(
                "failed to build Tauri app (startup={}, elevated={}): {err}",
                is_startup, self_elevated
            ));
            if is_startup {
                return;
            }
            panic!("failed to build Cat cursor Tauri application: {err}");
        }
    };

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            win32::stop_all_hooks();
            if let Some(state) = app_handle.try_state::<AppState>() {
                if let Ok(mut guard) = state.single_instance.lock() {
                    let _ = guard.take();
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    /// WebView2 fails with `HRESULT 0x8007139F` (`ERROR_INVALID_STATE`) when two windows
    /// share the same `userDataFolder` (`dataDirectory`) but specify different
    /// `additionalBrowserArgs`. Also verify windows use `create: false` so `.setup()`
    /// can isolate elevated WebView2 profiles before creating any WebView2 controller.
    #[test]
    fn shared_webview2_windows_use_matching_browser_args() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("tauri.conf.json must be valid JSON");
        let windows = conf["app"]["windows"]
            .as_array()
            .expect("app.windows must be an array");
        assert!(windows.len() >= 2, "expected main and overlay windows");

        let mut args_by_data_dir: BTreeMap<String, (&str, Option<&str>)> = BTreeMap::new();
        for win in windows {
            let label = win["label"].as_str().unwrap_or("<unnamed>");
            assert_eq!(
                win.get("create").and_then(|v| v.as_bool()),
                Some(false),
                "Window `{label}` must set `create: false` so setup() can assign EBWebView-Elevated when running as Administrator"
            );
            let data_dir = win
                .get("dataDirectory")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let args = win.get("additionalBrowserArgs").and_then(|v| v.as_str());
            if let Some((prev_label, prev_args)) = args_by_data_dir.get(&data_dir) {
                assert_eq!(
                    *prev_args, args,
                    "Windows `{prev_label}` and `{label}` share WebView2 dataDirectory `{data_dir}` but have mismatched additionalBrowserArgs (causes 0x8007139F crash on Windows)"
                );
            } else {
                args_by_data_dir.insert(data_dir, (label, args));
            }
        }
    }
}
