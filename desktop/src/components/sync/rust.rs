//! sync — the connection to the food server, and the loop that keeps the till honest.
//!
//! Why Rust and not a TS timer: a webview that is minimized or covered throttles its timers (Chromium
//! drops background timers to once a minute), and a till must still flush its outbox and ring for a
//! new order while someone else's window is on top. A Rust task is immune to that. It also keeps the
//! device token out of the webview and out of CORS entirely: the UI asks `api_request` and never
//! holds a credential.
//!
//! Every 3 s, when paired: flush the outbox oldest-first (the server dedupes by idempotency key).
//! Every 5 s: poll `/api/pos/queue` for the queue screen and the new-order chime. Every 30 s: check
//! the menu with `If-None-Match`. "Online" means the last request got an answer (below 500) — never
//! `navigator.onLine`, which stays true on a router with no uplink.

use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{
    AppHandle, Emitter, Manager, Runtime, State,
    plugin::{Builder, TauriPlugin},
};
use ts_rs::TS;

use crate::{alert, pair, store};

const FLUSH_EVERY: Duration = Duration::from_secs(3);
const QUEUE_EVERY: Duration = Duration::from_secs(5);
const MENU_EVERY: Duration = Duration::from_secs(30);
const CHIME_REPEAT: Duration = Duration::from_secs(30);

/// The connection as the UI sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "sync/types.ts", rename_all = "camelCase")]
pub struct SyncStatus {
    pub paired: bool,
    /// The last request got an answer from the server.
    pub online: bool,
    /// The server rejected this device's token (revoked in Admin → Devices): pair again.
    pub unauthorized: bool,
    /// Tickets waiting to sync.
    pub pending: u32,
    /// Tickets the server refused for good (need a person).
    pub dead: u32,
    pub last_error: Option<String>,
}

/// A call from the UI. The path is checked: only `/api/pos/…` ever leaves with the token.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "sync/types.ts", rename_all = "camelCase")]
pub struct ApiCall {
    pub method: String,
    pub path: String,
    pub body: Option<Value>,
    pub etag: Option<String>,
}

/// The server's answer. `offline` = no answer at all (no connection, timeout, 5xx).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "sync/types.ts", rename_all = "camelCase")]
pub struct ApiReply {
    pub status: u16,
    pub ok: bool,
    pub offline: bool,
    pub etag: Option<String>,
    pub body: Value,
}

#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error("this device is not paired")]
    NotPaired,
    #[error("that request is not allowed")]
    Forbidden,
}

impl Serialize for SyncError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

/// Shared between the loop and the commands.
#[derive(Default)]
pub struct Shared {
    online: AtomicBool,
    unauthorized: AtomicBool,
    last_error: Mutex<Option<String>>,
    last_status: Mutex<Option<SyncStatus>>,
    wake: tokio::sync::Notify,
    /// Set by `sync_kick`: poll the queue and the menu on the next round, whatever the timers say.
    refresh_now: AtomicBool,
}

impl Shared {
    fn record(&self, status: u16, offline: bool) {
        self.online.store(!offline && status < 500, Ordering::Relaxed);
        if status == 401 {
            self.unauthorized.store(true, Ordering::Relaxed);
        } else if status != 0 {
            self.unauthorized.store(false, Ordering::Relaxed);
        }
    }

    fn set_error(&self, e: Option<String>) {
        if let Ok(mut g) = self.last_error.lock() {
            *g = e;
        }
    }
}

/// `/api/pos/…` only, no traversal, no scheme: the token goes to the paired server and nowhere else.
#[must_use]
pub fn path_allowed(path: &str) -> bool {
    path.starts_with("/api/pos/")
        && !path.contains("..")
        && !path.contains("://")
        && !path.contains("//")
        && !path.contains('\\')
        && path.chars().all(|c| !c.is_control() && !c.is_whitespace())
}

