use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalInputEvent {
    pub kind: String,
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta_x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub busy: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub muted: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor_hint: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub surface_covered: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_app_stage: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main_window_active: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drag_payload: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monitor_rect: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub taskbar_insets: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub elevated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overlay_bounds: Option<[f64; 5]>,
}

impl GlobalInputEvent {
    pub fn simple(kind: &str, x: f64, y: f64) -> Self {
        Self {
            kind: kind.to_string(),
            x,
            y,
            delta: None,
            delta_x: None,
            busy: None,
            volume: None,
            muted: None,
            cursor_hint: None,
            surface_covered: None,
            in_app_stage: None,
            main_window_active: None,
            drag_payload: None,
            monitor_rect: None,
            taskbar_insets: None,
            elevated: None,
            overlay_bounds: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub scale_factor: f64,
}

impl Default for OverlayBounds {
    fn default() -> Self {
        Self {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
            scale_factor: 1.0,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub elevated: bool,
    pub elevated_foreground: bool,
    pub remote_session: bool,
}
