pub mod animals;
pub mod config;
pub mod events;
pub mod tray;
pub mod win32;

use animals::StoredAnimalPackDto;
use config::{load_config, save_config, PetConfig};
use events::OverlayBounds;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub struct AppState {
    pub config: Mutex<PetConfig>,
    pub overlay_bounds: Mutex<OverlayBounds>,
    pub idle_cursor_hidden: AtomicBool,
    pub surface_yielded: AtomicBool,
}

pub fn show_control_center_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

pub fn sync_native_cursor_hidden(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = state.config.lock().unwrap().clone();
    let overlay_active = cfg.overlay_enabled && !cfg.paused;
    let yielded = state.surface_yielded.load(Ordering::Acquire);
    let idle_hidden = state.idle_cursor_hidden.load(Ordering::Acquire);
    let should_hide = overlay_active
        && !yielded
        && (cfg.hide_system_cursor || (cfg.hide_pointer_on_idle && idle_hidden));
    win32::cursor_hide::set_hidden(should_hide);
}

pub fn set_surface_yielded(app: &AppHandle, yielded: bool) {
    let state = app.state::<AppState>();
    let prev = state.surface_yielded.swap(yielded, Ordering::SeqCst);
    if prev != yielded {
        if yielded {
            state.idle_cursor_hidden.store(false, Ordering::Release);
        }
        sync_native_cursor_hidden(app);
    }
}

pub fn apply_and_broadcast_config(app: &AppHandle, next_cfg: PetConfig) {
    let state = app.state::<AppState>();
    {
        let mut guard = state.config.lock().unwrap();
        *guard = next_cfg.clone();
    }
    save_config(&next_cfg);

    let overlay_active = next_cfg.overlay_enabled && !next_cfg.paused;
    if !overlay_active || !next_cfg.hide_pointer_on_idle {
        state.idle_cursor_hidden.store(false, Ordering::Release);
    }

    if let Some(overlay) = app.get_webview_window("overlay") {
        if overlay_active {
            let _ = overlay.show();
            win32::overlay::reinforce_topmost(&overlay);
        } else {
            let _ = overlay.hide();
        }
    }

    sync_native_cursor_hidden(app);
    win32::autostart::set_launch_at_startup(next_cfg.launch_at_startup);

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
    // Safety net: always restore Windows system cursors even on unexpected panic
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        win32::cursor_hide::restore_system_cursors();
        prev_hook(info);
    }));

    let initial_cfg = load_config();
    let start_minimized = std::env::args().any(|a| a == "--minimized");

    let app = tauri::Builder::default()
        .plugin(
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
        )
        .manage(AppState {
            config: Mutex::new(initial_cfg.clone()),
            overlay_bounds: Mutex::new(OverlayBounds::default()),
            idle_cursor_hidden: AtomicBool::new(false),
            surface_yielded: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            update_config,
            toggle_pause,
            set_idle_cursor_hidden,
            get_overlay_bounds,
            list_animal_packs,
            import_animal_pack,
            delete_animal_pack,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            // Configure Windows 11 system tray
            tray::setup_tray(&handle)?;

            // Register global shortcut Ctrl+Alt+P to pause/resume pet
            let pause_shortcut =
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP);
            let _ = app.global_shortcut().register(pause_shortcut);

            // Configure multi-monitor transparent click-through overlay
            if let Some(overlay) = app.get_webview_window("overlay") {
                let bounds = win32::overlay::configure_overlay_window(&overlay);
                *app.state::<AppState>().overlay_bounds.lock().unwrap() = bounds;
                if !initial_cfg.overlay_enabled || initial_cfg.paused {
                    let _ = overlay.hide();
                }
            }

            if start_minimized {
                if let Some(main_win) = app.get_webview_window("main") {
                    let _ = main_win.hide();
                }
            }

            // Apply initial cursor hiding & startup registry
            sync_native_cursor_hidden(&handle);
            win32::autostart::set_launch_at_startup(initial_cfg.launch_at_startup);

            // Start native Win32 global mouse, busy/hint cursor, and Core Audio volume hooks
            win32::start_all_hooks(handle.clone());

            // Keep overlay smoothly above normal windows on Windows 11
            let topmost_handle = handle.clone();
            thread::Builder::new()
                .name("overlay-topmost-guard".into())
                .spawn(move || loop {
                    thread::sleep(Duration::from_millis(1600));
                    let active_now = {
                        let st = topmost_handle.state::<AppState>();
                        let c = st.config.lock().unwrap();
                        c.overlay_enabled
                            && !c.paused
                            && !st.surface_yielded.load(Ordering::Acquire)
                    };
                    if active_now {
                        if let Some(ov) = topmost_handle.get_webview_window("overlay") {
                            win32::overlay::reinforce_topmost(&ov);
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
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build Cat cursor Tauri application");

    app.run(|_app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            win32::stop_all_hooks();
        }
    });
}