/// One authenticated request. Never fails: a missing answer is `offline: true`.
async fn call(shared: &Shared, session: &pair::Session, call: &ApiCall) -> ApiReply {
    let url = format!("{}{}", session.server, call.path);
    let client = pair::http();
    let mut req = if call.method.eq_ignore_ascii_case("GET") {
        client.get(url)
    } else {
        client.post(url)
    };
    req = req.bearer_auth(&session.token).header("accept", "application/json");
    if let Some(etag) = &call.etag {
        req = req.header("if-none-match", etag);
    }
    if let Some(body) = &call.body {
        req = req.json(body);
    }
    let reply = match req.send().await {
        Ok(res) => {
            let status = res.status().as_u16();
            let etag = res
                .headers()
                .get("etag")
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            let body = res.json::<Value>().await.unwrap_or(Value::Null);
            ApiReply {
                status,
                ok: (200..300).contains(&status),
                offline: status >= 500,
                etag,
                body,
            }
        }
        Err(_) => ApiReply {
            status: 0,
            ok: false,
            offline: true,
            etag: None,
            body: Value::Null,
        },
    };
    shared.record(reply.status, reply.offline);
    reply
}

/// What one outbox send means.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The order exists on the server (created now, or already there under this key).
    Synced(String),
    /// Try again later: no answer, 5xx, rate limit, timeout.
    Retry(String),
    /// The server refused this ticket for good (a validation or stock error); retrying cannot fix it.
    Dead(String),
    /// The token was revoked.
    Unauthorized,
}

/// Reads a `POST /api/pos/orders` answer.
#[must_use]
pub fn classify(reply: &ApiReply) -> Outcome {
    if reply.status == 401 {
        return Outcome::Unauthorized;
    }
    if reply.offline || reply.status == 0 {
        return Outcome::Retry("OFFLINE".into());
    }
    let error = reply.body["error"].as_str().unwrap_or("UNKNOWN").to_owned();
    if reply.ok && reply.body["success"].as_bool() != Some(false) {
        return match reply.body["data"]["orderId"].as_str() {
            Some(id) => Outcome::Synced(id.to_owned()),
            None => Outcome::Retry("NO_ORDER_ID".into()),
        };
    }
    if matches!(reply.status, 408 | 425 | 429) {
        return Outcome::Retry(error);
    }
    Outcome::Dead(error)
}

/// The payload as sent: the stored order plus the offline ticket and when it was rung up.
fn outbox_body(row: &store::OutboxRow) -> Value {
    let mut body: Value = serde_json::from_str(&row.payload).unwrap_or(Value::Null);
    if let Some(map) = body.as_object_mut() {
        if let Some(t) = &row.offline_ticket {
            map.entry("offlineTicket").or_insert_with(|| Value::from(t.clone()));
        }
        map.entry("createdAtLocal").or_insert_with(|| Value::from(row.created_at.clone()));
    }
    body
}

async fn flush_outbox<R: Runtime>(app: &AppHandle<R>, shared: &Shared, session: &pair::Session) {
    let Some(store) = store::of(app) else { return };
    let rows = store.outbox_pending().unwrap_or_default();
    for row in rows {
        let reply = call(
            shared,
            session,
            &ApiCall {
                method: "POST".into(),
                path: "/api/pos/orders".into(),
                body: Some(outbox_body(&row)),
                etag: None,
            },
        )
        .await;
        match classify(&reply) {
            Outcome::Synced(order_id) => {
                let _ = store.outbox_mark_synced(&row.idempotency_key, &order_id);
            }
            Outcome::Retry(why) => {
                let _ = store.outbox_mark_failed(&row.idempotency_key, &why, false);
                shared.set_error(Some(why));
                return; // no answer: the rest would fail the same way; keep the order
            }
            Outcome::Dead(why) => {
                let _ = store.outbox_mark_failed(&row.idempotency_key, &why, true);
                shared.set_error(Some(why));
            }
            Outcome::Unauthorized => return,
        }
    }
}

