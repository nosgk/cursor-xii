use crate::{
    apply_and_broadcast_config, relaunch_as_admin_internal, show_control_center_window, AppState,
};
use std::sync::atomic::Ordering;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

const TRAY_ID: &str = "main-tray";

/// `(menu_id, zh_label, en_label)` — mirrors `src/i18n.ts` built-in species names.
const SPECIES_MENU: &[(&str, &str, &str)] = &[
    ("species:black-cat", "黑猫", "Black cat"),
    ("species:orange-cat", "橘猫", "Orange striped cat"),
    ("species:calico-cat", "三花猫", "Calico cat"),
    ("species:golden-shaded-cat", "金渐层", "Golden shaded cat"),
    ("species:mainecoon", "缅因猫", "Maine Coon"),
    ("species:siamese", "暹罗猫", "Siamese cat"),
    ("species:silver-cat", "银渐层", "Silver tabby"),
    ("species:blue-cat", "俄蓝猫", "Russian blue"),
    ("species:cream-cat", "奶油猫", "Cream tabby"),
    ("species:mocha-cat", "摩卡猫", "Mocha tabby"),
    ("species:ivory-cat", "雪猫", "Snow cat"),
    ("species:brown-dog", "棕毛小狗", "Brown dog"),
    ("species:pug", "巴哥犬", "Pug"),
    ("species:dachshund", "腊肠犬", "Dachshund"),
    ("species:golden-retriever", "金毛寻回犬", "Golden retriever"),
    (
        "species:maliketh-black-blade",
        "玛利喀斯 · 黑剑大狗狗",
        "Maliketh · Black Blade",
    ),
    ("species:hamster", "黄金仓鼠", "Golden hamster"),
    ("species:mouse", "小鼠", "Mouse"),
    ("species:rabbit", "灰毛兔", "Grey rabbit"),
    ("species:fox", "红狐狸", "Red fox"),
    ("species:redpanda", "小熊猫", "Red panda"),
    ("species:crab", "红螃蟹", "Red crab"),
    ("species:jumping-spider", "跳蛛", "Jumping spider"),
    ("species:tarantula", "捕鸟蛛", "Tarantula"),
    ("species:black-widow", "黑寡妇蛛", "Black widow"),
];

const POINTER_MENU: &[(&str, &str, &str)] = &[
    ("pointer:system", "系统指针", "System Pointer"),
    ("pointer:dot", "极简小黑点", "Black Dot"),
    ("pointer:laser", "红色激光笔", "Red Laser Pointer"),
    ("pointer:paw", "小肉垫", "Paw Print"),
    ("pointer:fish", "小鱼干", "Dried Fish"),
];

pub fn is_zh_language(lang: &str) -> bool {
    let trimmed = lang.trim().to_ascii_lowercase();
    trimmed != "en" && !trimmed.starts_with("en-")
}

fn format_tooltip(zh: bool, paused_or_off: bool, status: &str, elevated: bool, remote: bool) -> String {
    if zh {
        let state_label = if paused_or_off {
            "已暂停"
        } else if status == "sleeping" {
            "休眠中"
        } else {
            "运行中"
        };
        let admin_tag = if elevated { "（管理员）" } else { "" };
        let remote_tag = if remote { " · 远程桌面安全模式" } else { "" };
        format!("猫咪光标{admin_tag} — {state_label}{remote_tag}")
    } else {
        let state_label = if paused_or_off {
            "Paused"
        } else if status == "sleeping" {
            "Sleeping"
        } else {
            "Active"
        };
        let admin_tag = if elevated { " (Admin)" } else { "" };
        let remote_tag = if remote { " · Remote Safe" } else { "" };
        format!("Cat cursor{admin_tag} — {state_label}{remote_tag}")
    }
}

fn format_pause_label(zh: bool, paused: bool, hotkey: &str) -> String {
    let hk = hotkey.trim();
    if zh {
        let base = if paused { "继续宠物互动" } else { "暂停宠物互动" };
        if hk.is_empty() {
            base.to_string()
        } else {
            format!("{base}（{hk}）")
        }
    } else {
        let base = if paused { "Resume Pet" } else { "Pause Pet" };
        if hk.is_empty() {
            base.to_string()
        } else {
            format!("{base} ({hk})")
        }
    }
}

