use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomColors {
    pub enabled: bool,
    pub primary: String,
    pub secondary: String,
    pub eye: String,
    pub accent: String,
}

impl Default for CustomColors {
    fn default() -> Self {
        Self {
            enabled: false,
            primary: "#e87d28".to_string(),
            secondary: "#b54c12".to_string(),
            eye: "#e9b53a".to_string(),
            accent: "#f4a99e".to_string(),
        }
    }
}

fn default_dot_diameter() -> u32 {
    6
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetConfig {
    pub species: String,
    pub sound_enabled: bool,
    pub volume: f64,
    pub scale: f64,
    pub follow_speed: f64,
    #[serde(default)]
    pub pointer_gap: f64,
    pub idle_sleep_sec: f64,
    pub overlay_enabled: bool,
    pub paused: bool,
    pub hide_system_cursor: bool,
    #[serde(default = "default_dot_diameter")]
    pub dot_diameter: u32,
    #[serde(default = "default_true")]
    pub pointer_feedback: bool,
    #[serde(default = "default_true")]
    pub hide_pointer_on_idle: bool,
    #[serde(default = "default_true")]
    pub keep_controls_clear: bool,
    pub show_hotspot_dot: bool,
    pub react_clicks: bool,
    pub react_scroll: bool,
    pub react_busy_cursor: bool,
    pub react_system_volume: bool,
    pub launch_at_startup: bool,
    pub custom_colors: CustomColors,
}

impl Default for PetConfig {
    fn default() -> Self {
        Self {
            species: "black-cat".to_string(),
            sound_enabled: true,
            volume: 0.72,
            scale: 1.0,
            follow_speed: 1.0,
            pointer_gap: 0.0,
            idle_sleep_sec: 2.6,
            overlay_enabled: true,
            paused: false,
            hide_system_cursor: false,
            dot_diameter: default_dot_diameter(),
            pointer_feedback: true,
            hide_pointer_on_idle: true,
            keep_controls_clear: true,
            show_hotspot_dot: true,
            react_clicks: true,
            react_scroll: true,
            react_busy_cursor: true,
            react_system_volume: true,
            launch_at_startup: false,
            custom_colors: CustomColors::default(),
        }
    }
}

fn config_path() -> Option<PathBuf> {
    let base = dirs::config_dir()?;
    Some(base.join("CursorXII").join("config.json"))
}

pub fn load_config() -> PetConfig {
    let Some(path) = config_path() else {
        return PetConfig::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return PetConfig::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_config(cfg: &PetConfig) {
    let Some(path) = config_path() else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(cfg) {
        let _ = fs::write(path, json);
    }
}