/// New orders waiting for the kitchen in a queue answer (an array, or `{orders: [...]}`).
#[must_use]
pub fn count_new(queue: &Value) -> usize {
    let list = queue.as_array().or_else(|| queue["orders"].as_array());
    list.map_or(0, |orders| {
        orders.iter().filter(|o| o["status"].as_str() == Some("NEW")).count()
    })
}

/// What to do after a queue poll.
#[derive(Debug, PartialEq, Eq)]
pub struct Ring {
    pub chime: bool,
    pub notify: bool,
    pub attention: bool,
}

/// The chime rule: ring at once when a new order arrives, then every 30 s while any is still NEW.
#[must_use]
pub fn ring_decision(prev_new: usize, now_new: usize, since_last_chime: Option<Duration>) -> Ring {
    if now_new == 0 {
        return Ring { chime: false, notify: false, attention: false };
    }
    let arrived = now_new > prev_new;
    let due = since_last_chime.is_none_or(|d| d >= CHIME_REPEAT);
    Ring {
        chime: arrived || due,
        notify: arrived,
        attention: true,
    }
}

/// The language the cashier works in (Settings), for names in the queue and the menu.
fn active_locale<R: Runtime>(app: &AppHandle<R>) -> String {
    store::of(app)
        .and_then(|s| s.setting_get("locale").ok().flatten())
        .filter(|l| ["en", "rw", "ar"].contains(&l.as_str()))
        .unwrap_or_else(|| "en".into())
}

async fn poll_queue<R: Runtime>(
    app: &AppHandle<R>,
    shared: &Shared,
    session: &pair::Session,
    rings: &mut Rings,
    locale: &str,
) {
    let reply = call(
        shared,
        session,
        &ApiCall {
            method: "GET".into(),
            path: format!("/api/pos/queue?locale={locale}"),
            body: None,
            etag: None,
        },
    )
    .await;
    if !reply.ok {
        return;
    }
    let data = reply.body.get("data").cloned().unwrap_or(Value::Null);
    let now_new = count_new(&data);
    let ring = ring_decision(rings.new_orders, now_new, rings.last_chime.map(|t| t.elapsed()));
    if ring.chime {
        alert::chime();
        rings.last_chime = Some(Instant::now());
    }
    if ring.notify {
        alert::notify(app, "Charles POS", &format!("{now_new} new order(s)"));
    }
    if ring.attention != rings.attention {
        alert::attention(app, ring.attention);
        rings.attention = ring.attention;
    }
    if now_new == 0 {
        rings.last_chime = None;
    }
    rings.new_orders = now_new;
    let _ = app.emit("sync://queue", data);
}

async fn refresh_menu<R: Runtime>(app: &AppHandle<R>, shared: &Shared, session: &pair::Session, locale: &str) {
    let Some(store) = store::of(app) else { return };
    let etag_key = format!("menu_etag:{locale}");
    let cached = store.menu_get(locale).ok().flatten();
    let etag = cached.as_ref().and_then(|_| store.setting_get(&etag_key).ok().flatten());
    let reply = call(
        shared,
        session,
        &ApiCall {
            method: "GET".into(),
            path: format!("/api/pos/menu?locale={locale}"),
            body: None,
            etag,
        },
    )
    .await;
    if reply.status == 304 || !reply.ok {
        return;
    }
    let data = &reply.body["data"];
    let version = data["version"]
        .as_str()
        .map(str::to_owned)
        .or_else(|| data["version"].as_i64().map(|n| n.to_string()))
        .unwrap_or_default();
    if version.is_empty() || data["menu"].is_null() {
        return;
    }
    if store.menu_put(locale, &version, &data.to_string()).is_ok() {
        if let Some(e) = &reply.etag {
            let _ = store.setting_set(&etag_key, e);
        }
        let _ = app.emit("sync://menu", serde_json::json!({ "locale": locale, "version": version }));
    }
}

