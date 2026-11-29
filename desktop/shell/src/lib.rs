//! The Charles POS shell: a bundled static UI plus every feature's Rust.
//! Feature code lives in `src/components/<feature>/rust.rs`, never here.

// Tauri hands commands owned arguments (`State`, `AppHandle`, `String`): taking a reference is not an option.
#![allow(clippy::needless_pass_by_value)]

include!(concat!(env!("OUT_DIR"), "/features.rs"));

use tauri::Manager;

/// Starts the desktop app.
///
/// # Panics
/// If the Tauri runtime cannot start (no webview available).
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();
    let builder = tauri::Builder::default()
        // kiosk: a second launch focuses the running cashier instead of opening another.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build());
    register(builder)
        .setup(|app| {
            kiosk::apply_saved(app.handle());
            sync::start(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("charles pos failed to start");
}
