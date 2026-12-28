use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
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

fn default_opacity() -> f64 {
    1.0
}

fn default_pointer_style() -> String {
    String::new()
}

fn default_true() -> bool {
    true
}

fn default_render_look() -> String {
    "lit".to_string()
}

fn default_outline_width() -> f64 {
    3.1
}

fn default_pointer_scale() -> f64 {
    1.0
}

fn default_toggle_hotkey() -> String {
    "Ctrl+Alt+P".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetConfig {
    pub species: String,
    pub sound_enabled: bool,
    pub volume: f64,
    pub scale: f64,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    pub follow_speed: f64,
    #[serde(default)]
    pub pointer_gap: f64,
    pub idle_sleep_sec: f64,
    pub overlay_enabled: bool,
    pub paused: bool,
    #[serde(default = "default_pointer_style")]
    pub pointer_style: String,
    pub hide_system_cursor: bool,
    #[serde(default = "default_dot_diameter")]
    pub dot_diameter: u32,
    #[serde(default = "default_true")]
    pub pointer_feedback: bool,
    #[serde(default = "default_true")]
    pub hide_pointer_on_idle: bool,
    #[serde(default = "default_true")]
    pub keep_controls_clear: bool,
    #[serde(default)]
    pub low_power_mode: bool,
    #[serde(default = "default_true")]
    pub drag_yarn: bool,
    #[serde(default = "default_true")]
    pub idle_grooming: bool,
    #[serde(default = "default_true")]
    pub speechless_reaction: bool,
    pub show_hotspot_dot: bool,
    pub react_clicks: bool,
    pub react_scroll: bool,
    pub react_busy_cursor: bool,
    pub react_system_volume: bool,
    pub launch_at_startup: bool,
    pub custom_colors: CustomColors,

    // --- P0 / P1 / P2 absorbed & enhanced settings (all backward-compatible defaults) ---
    #[serde(default)]
    pub hide_on_screenshot: bool,
    #[serde(default = "default_true")]
    pub panel_cursor_composite: bool,
    #[serde(default = "default_render_look")]
    pub render_look: String,
    #[serde(default = "default_outline_width")]
    pub outline_width: f64,
    #[serde(default)]
    pub stripes_enabled: Option<bool>,
    #[serde(default)]
    pub stripe_color: Option<String>,
    #[serde(default)]
    pub pointer_color: Option<String>,
    #[serde(default = "default_pointer_scale")]
    pub pointer_scale: f64,
    #[serde(default)]
    pub keep_on_text_cursor: bool,
    #[serde(default = "default_true")]
    pub pounce_catchup: bool,
    #[serde(default = "default_toggle_hotkey")]
    pub toggle_hotkey: String,
    #[serde(default = "default_true")]
    pub global_shortcuts_enabled: bool,
    #[serde(default)]
    pub action_hotkeys: BTreeMap<String, String>,
    #[serde(default)]
    pub disabled_actions: Vec<String>,
    #[serde(default = "default_true")]
    pub middle_menu_enabled: bool,
}

impl Default for PetConfig {
    fn default() -> Self {
        Self {
            species: "black-cat".to_string(),
            sound_enabled: true,
            volume: 0.72,
            scale: 1.0,
            opacity: default_opacity(),
            follow_speed: 1.0,
            pointer_gap: 0.0,
            idle_sleep_sec: 5.0,
            overlay_enabled: true,
            paused: false,
            pointer_style: "system".to_string(),
            hide_system_cursor: false,
            dot_diameter: default_dot_diameter(),
            pointer_feedback: true,
            hide_pointer_on_idle: true,
            keep_controls_clear: true,
            low_power_mode: false,
            drag_yarn: true,
            idle_grooming: true,
            speechless_reaction: true,
            show_hotspot_dot: true,
            react_clicks: true,
            react_scroll: true,
            react_busy_cursor: true,
            react_system_volume: true,
            launch_at_startup: false,
            custom_colors: CustomColors::default(),
            hide_on_screenshot: false,
            panel_cursor_composite: true,
            render_look: default_render_look(),
            outline_width: default_outline_width(),
            stripes_enabled: None,
            stripe_color: None,
            pointer_color: None,
            pointer_scale: default_pointer_scale(),
            keep_on_text_cursor: false,
            pounce_catchup: true,
            toggle_hotkey: default_toggle_hotkey(),
            global_shortcuts_enabled: true,
            action_hotkeys: BTreeMap::new(),
            disabled_actions: Vec::new(),
            middle_menu_enabled: true,
        }
    }
}

fn clean_hex_opt(v: Option<String>) -> Option<String> {
    let raw = v?;
    let trimmed = raw.trim();
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit())
    {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub const VALID_ACTIONS: &[&str] = &[
    "move", "click", "drag", "scroll", "shake", "purr", "rest", "meow", "busy",
];

impl PetConfig {
    pub fn normalized(mut self) -> Self {
        self.opacity = if self.opacity.is_finite() {
            self.opacity.clamp(0.25, 1.0)
        } else {
            1.0
        };
        self.idle_sleep_sec = if self.idle_sleep_sec.is_finite() {
            self.idle_sleep_sec.clamp(1.5, 60.0)
        } else {
            5.0
        };
        self.dot_diameter = self.dot_diameter.clamp(4, 8);
        self.outline_width = if self.outline_width.is_finite() {
            self.outline_width.clamp(0.0, 6.2)
        } else {
            default_outline_width()
        };
        self.pointer_scale = if self.pointer_scale.is_finite() {
            self.pointer_scale.clamp(0.7, 1.5)
        } else {
            1.0
        };
        if self.render_look != "flat" && self.render_look != "lit" {
            self.render_look = default_render_look();
        }
        self.stripe_color = clean_hex_opt(self.stripe_color);
        self.pointer_color = clean_hex_opt(self.pointer_color);

        match self.pointer_style.as_str() {
            "system" => {
                self.hide_system_cursor = false;
            }
            "dot" | "laser" | "paw" | "fish" => {
                self.hide_system_cursor = true;
            }
            _ => {
                self.pointer_style = if self.hide_system_cursor {
                    "dot".to_string()
                } else {
                    "system".to_string()
                };
            }
        }

        // Clean disabled_actions to valid unique IDs
        let mut deduped = Vec::new();
        for id in self.disabled_actions.drain(..) {
            if VALID_ACTIONS.contains(&id.as_str()) && !deduped.contains(&id) {
                deduped.push(id);
            }
        }
        self.disabled_actions = deduped;

        // Clean action_hotkeys to valid action IDs & non-empty values <= 48 chars
        self.action_hotkeys.retain(|k, v| {
            VALID_ACTIONS.contains(&k.as_str()) && !v.trim().is_empty() && v.len() <= 48
        });

        self.toggle_hotkey = self.toggle_hotkey.trim().chars().take(48).collect();

        self
    }

    pub fn uses_custom_pointer(&self) -> bool {
        matches!(
            self.pointer_style.as_str(),
            "dot" | "laser" | "paw" | "fish"
        ) || self.hide_system_cursor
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
    serde_json::from_str::<PetConfig>(&raw)
        .unwrap_or_default()
        .normalized()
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_legacy_config_without_new_fields() {
        let legacy = r##"{
            "species": "black-cat",
            "soundEnabled": true,
            "volume": 0.72,
            "scale": 1.0,
            "followSpeed": 1.0,
            "idleSleepSec": 5.0,
            "overlayEnabled": true,
            "paused": false,
            "hideSystemCursor": false,
            "showHotspotDot": true,
            "reactClicks": true,
            "reactScroll": true,
            "reactBusyCursor": true,
            "reactSystemVolume": true,
            "launchAtStartup": false,
            "customColors": {
                "enabled": false,
                "primary": "#e87d28",
                "secondary": "#b54c12",
                "eye": "#e9b53a",
                "accent": "#f4a99e"
            }
        }"##;
        let parsed: PetConfig = serde_json::from_str(legacy).unwrap();
        let cfg = parsed.normalized();
        assert_eq!(cfg.pointer_style, "system");
        assert!(!cfg.hide_on_screenshot);
        assert!(cfg.panel_cursor_composite);
        assert_eq!(cfg.render_look, "lit");
        assert!((cfg.outline_width - 3.1).abs() < 1e-6);
        assert!(cfg.pounce_catchup);
        assert_eq!(cfg.toggle_hotkey, "Ctrl+Alt+P");
        assert!(cfg.middle_menu_enabled);
    }

    #[test]
    fn normalizes_new_pointer_styles_and_bounds() {
        let cfg = PetConfig {
            pointer_style: "paw".into(),
            outline_width: 99.0,
            pointer_scale: 0.2,
            disabled_actions: vec!["move".into(), "bogus".into(), "move".into()],
            ..Default::default()
        };
        let n = cfg.normalized();
        assert!(n.uses_custom_pointer());
        assert!(n.hide_system_cursor);
        assert!((n.outline_width - 6.2).abs() < 1e-6);
        assert!((n.pointer_scale - 0.7).abs() < 1e-6);
        assert_eq!(n.disabled_actions, vec!["move"]);
    }
}
