//! pair — turns a 6-digit code from Admin → Devices into a device token, and keeps that token in
//! the OS credential store (macOS Keychain, Windows Credential Manager, service `charles-pos`).
//!
//! The token never reaches the webview: every authenticated call goes through Rust (`sync`), which
//! reads the session from here. The webview only ever learns the device name and the restaurant.

use std::{sync::Mutex, time::Duration};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;
use ts_rs::TS;

const SERVICE: &str = "charles-pos";
const ACCOUNT: &str = "device";
/// The server the cashier talks to unless Settings says otherwise.
pub const DEFAULT_SERVER: &str = "https://charles.food.databayt.org";
/// Every restaurant is `<slug>.food.databayt.org`: a cashier can type just the slug.
const RESTAURANT_DOMAIN: &str = "food.databayt.org";

#[derive(Debug, thiserror::Error)]
pub enum PairError {
    #[error("enter the 6-digit code from Admin → Devices")]
    BadCode,
    #[error("give this device a name (1–60 characters)")]
    BadName,
    #[error("that server address is not valid")]
    BadServer,
    #[error("no connection to the server")]
    Offline,
    #[error("{0}")]
    /// The server's own error code (e.g. `PAIRING_CODE_INVALID`): the UI maps it to a sentence.
    Rejected(String),
    #[error("the server answered something unexpected")]
    Unexpected,
    #[error("the keychain refused: {0}")]
    Keychain(String),
}

impl Serialize for PairError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

/// What is kept in the keychain: one JSON blob, one entry.
#[derive(Clone, Serialize, Deserialize)]
pub struct Session {
    pub server: String,
    pub token: String,
    pub device_id: String,
    pub device_name: String,
    pub restaurant: String,
}

impl std::fmt::Debug for Session {
    // The token must never reach a log line.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Session")
            .field("server", &self.server)
            .field("device_name", &self.device_name)
            .field("token", &"<hidden>")
            .finish_non_exhaustive()
    }
}

/// What the UI may know about the pairing. No token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pair/types.ts", rename_all = "camelCase")]
pub struct PairInfo {
    pub server: String,
    pub device_id: String,
    pub device_name: String,
    pub restaurant: String,
}

impl From<&Session> for PairInfo {
    fn from(s: &Session) -> Self {
        Self {
            server: s.server.clone(),
            device_id: s.device_id.clone(),
            device_name: s.device_name.clone(),
            restaurant: s.restaurant.clone(),
        }
    }
}

/// (read from the keychain yet, the session that was there).
static CACHE: Mutex<(bool, Option<Session>)> = Mutex::new((false, None));

fn entry() -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new(SERVICE, ACCOUNT)
}

/// The paired session, read from the keychain once and cached.
pub fn session() -> Option<Session> {
    let mut cache = CACHE.lock().ok()?;
    if !cache.0 {
        let read = match entry().and_then(|e| e.get_password()) {
            Ok(raw) => serde_json::from_str::<Session>(&raw).ok(),
            Err(keyring::Error::NoEntry) => None,
            Err(e) => {
                tracing::warn!("keychain read failed: {e}");
                None
            }
        };
        *cache = (true, read);
    }
    cache.1.clone()
}

fn remember(session: Option<Session>) {
    if let Ok(mut cache) = CACHE.lock() {
        *cache = (true, session);
    }
}

/// One HTTP client for the whole app: a short connect timeout so "offline" is noticed fast.
pub fn http() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(15))
            .user_agent(concat!("CharlesPOS/", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_default()
    })
}

