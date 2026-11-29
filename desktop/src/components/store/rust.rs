//! store — the cashier's local `SQLite` file: the menu cache, the offline outbox, settings and the
//! offline ticket counter. One file in the app data dir; nothing in it is a secret (the device
//! token lives in the OS keychain, see `pair`).
//!
//! The outbox is the offline promise: a cash pickup ticket rung up with no connection is written
//! here first, printed immediately with a local number, and flushed oldest-first by `sync` once the
//! server answers. The server dedupes by `idempotency_key`, so a flush that is cut short and
//! repeated can never ring a ticket up twice.

use std::{path::Path, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use tauri::{
    AppHandle, Manager, Runtime, State,
    plugin::{Builder, TauriPlugin},
};
use ts_rs::TS;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("local database error: {0}")]
    Db(String),
    #[error("local database is locked")]
    Poisoned,
    #[error("invalid input: {0}")]
    Invalid(String),
}

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Db(e.to_string())
    }
}

impl Serialize for StoreError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS menu_cache (
    locale     TEXT PRIMARY KEY,
    version    TEXT NOT NULL,
    json       TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS outbox (
    idempotency_key TEXT PRIMARY KEY,
    payload         TEXT NOT NULL,
    offline_ticket  TEXT,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    synced_order_id TEXT,
    synced_at       TEXT,
    dead            INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ticket_counter (
    id   INTEGER PRIMARY KEY CHECK (id = 1),
    next INTEGER NOT NULL
);
INSERT OR IGNORE INTO ticket_counter (id, next) VALUES (1, 1);
";

/// A cached menu response (`{version, menu, settings}` as the server sent it).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "store/types.ts")]
pub struct MenuRow {
    pub version: String,
    pub json: String,
}

/// One ticket waiting in (or settled by) the outbox.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "store/types.ts", rename_all = "camelCase")]
pub struct OutboxRow {
    pub idempotency_key: String,
    pub payload: String,
    pub offline_ticket: Option<String>,
    pub created_at: String,
    pub attempts: u32,
    pub last_error: Option<String>,
}

/// How many tickets wait to sync, and how many the server refused for good.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "store/types.ts")]
pub struct OutboxStats {
    pub pending: u32,
    pub dead: u32,
}

/// A synced offline ticket: the server order it became.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "store/types.ts", rename_all = "camelCase")]
pub struct SyncedTicket {
    pub order_id: String,
    pub offline_ticket: String,
}

/// The managed state: one connection behind a lock (`SQLite` is the bottleneck, not the lock).
pub struct Store {
    conn: Mutex<Connection>,
}

impl Store {
    /// Opens (creating if needed) the database at `path`.
    ///
    /// # Errors
    /// When the file cannot be opened or the schema cannot be applied.
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        Self::init(conn)
    }

    /// An in-memory database (tests).
    ///
    /// # Errors
    /// When the schema cannot be applied.
    pub fn memory() -> Result<Self, StoreError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self, StoreError> {
        conn.execute_batch(SCHEMA)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn with<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, StoreError> {
        let guard = self.conn.lock().map_err(|_| StoreError::Poisoned)?;
        Ok(f(&guard)?)
    }

    /// # Errors
    /// On a database failure.
    pub fn menu_get(&self, locale: &str) -> Result<Option<MenuRow>, StoreError> {
        self.with(|c| {
            c.query_row(
                "SELECT version, json FROM menu_cache WHERE locale = ?1",
                [locale],
                |r| {
                    Ok(MenuRow {
                        version: r.get(0)?,
                        json: r.get(1)?,
                    })
                },
            )
            .optional()
        })
    }

    /// # Errors
    /// On a database failure.
    pub fn menu_put(&self, locale: &str, version: &str, json: &str) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "INSERT INTO menu_cache (locale, version, json) VALUES (?1, ?2, ?3)
                 ON CONFLICT(locale) DO UPDATE SET version = ?2, json = ?3,
                 updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                params![locale, version, json],
            )
            .map(|_| ())
        })
    }

    /// Adds a ticket; a repeated key is ignored (the first write wins).
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_add(
        &self,
        key: &str,
        payload: &str,
        offline_ticket: Option<&str>,
    ) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "INSERT OR IGNORE INTO outbox (idempotency_key, payload, offline_ticket) VALUES (?1, ?2, ?3)",
                params![key, payload, offline_ticket],
            )
            .map(|_| ())
        })
    }

    /// Tickets still to send, oldest first. Refused (dead) tickets are not retried.
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_pending(&self) -> Result<Vec<OutboxRow>, StoreError> {
        self.outbox_rows("synced_order_id IS NULL AND dead = 0")
    }

    /// Tickets the server refused for good, oldest first.
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_dead(&self) -> Result<Vec<OutboxRow>, StoreError> {
        self.outbox_rows("synced_order_id IS NULL AND dead = 1")
    }

    fn outbox_rows(&self, filter: &str) -> Result<Vec<OutboxRow>, StoreError> {
        let sql = format!(
            "SELECT idempotency_key, payload, offline_ticket, created_at, attempts, last_error
             FROM outbox WHERE {filter} ORDER BY rowid ASC"
        );
        self.with(|c| {
            let mut stmt = c.prepare(&sql)?;
            stmt.query_map([], |r| {
                Ok(OutboxRow {
                    idempotency_key: r.get(0)?,
                    payload: r.get(1)?,
                    offline_ticket: r.get(2)?,
                    created_at: r.get(3)?,
                    attempts: r.get(4)?,
                    last_error: r.get(5)?,
                })
            })?
            .collect()
        })
    }

    /// # Errors
    /// On a database failure.
    pub fn outbox_mark_synced(&self, key: &str, order_id: &str) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "UPDATE outbox SET synced_order_id = ?2, last_error = NULL, dead = 0,
                 synced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE idempotency_key = ?1",
                params![key, order_id],
            )
            .map(|_| ())
        })
    }

    /// Records a failed attempt. `dead` marks a refusal that retrying cannot fix.
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_mark_failed(&self, key: &str, error: &str, dead: bool) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "UPDATE outbox SET attempts = attempts + 1, last_error = ?2, dead = ?3
                 WHERE idempotency_key = ?1 AND synced_order_id IS NULL",
                params![key, error, i64::from(dead)],
            )
            .map(|_| ())
        })
    }

    /// Puts a refused ticket back in the queue.
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_retry(&self, key: &str) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "UPDATE outbox SET dead = 0 WHERE idempotency_key = ?1 AND synced_order_id IS NULL",
                [key],
            )
            .map(|_| ())
        })
    }

    /// # Errors
    /// On a database failure.
    pub fn outbox_stats(&self) -> Result<OutboxStats, StoreError> {
        self.with(|c| {
            c.query_row(
                "SELECT COALESCE(SUM(dead = 0), 0), COALESCE(SUM(dead = 1), 0)
                 FROM outbox WHERE synced_order_id IS NULL",
                [],
                |r| {
                    Ok(OutboxStats {
                        pending: r.get(0)?,
                        dead: r.get(1)?,
                    })
                },
            )
        })
    }

    /// The last 300 synced offline tickets, so the queue can show "D1-0007" beside the server number.
    ///
    /// # Errors
    /// On a database failure.
    pub fn outbox_synced(&self) -> Result<Vec<SyncedTicket>, StoreError> {
        self.with(|c| {
            let mut stmt = c.prepare(
                "SELECT synced_order_id, offline_ticket FROM outbox
                 WHERE synced_order_id IS NOT NULL AND offline_ticket IS NOT NULL
                 ORDER BY rowid DESC LIMIT 300",
            )?;
            stmt.query_map([], |r| {
                Ok(SyncedTicket {
                    order_id: r.get(0)?,
                    offline_ticket: r.get(1)?,
                })
            })?
            .collect()
        })
    }

    /// # Errors
    /// On a database failure.
    pub fn setting_get(&self, key: &str) -> Result<Option<String>, StoreError> {
        self.with(|c| {
            c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()
        })
    }

    /// # Errors
    /// On a database failure.
    pub fn setting_set(&self, key: &str, value: &str) -> Result<(), StoreError> {
        self.with(|c| {
            c.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = ?2",
                params![key, value],
            )
            .map(|_| ())
        })
    }

    /// The next offline ticket number, `D{deviceSeq}-{0001}`. The counter never resets, so two
    /// tickets of one device never share a number; `deviceSeq` is the device number set in Settings
    /// (default 1) and keeps a second till's tickets apart.
    ///
    /// # Errors
    /// On a database failure.
    pub fn next_offline_ticket(&self) -> Result<String, StoreError> {
        let seq = self
            .setting_get("device_seq")?
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|n| *n > 0)
            .unwrap_or(1);
        let n: i64 = self.with(|c| {
            let tx = c.unchecked_transaction()?;
            let n: i64 = tx.query_row("SELECT next FROM ticket_counter WHERE id = 1", [], |r| r.get(0))?;
            tx.execute("UPDATE ticket_counter SET next = next + 1 WHERE id = 1", [])?;
            tx.commit()?;
            Ok(n)
        })?;
        Ok(format_ticket(seq, n))
    }
}

