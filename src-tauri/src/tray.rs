use crate::{apply_and_broadcast_config, show_control_center_window, AppState};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

const SPECIES_MENU: &[(&str, &str)] = &[
    ("species:black-cat", "Black cat"),
    ("species:orange-cat", "Orange striped cat"),
    ("species:brown-dog", "Brown dog"),
    ("species:pug", "Pug"),
    ("species:dachshund", "Dachshund"),
    ("species:golden-retriever", "Golden retriever"),
    ("species:hamster", "Golden hamster"),
    ("species:rabbit", "Grey rabbit"),
    ("species:silver-cat", "Silver tabby"),
    ("species:blue-cat", "Russian blue"),
    ("species:cream-cat", "Cream tabby"),
    ("species:mocha-cat", "Mocha tabby"),
    ("species:ivory-cat", "Snow cat"),
    ("species:maliketh-black-blade", "玛利喀斯 · 黑剑大狗狗 (Maliketh)"),
];

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open Control Center", true, None::<&str>)?;
    let dot_item = MenuItem::with_id(
        app,
        "replace-cursor",
        "Use Black Dot / System Pointer",
        true,
        None::<&str>,
    )?;
    let pause_item = MenuItem::with_id(
        app,
        "pause",
        "Pause / Resume Pet (Ctrl+Alt+P)",
        true,
        None::<&str>,
    )?;
    let idle_hide_item = MenuItem::with_id(
        app,
        "hide-idle",
        "Toggle Hide Pointer After 1s Idle",
        true,
        None::<&str>,
    )?;
    let clear_item = MenuItem::with_id(
        app,
        "keep-clear",
        "Toggle Keep Controls Clear",
        true,
        None::<&str>,
    )?;
    let overlay_item =
        MenuItem::with_id(app, "overlay", "Toggle Desktop Overlay", true, None::<&str>)?;
    let sound_item = MenuItem::with_id(app, "sound", "Toggle Sound Effects", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit (Restore Cursor)", true, None::<&str>)?;

    let mut species_items = Vec::with_capacity(SPECIES_MENU.len());
    for (id, label) in SPECIES_MENU {
        species_items.push(MenuItem::with_id(app, *id, *label, true, None::<&str>)?);
    }
    let species_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = species_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let species_submenu = Submenu::with_items(app, "Switch Pet", true, &species_refs)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &sep1,
            &dot_item,
            &pause_item,
            &idle_hide_item,
            &clear_item,
            &overlay_item,
            &sound_item,
            &species_submenu,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::new()
        .tooltip("Cat cursor — Windows 11 Desktop Pet")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                "open" => show_control_center_window(app),
                "pause" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.paused = !cfg.paused;
                    apply_and_broadcast_config(app, cfg);
                }
                "overlay" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.overlay_enabled = !cfg.overlay_enabled;
                    apply_and_broadcast_config(app, cfg);
                }
                "replace-cursor" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.hide_system_cursor = !cfg.hide_system_cursor;
                    apply_and_broadcast_config(app, cfg);
                }
                "hide-idle" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.hide_pointer_on_idle = !cfg.hide_pointer_on_idle;
                    apply_and_broadcast_config(app, cfg);
                }
                "keep-clear" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.keep_controls_clear = !cfg.keep_controls_clear;
                    apply_and_broadcast_config(app, cfg);
                }
                "sound" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.sound_enabled = !cfg.sound_enabled;
                    apply_and_broadcast_config(app, cfg);
                }
                "quit" => {
                    crate::win32::stop_all_hooks();
                    app.exit(0);
                }
                other if other.starts_with("species:") => {
                    let species = other.trim_start_matches("species:").to_string();
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.species = species;
                    apply_and_broadcast_config(app, cfg);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_control_center_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}
