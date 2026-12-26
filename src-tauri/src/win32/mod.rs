pub mod autostart;
pub mod cursor_hide;
pub mod cursor_watch;
pub mod elevation;
pub mod mouse_hook;
pub mod overlay;
pub mod touchpad_watch;
pub mod volume_watch;

use tauri::AppHandle;

pub fn start_all_hooks(app: AppHandle) {
    mouse_hook::start(app.clone());
    touchpad_watch::start(app.clone());
    cursor_watch::start(app.clone());
    volume_watch::start(app);
}

pub fn stop_all_hooks() {
    mouse_hook::stop();
    touchpad_watch::stop();
    cursor_watch::stop();
    volume_watch::stop();
    cursor_hide::restore_system_cursors();
}