#[derive(Default)]
struct Rings {
    new_orders: usize,
    last_chime: Option<Instant>,
    attention: bool,
}

fn status<R: Runtime>(app: &AppHandle<R>, shared: &Shared) -> SyncStatus {
    let stats = store::of(app)
        .and_then(|s| s.outbox_stats().ok())
        .unwrap_or_default();
    SyncStatus {
        paired: pair::session().is_some(),
        online: shared.online.load(Ordering::Relaxed),
        unauthorized: shared.unauthorized.load(Ordering::Relaxed),
        pending: stats.pending,
        dead: stats.dead,
        last_error: shared.last_error.lock().ok().and_then(|g| g.clone()),
    }
}

fn publish<R: Runtime>(app: &AppHandle<R>, shared: &Shared) -> SyncStatus {
    let now = status(app, shared);
    let changed = shared
        .last_status
        .lock()
        .map(|mut last| {
            let changed = last.as_ref() != Some(&now);
            *last = Some(now.clone());
            changed
        })
        .unwrap_or(true);
    if changed {
        let _ = app.emit("sync://state", now.clone());
    }
    now
}

/// Starts the loop. Called once from the shell's setup.
pub fn start<R: Runtime>(app: AppHandle<R>) {
    app.manage(Shared::default());
    tauri::async_runtime::spawn(async move {
        let shared = app.state::<Shared>();
        let mut rings = Rings::default();
        let mut last_queue: Option<Instant> = None;
        let mut last_menu: Option<Instant> = None;
        loop {
            if shared.refresh_now.swap(false, Ordering::Relaxed) {
                last_queue = None;
                last_menu = None;
            }
            if let Some(session) = pair::session() {
                let locale = active_locale(&app);
                flush_outbox(&app, &shared, &session).await;
                if last_queue.is_none_or(|t| t.elapsed() >= QUEUE_EVERY) {
                    poll_queue(&app, &shared, &session, &mut rings, &locale).await;
                    last_queue = Some(Instant::now());
                }
                if last_menu.is_none_or(|t| t.elapsed() >= MENU_EVERY) {
                    refresh_menu(&app, &shared, &session, &locale).await;
                    last_menu = Some(Instant::now());
                }
                if shared.online.load(Ordering::Relaxed) {
                    shared.set_error(None);
                }
            }
            publish(&app, &shared);
            tokio::select! {
                () = tokio::time::sleep(FLUSH_EVERY) => {}
                () = shared.wake.notified() => {}
            }
        }
    });
}

/// `api_request` — one authenticated call to `/api/pos/…`. The answer says whether the server was reached.
#[tauri::command]
async fn api_request<R: Runtime>(app: AppHandle<R>, shared: State<'_, Shared>, request: ApiCall) -> Result<ApiReply, SyncError> {
    if !path_allowed(&request.path) || !(request.method.eq_ignore_ascii_case("GET") || request.method.eq_ignore_ascii_case("POST")) {
        return Err(SyncError::Forbidden);
    }
    let session = pair::session().ok_or(SyncError::NotPaired)?;
    let reply = call(&shared, &session, &request).await;
    publish(&app, &shared);
    Ok(reply)
}

/// `sync_status` — the connection right now.
#[tauri::command]
fn sync_status<R: Runtime>(app: AppHandle<R>, shared: State<'_, Shared>) -> SyncStatus {
    publish(&app, &shared)
}

/// `sync_kick` — wake the loop now (after pairing, after a ticket is queued).
#[tauri::command]
fn sync_kick(shared: State<'_, Shared>) {
    shared.refresh_now.store(true, Ordering::Relaxed);
    shared.wake.notify_one();
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("sync")
        .invoke_handler(tauri::generate_handler![api_request, sync_status, sync_kick])
        .build()
}

#[cfg(test)]
#[path = "rust_test.rs"]
mod tests;
