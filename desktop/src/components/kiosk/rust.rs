//! kiosk — the till behaves like an appliance: one window (see the single-instance plugin in the
//! shell), a fullscreen toggle that is remembered, and an option to start with the computer.

use serde::Serialize;
use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};
use tauri_plugin_autostart::ManagerExt;
use ts_rs::TS;

use crate::store;

const FULLSCREEN_KEY: &str = "fullscreen";

#[derive(Debug, thiserror::Error)]
pub enum KioskError {
    #[error("no main window")]
    NoWindow,
    #[error("window: {0}")]
    Window(String),
    #[error("autostart: {0}")]
    Autostart(String),
}

impl Serialize for KioskError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "kiosk/types.ts")]
pub struct KioskState {
    pub fullscreen: bool,
    pub autostart: bool,
}

/// Restores the fullscreen choice from the last run. Called once at startup.
pub fn apply_saved<R: Runtime>(app: &AppHandle<R>) {
    let on = store::of(app)
        .and_then(|s| s.setting_get(FULLSCREEN_KEY).ok().flatten())
        .is_some_and(|v| v == "true");
    if on && let Some(w) = app.get_webview_window("main") {
        let _ = w.set_fullscreen(true);
    }
}

fn state<R: Runtime>(app: &AppHandle<R>) -> Result<KioskState, KioskError> {
    let w = app.get_webview_window("main").ok_or(KioskError::NoWindow)?;
    Ok(KioskState {
        fullscreen: w.is_fullscreen().map_err(|e| KioskError::Window(e.to_string()))?,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    })
}

/// `kiosk_get` — fullscreen and start-with-computer, as they are now.
#[tauri::command]
fn kiosk_get<R: Runtime>(app: AppHandle<R>) -> Result<KioskState, KioskError> {
    state(&app)
}

/// `kiosk_set_fullscreen` — toggles fullscreen and remembers it for the next start.
#[tauri::command]
fn kiosk_set_fullscreen<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<KioskState, KioskError> {
    let w = app.get_webview_window("main").ok_or(KioskError::NoWindow)?;
    w.set_fullscreen(on).map_err(|e| KioskError::Window(e.to_string()))?;
    if let Some(s) = store::of(&app) {
        let _ = s.setting_set(FULLSCREEN_KEY, if on { "true" } else { "false" });
    }
    state(&app)
}

/// `kiosk_set_autostart` — start Charles POS when the computer starts.
#[tauri::command]
fn kiosk_set_autostart<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<KioskState, KioskError> {
    let launcher = app.autolaunch();
    let result = if on { launcher.enable() } else { launcher.disable() };
    result.map_err(|e| KioskError::Autostart(e.to_string()))?;
    state(&app)
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("kiosk")
        .invoke_handler(tauri::generate_handler![kiosk_get, kiosk_set_fullscreen, kiosk_set_autostart])
        .build()
}
