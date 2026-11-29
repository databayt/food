//! alert — the new-order bell that works with the window minimized.
//!
//! Three parts, all native so a covered or minimized window cannot silence them: a loud OS sound
//! (a webview's Web Audio is suspended when hidden), a system notification, and a taskbar / Dock
//! request for attention. `sync` decides *when* (see `ring_decision`); this file only rings.

use std::{
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use serde::Serialize;
use tauri::{
    AppHandle, Manager, Runtime, UserAttentionType,
    plugin::{Builder, TauriPlugin},
};
use tauri_plugin_notification::NotificationExt;
use tokio::process::Command;

static MUTED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, thiserror::Error)]
pub enum AlertError {
    #[error("no main window")]
    NoWindow,
    #[error("notification failed: {0}")]
    Notify(String),
}

impl Serialize for AlertError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

/// The program and arguments that play the alert sound on this OS, if there is one.
#[must_use]
fn chime_command() -> Option<(&'static str, Vec<&'static str>)> {
    if cfg!(target_os = "macos") {
        Some(("afplay", vec!["/System/Library/Sounds/Hero.aiff"]))
    } else if cfg!(windows) {
        Some((
            "powershell",
            vec![
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(New-Object Media.SoundPlayer 'C:\\Windows\\Media\\Alarm02.wav').PlaySync()",
            ],
        ))
    } else {
        None
    }
}

/// Plays the alert sound once, without waiting for it. Does nothing while muted.
pub fn chime() {
    if MUTED.load(Ordering::Relaxed) {
        return;
    }
    let Some((program, args)) = chime_command() else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        let mut cmd = Command::new(program);
        cmd.args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        match cmd.spawn() {
            Ok(mut child) => {
                // A hung player must not pile up: give it ten seconds.
                let _ = tokio::time::timeout(Duration::from_secs(10), child.wait()).await;
            }
            Err(e) => tracing::warn!("chime: {e}"),
        }
    });
}

/// A system notification. The first one asks the OS for permission.
pub fn notify<R: Runtime>(app: &AppHandle<R>, title: &str, body: &str) {
    if MUTED.load(Ordering::Relaxed) {
        return;
    }
    let n = app.notification();
    if !matches!(n.permission_state(), Ok(tauri_plugin_notification::PermissionState::Granted)) {
        let _ = n.request_permission();
    }
    if let Err(e) = n.builder().title(title).body(body).show() {
        tracing::warn!("notification: {e}");
    }
}

/// Flashes the taskbar / bounces the Dock until the cashier looks (`on`), or stops it.
pub fn attention<R: Runtime>(app: &AppHandle<R>, on: bool) {
    if let Some(w) = app.get_webview_window("main") {
        let kind = on.then_some(UserAttentionType::Critical);
        let _ = w.request_user_attention(kind);
    }
}

/// `alert_set_muted` — silences the chime and the notifications (the taskbar flash stays).
#[tauri::command]
fn alert_set_muted(muted: bool) {
    MUTED.store(muted, Ordering::Relaxed);
}

/// `alert_test` — rings once, so the cashier can check the volume.
#[tauri::command]
fn alert_test<R: Runtime>(app: AppHandle<R>) -> Result<(), AlertError> {
    chime();
    let n = app.notification();
    let _ = n.request_permission();
    n.builder()
        .title("Charles POS")
        .body("Test: new orders ring like this.")
        .show()
        .map_err(|e| AlertError::Notify(e.to_string()))
}

/// `alert_attention` — flash the taskbar entry (or stop flashing).
#[tauri::command]
fn alert_attention<R: Runtime>(app: AppHandle<R>, on: bool) -> Result<(), AlertError> {
    app.get_webview_window("main").ok_or(AlertError::NoWindow)?;
    attention(&app, on);
    Ok(())
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("alert")
        .invoke_handler(tauri::generate_handler![alert_set_muted, alert_test, alert_attention])
        .build()
}

#[cfg(test)]
#[path = "rust_test.rs"]
mod tests;