fn build_tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let state = app.state::<AppState>();
    let cfg = state.config.lock().unwrap().clone();
    let lang = state.language.lock().unwrap().clone();
    let zh = is_zh_language(&lang);

    let open_item = MenuItem::with_id(
        app,
        "open",
        if zh { "打开控制中心" } else { "Open Control Center" },
        true,
        None::<&str>,
    )?;
    let pause_item = MenuItem::with_id(
        app,
        "pause",
        format_pause_label(zh, cfg.paused, &cfg.toggle_hotkey),
        true,
        None::<&str>,
    )?;
    let overlay_item = CheckMenuItem::with_id(
        app,
        "overlay",
        if zh { "桌面覆盖层" } else { "Desktop Overlay" },
        true,
        cfg.overlay_enabled,
        None::<&str>,
    )?;
    let idle_hide_item = CheckMenuItem::with_id(
        app,
        "hide-idle",
        if zh {
            "静置 1 秒隐藏指针"
        } else {
            "Hide Pointer After 1s Idle"
        },
        true,
        cfg.hide_pointer_on_idle,
        None::<&str>,
    )?;
    let clear_item = CheckMenuItem::with_id(
        app,
        "keep-clear",
        if zh {
            "自动避让控件与任务栏"
        } else {
            "Keep Controls Clear"
        },
        true,
        cfg.keep_controls_clear,
        None::<&str>,
    )?;
    let low_power_item = CheckMenuItem::with_id(
        app,
        "low-power",
        if zh {
            "低功耗模式（30 FPS）"
        } else {
            "Low-Power Mode (30 FPS)"
        },
        true,
        cfg.low_power_mode,
        None::<&str>,
    )?;
    let sound_item = CheckMenuItem::with_id(
        app,
        "sound",
        if zh { "开启宠物音效" } else { "Sound Effects" },
        true,
        cfg.sound_enabled,
        None::<&str>,
    )?;
    let startup_item = CheckMenuItem::with_id(
        app,
        "startup",
        if zh { "开机自启动" } else { "Launch at Startup" },
        true,
        cfg.launch_at_startup,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(
        app,
        "quit",
        if zh {
            "退出程序（恢复系统光标）"
        } else {
            "Quit (Restore Cursor)"
        },
        true,
        None::<&str>,
    )?;

    let mut pointer_items = Vec::with_capacity(POINTER_MENU.len());
    for (id, label_zh, label_en) in POINTER_MENU {
        let style_key = id.trim_start_matches("pointer:");
        let checked = cfg.pointer_style == style_key;
        pointer_items.push(CheckMenuItem::with_id(
            app,
            *id,
            if zh { *label_zh } else { *label_en },
            true,
            checked,
            None::<&str>,
        )?);
    }
    let pointer_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = pointer_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let pointer_submenu = Submenu::with_items(
        app,
        if zh { "指针样式" } else { "Pointer Style" },
        true,
        &pointer_refs,
    )?;

    let mut species_items = Vec::with_capacity(SPECIES_MENU.len());
    for (id, label_zh, label_en) in SPECIES_MENU {
        let sp_key = id.trim_start_matches("species:");
        let checked = cfg.species == sp_key;
        species_items.push(CheckMenuItem::with_id(
            app,
            *id,
            if zh { *label_zh } else { *label_en },
            true,
            checked,
            None::<&str>,
        )?);
    }
    let species_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = species_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let species_submenu = Submenu::with_items(
        app,
        if zh { "切换宠物" } else { "Switch Pet" },
        true,
        &species_refs,
    )?;

    let admin_item = if !crate::win32::elevation::is_elevated() {
        Some(MenuItem::with_id(
            app,
            "relaunch-admin",
            if zh {
                "以管理员身份重启（支持管理员窗口）"
            } else {
                "Restart as Administrator (Elevated Windows)"
            },
            true,
            None::<&str>,
        )?)
    } else {
        None
    };

    let mut top_items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![
        &open_item,
        &sep1,
        &pointer_submenu,
        &pause_item,
        &overlay_item,
        &idle_hide_item,
        &clear_item,
        &low_power_item,
        &sound_item,
        &startup_item,
        &species_submenu,
        &sep2,
    ];
    if let Some(ref item) = admin_item {
        top_items.push(item);
    }
    top_items.push(&quit_item);

    Menu::with_items(app, &top_items)
}

pub fn update_tray_tooltip(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let state = app.state::<AppState>();
    let cfg = state.config.lock().unwrap().clone();
    let status = state.overlay_status.lock().unwrap().clone();
    let lang = state.language.lock().unwrap().clone();
    let remote = state.remote_session.load(Ordering::Acquire);
    let zh = is_zh_language(&lang);

    let tip = format_tooltip(
        zh,
        cfg.paused || !cfg.overlay_enabled,
        &status,
        state.elevated,
        remote,
    );
    let _ = tray.set_tooltip(Some(tip));
}

pub fn refresh_tray_menu(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
    update_tray_tooltip(app);
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_tray_menu(app)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("猫咪光标 — Windows 11 桌面宠物")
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
                "pointer:system"
                | "pointer:dot"
                | "pointer:laser"
                | "pointer:paw"
                | "pointer:fish" => {
                    let style = id.trim_start_matches("pointer:").to_string();
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.hide_system_cursor = style != "system";
                    cfg.pointer_style = style;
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
                "low-power" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.low_power_mode = !cfg.low_power_mode;
                    apply_and_broadcast_config(app, cfg);
                }
                "sound" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.sound_enabled = !cfg.sound_enabled;
                    apply_and_broadcast_config(app, cfg);
                }
                "startup" => {
                    let state = app.state::<AppState>();
                    let mut cfg = state.config.lock().unwrap().clone();
                    cfg.launch_at_startup = !cfg.launch_at_startup;
                    apply_and_broadcast_config(app, cfg);
                }
                "relaunch-admin" => {
                    let _ = relaunch_as_admin_internal(app);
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
    update_tray_tooltip(app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_localization_helpers_match_zh_and_en() {
        assert!(is_zh_language("zh-CN"));
        assert!(is_zh_language("zh"));
        assert!(is_zh_language(""));
        assert!(!is_zh_language("en"));
        assert!(!is_zh_language("en-US"));

        assert_eq!(
            format_tooltip(true, false, "active", false, false),
            "猫咪光标 — 运行中"
        );
        assert_eq!(
            format_tooltip(true, true, "active", true, true),
            "猫咪光标（管理员） — 已暂停 · 远程桌面安全模式"
        );
        assert_eq!(
            format_tooltip(false, false, "sleeping", false, false),
            "Cat cursor — Sleeping"
        );
        assert_eq!(
            format_pause_label(true, false, "Ctrl+Alt+P"),
            "暂停宠物互动（Ctrl+Alt+P）"
        );
        assert_eq!(
            format_pause_label(true, true, ""),
            "继续宠物互动"
        );
        assert_eq!(
            format_pause_label(false, false, "Ctrl+Alt+P"),
            "Pause Pet (Ctrl+Alt+P)"
        );
        assert_eq!(SPECIES_MENU.len(), 25);
        assert_eq!(POINTER_MENU.len(), 5);
    }
}