/// Normalizes what a person typed into a server origin: `https://host[:port]`, no path.
/// Plain `http` is accepted only for loopback and private networks (a LAN dev server).
///
/// # Errors
/// [`PairError::BadServer`] when it is not a usable origin.
pub fn normalize_server(raw: &str) -> Result<String, PairError> {
    let t = raw.trim();
    if t.is_empty() || t.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(PairError::BadServer);
    }
    // A bare word (no dot, port, scheme or path) is a restaurant slug, except `localhost`.
    if !t.contains(['.', ':', '/', '?', '#', '@']) && !t.eq_ignore_ascii_case("localhost") {
        return if is_restaurant_slug(t) {
            Ok(format!("https://{}.{RESTAURANT_DOMAIN}", t.to_ascii_lowercase()))
        } else {
            Err(PairError::BadServer)
        };
    }
    let with_scheme = if t.contains("://") {
        t.to_owned()
    } else {
        format!("https://{t}")
    };
    let (scheme, rest) = with_scheme.split_once("://").ok_or(PairError::BadServer)?;
    let host_port = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if host_port.is_empty() || host_port.contains('@') {
        return Err(PairError::BadServer);
    }
    let host = host_port.rsplit_once(':').map_or(host_port, |(h, p)| {
        if p.chars().all(|c| c.is_ascii_digit()) { h } else { host_port }
    });
    match scheme {
        "https" => {}
        "http" if is_private_host(host) => {}
        _ => return Err(PairError::BadServer),
    }
    Ok(format!("{scheme}://{host_port}"))
}

/// Letters, digits and inner hyphens: `charles`, `pizza-place` → true; `a_b`, `-x` → false.
fn is_restaurant_slug(t: &str) -> bool {
    !t.starts_with('-')
        && !t.ends_with('-')
        && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn is_private_host(host: &str) -> bool {
    host == "localhost"
        || host.starts_with("127.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host
            .strip_prefix("172.")
            .and_then(|r| r.split('.').next())
            .and_then(|n| n.parse::<u8>().ok())
            .is_some_and(|n| (16..=31).contains(&n))
}

/// The pair response → a session. The shape is `{success, data: {token, device: {id, name}, restaurant: {name}}}`.
fn parse_pair(server: &str, body: &Value) -> Result<Session, PairError> {
    if body["success"].as_bool() != Some(true) {
        let code = body["error"].as_str().unwrap_or("UNKNOWN");
        return Err(PairError::Rejected(code.to_owned()));
    }
    let data = &body["data"];
    let token = data["token"].as_str().filter(|t| !t.is_empty()).ok_or(PairError::Unexpected)?;
    Ok(Session {
        server: server.to_owned(),
        token: token.to_owned(),
        device_id: data["device"]["id"].as_str().unwrap_or_default().to_owned(),
        device_name: data["device"]["name"].as_str().unwrap_or_default().to_owned(),
        restaurant: data["restaurant"]["name"].as_str().unwrap_or_default().to_owned(),
    })
}

fn valid_code(code: &str) -> bool {
    code.len() == 6 && code.chars().all(|c| c.is_ascii_digit())
}

/// `pair_device` — exchanges the 6-digit code for a device token and stores it in the keychain.
#[tauri::command]
async fn pair_device(server_url: String, code: String, name: String) -> Result<PairInfo, PairError> {
    let code = code.trim().to_owned();
    if !valid_code(&code) {
        return Err(PairError::BadCode);
    }
    let name = name.trim().to_owned();
    if name.is_empty() || name.chars().count() > 60 {
        return Err(PairError::BadName);
    }
    let server = normalize_server(&server_url)?;
    let res = http()
        .post(format!("{server}/api/pos/pair"))
        .json(&serde_json::json!({ "code": code, "name": name }))
        .send()
        .await
        .map_err(|_| PairError::Offline)?;
    let body: Value = res.json().await.map_err(|_| PairError::Unexpected)?;
    let session = parse_pair(&server, &body)?;
    let raw = serde_json::to_string(&session).map_err(|_| PairError::Unexpected)?;
    entry()
        .and_then(|e| e.set_password(&raw))
        .map_err(|e| PairError::Keychain(e.to_string()))?;
    let info = PairInfo::from(&session);
    remember(Some(session));
    Ok(info)
}

/// `pair_status` — who this device is paired as, or nothing.
#[tauri::command]
fn pair_status() -> Option<PairInfo> {
    session().as_ref().map(PairInfo::from)
}

/// `pair_forget` — removes the token from the keychain (this device must be paired again).
#[tauri::command]
fn pair_forget() -> Result<(), PairError> {
    match entry().and_then(|e| e.delete_credential()) {
        Ok(()) | Err(keyring::Error::NoEntry) => {}
        Err(e) => return Err(PairError::Keychain(e.to_string())),
    }
    remember(None);
    Ok(())
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("pair")
        .invoke_handler(tauri::generate_handler![pair_device, pair_status, pair_forget])
        .build()
}

#[cfg(test)]
#[path = "rust_test.rs"]
mod tests;