/// `D{seq}-{n:04}` — a counter past 9999 simply gets wider.
#[must_use]
pub fn format_ticket(seq: u32, n: i64) -> String {
    format!("D{seq}-{n:04}")
}

fn valid_key(key: &str) -> Result<(), StoreError> {
    if key.is_empty() || key.len() > 80 {
        return Err(StoreError::Invalid("key".into()));
    }
    Ok(())
}

/// `menu_get` — the cached `{version, menu, settings}` for a locale, if any.
#[tauri::command]
fn menu_get(store: State<'_, Store>, locale: String) -> Result<Option<MenuRow>, StoreError> {
    store.menu_get(&locale)
}

/// `menu_put` — replaces a locale's cached menu.
#[tauri::command]
fn menu_put(store: State<'_, Store>, locale: String, version: String, json: String) -> Result<(), StoreError> {
    store.menu_put(&locale, &version, &json)
}

/// `outbox_add` — queues a ticket rung up offline.
#[tauri::command]
fn outbox_add(
    store: State<'_, Store>,
    idempotency_key: String,
    payload: String,
    offline_ticket: Option<String>,
) -> Result<(), StoreError> {
    valid_key(&idempotency_key)?;
    store.outbox_add(&idempotency_key, &payload, offline_ticket.as_deref())
}

/// `outbox_list_pending` — tickets still to send, oldest first.
#[tauri::command]
fn outbox_list_pending(store: State<'_, Store>) -> Result<Vec<OutboxRow>, StoreError> {
    store.outbox_pending()
}

/// `outbox_list_dead` — tickets the server refused for good.
#[tauri::command]
fn outbox_list_dead(store: State<'_, Store>) -> Result<Vec<OutboxRow>, StoreError> {
    store.outbox_dead()
}

/// `outbox_mark_synced` — a ticket reached the server as `order_id`.
#[tauri::command]
fn outbox_mark_synced(store: State<'_, Store>, idempotency_key: String, order_id: String) -> Result<(), StoreError> {
    store.outbox_mark_synced(&idempotency_key, &order_id)
}

/// `outbox_mark_failed` — a send failed; `dead` stops the retries.
#[tauri::command]
fn outbox_mark_failed(
    store: State<'_, Store>,
    idempotency_key: String,
    error: String,
    dead: Option<bool>,
) -> Result<(), StoreError> {
    store.outbox_mark_failed(&idempotency_key, &error, dead.unwrap_or(false))
}

/// `outbox_retry` — put a refused ticket back in the queue.
#[tauri::command]
fn outbox_retry(store: State<'_, Store>, idempotency_key: String) -> Result<(), StoreError> {
    store.outbox_retry(&idempotency_key)
}

/// `outbox_stats` — pending and refused counts.
#[tauri::command]
fn outbox_stats(store: State<'_, Store>) -> Result<OutboxStats, StoreError> {
    store.outbox_stats()
}

/// `outbox_synced_tickets` — recent offline tickets and the server order each became.
#[tauri::command]
fn outbox_synced_tickets(store: State<'_, Store>) -> Result<Vec<SyncedTicket>, StoreError> {
    store.outbox_synced()
}

/// `next_offline_ticket` — the next local ticket number, e.g. `D1-0007`.
#[tauri::command]
fn next_offline_ticket(store: State<'_, Store>) -> Result<String, StoreError> {
    store.next_offline_ticket()
}

/// `setting_get` — a stored setting (JSON text), if set.
#[tauri::command]
fn setting_get(store: State<'_, Store>, key: String) -> Result<Option<String>, StoreError> {
    store.setting_get(&key)
}

/// `setting_set` — stores a setting (JSON text).
#[tauri::command]
fn setting_set(store: State<'_, Store>, key: String, value: String) -> Result<(), StoreError> {
    if key.is_empty() || key.len() > 80 || value.len() > 100_000 {
        return Err(StoreError::Invalid("setting".into()));
    }
    store.setting_set(&key, &value)
}

/// The store of a running app, once the plugin has set it up.
pub fn of<R: Runtime>(app: &AppHandle<R>) -> Option<State<'_, Store>> {
    app.try_state::<Store>()
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("store")
        .setup(|app, _api| {
            let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let store = Store::open(&dir.join("charles-pos.sqlite3")).map_err(|e| e.to_string())?;
            app.manage(store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            menu_get,
            menu_put,
            outbox_add,
            outbox_list_pending,
            outbox_list_dead,
            outbox_mark_synced,
            outbox_mark_failed,
            outbox_retry,
            outbox_stats,
            outbox_synced_tickets,
            next_offline_ticket,
            setting_get,
            setting_set
        ])
        .build()
}

#[cfg(test)]
#[path = "rust_test.rs"]
mod tests;
