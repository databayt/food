//! printer — 80 mm ESC/POS receipts and the cash drawer.
//!
//! The UI sends a finished `ReceiptDoc` (labels, names and money already formatted) and the print
//! target from Settings; this file lays it out as ESC/POS bytes (`escpos.rs`) and delivers them:
//!
//! - **LAN** — raw TCP to `host:9100`, what network thermal printers listen on.
//! - **System** — macOS / Linux: `lp -d <printer> -o raw` with the bytes on stdin. Windows: the
//!   spooler in RAW mode (`winspool.rs`), which also reaches USB printers installed as Windows printers.
//!
//! The fallback (`window.print()` with the 80 mm stylesheet) lives in the UI; it never reaches here.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};
use tokio::{io::AsyncWriteExt, net::TcpStream, process::Command};
use ts_rs::TS;

#[path = "escpos.rs"]
mod escpos;
#[cfg(windows)]
#[path = "winspool.rs"]
mod winspool;

#[derive(Debug, thiserror::Error)]
pub enum PrinterError {
    #[error("no printer is set up: choose one in Settings")]
    NotConfigured,
    #[error("invalid printer setting: {0}")]
    Invalid(&'static str),
    #[error("cannot reach the printer: {0}")]
    Connect(String),
    #[error("printing failed: {0}")]
    Print(String),
}

impl Serialize for PrinterError {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "printer/types.ts")]
pub enum Align {
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "printer/types.ts")]
pub enum Transport {
    Lan,
    System,
}

/// Where receipts go (Settings → Printer).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "printer/types.ts", rename_all = "camelCase")]
pub struct PrintTarget {
    pub transport: Transport,
    /// LAN: the printer's address (an IP or a name).
    pub host: String,
    /// LAN: the raw port, 9100 unless the printer says otherwise.
    pub port: u16,
    /// System: the printer's name as the OS lists it.
    pub printer: String,
    /// Characters per line: 48 for 80 mm paper in font A.
    pub columns: u8,
}

/// One item on the receipt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "printer/types.ts", rename_all = "camelCase")]
pub struct ReceiptLine {
    pub quantity: u32,
    pub name: String,
    /// Money, formatted: "4,000 RWF".
    pub total: String,
    #[serde(default)]
    pub modifiers: Vec<String>,
    #[serde(default)]
    pub note: Option<String>,
}

/// A label / value row (subtotal, total, payment, change). `bold` is for the total.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "printer/types.ts")]
pub struct ReceiptRow {
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub bold: bool,
}

/// The receipt, ready to lay out. The UI fills it from the order; nothing here is looked up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "printer/types.ts", rename_all = "camelCase")]
pub struct ReceiptDoc {
    pub restaurant: String,
    /// Address, phone, … under the name.
    #[serde(default)]
    pub header_lines: Vec<String>,
    /// "Order #41", or "OFFLINE D1-0007" for a ticket rung up with no connection.
    pub number_label: String,
    /// Date on the right of the meta row, the fulfilment on the left.
    pub meta_left: String,
    pub meta_right: String,
    /// Customer, phone, address.
    #[serde(default)]
    pub info_lines: Vec<String>,
    pub lines: Vec<ReceiptLine>,
    pub rows: Vec<ReceiptRow>,
    #[serde(default)]
    pub footer_lines: Vec<String>,
}

impl PrintTarget {
    fn validate(&self) -> Result<(), PrinterError> {
        match self.transport {
            Transport::Lan => {
                if self.host.trim().is_empty() {
                    return Err(PrinterError::NotConfigured);
                }
                if self.host.chars().any(|c| c.is_whitespace() || c.is_control() || c == '/') {
                    return Err(PrinterError::Invalid("host"));
                }
                if self.port == 0 {
                    return Err(PrinterError::Invalid("port"));
                }
            }
            Transport::System => {
                if self.printer.trim().is_empty() {
                    return Err(PrinterError::NotConfigured);
                }
                if self.printer.chars().any(char::is_control) {
                    return Err(PrinterError::Invalid("printer name"));
                }
            }
        }
        Ok(())
    }

    fn cols(&self) -> usize {
        usize::from(self.columns)
    }
}

/// Delivers raw bytes to the target.
async fn send(target: &PrintTarget, bytes: Vec<u8>) -> Result<(), PrinterError> {
    target.validate()?;
    match target.transport {
        Transport::Lan => {
            let addr = format!("{}:{}", target.host.trim(), target.port);
            let mut stream = tokio::time::timeout(Duration::from_secs(4), TcpStream::connect(&addr))
                .await
                .map_err(|_| PrinterError::Connect(format!("{addr} did not answer")))?
                .map_err(|e| PrinterError::Connect(format!("{addr}: {e}")))?;
            stream.write_all(&bytes).await.map_err(|e| PrinterError::Print(e.to_string()))?;
            stream.flush().await.map_err(|e| PrinterError::Print(e.to_string()))?;
            let _ = stream.shutdown().await;
            Ok(())
        }
        Transport::System => send_system(target.printer.trim(), bytes).await,
    }
}

#[cfg(windows)]
async fn send_system(printer: &str, bytes: Vec<u8>) -> Result<(), PrinterError> {
    let printer = printer.to_owned();
    tokio::task::spawn_blocking(move || winspool::send_raw(&printer, &bytes))
        .await
        .map_err(|e| PrinterError::Print(e.to_string()))?
        .map_err(PrinterError::Print)
}

#[cfg(not(windows))]
async fn send_system(printer: &str, bytes: Vec<u8>) -> Result<(), PrinterError> {
    use std::process::Stdio;
    let mut child = Command::new("lp")
        .args(["-d", printer, "-o", "raw"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| PrinterError::Print(format!("lp: {e}")))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(&bytes).await.map_err(|e| PrinterError::Print(e.to_string()))?;
    }
    let out = tokio::time::timeout(Duration::from_secs(15), child.wait_with_output())
        .await
        .map_err(|_| PrinterError::Print("lp timed out".into()))?
        .map_err(|e| PrinterError::Print(e.to_string()))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(PrinterError::Print(String::from_utf8_lossy(&out.stderr).trim().to_owned()))
    }
}

/// The printer names the OS knows.
async fn list_system() -> Vec<String> {
    let (program, args): (&str, &[&str]) = if cfg!(windows) {
        ("powershell", &["-NoProfile", "-NonInteractive", "-Command", "Get-Printer | Select-Object -ExpandProperty Name"])
    } else {
        ("lpstat", &["-e"])
    };
    let mut cmd = Command::new(program);
    cmd.args(args).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let out = tokio::time::timeout(Duration::from_secs(10), cmd.output()).await;
    match out {
        Ok(Ok(o)) if o.status.success() => parse_printers(&String::from_utf8_lossy(&o.stdout)),
        _ => Vec::new(),
    }
}

/// One printer per non-empty line, de-duplicated, in the order listed.
#[must_use]
pub fn parse_printers(out: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for line in out.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if !names.iter().any(|n| n == line) {
            names.push(line.to_owned());
        }
    }
    names
}

/// A small page that proves the link and the paper width.
fn test_doc() -> ReceiptDoc {
    ReceiptDoc {
        restaurant: "Charles POS".into(),
        header_lines: vec!["Printer test".into()],
        number_label: "TEST 0000".into(),
        meta_left: "80 mm / ESC/POS".into(),
        meta_right: "OK".into(),
        info_lines: vec![],
        lines: vec![ReceiptLine {
            quantity: 1,
            name: "Charles Burger".into(),
            total: "4,000 RWF".into(),
            modifiers: vec!["Extra cheese".into()],
            note: None,
        }],
        rows: vec![ReceiptRow {
            label: "Total".into(),
            value: "4,000 RWF".into(),
            bold: true,
        }],
        footer_lines: vec!["If you can read this, the printer works.".into()],
    }
}

/// `printers_list` — the printers the OS knows (macOS / Linux: `lpstat -e`; Windows: `Get-Printer`).
#[tauri::command]
async fn printers_list() -> Vec<String> {
    list_system().await
}

/// `print_receipt` — prints one receipt; `open_drawer` kicks the cash drawer after it.
#[tauri::command]
async fn print_receipt(target: PrintTarget, doc: ReceiptDoc, open_drawer: bool) -> Result<(), PrinterError> {
    target.validate()?;
    send(&target, escpos::build_receipt(&doc, target.cols(), open_drawer)).await
}

/// `print_test` — a short test receipt.
#[tauri::command]
async fn print_test(target: PrintTarget) -> Result<(), PrinterError> {
    target.validate()?;
    send(&target, escpos::build_receipt(&test_doc(), target.cols(), false)).await
}

/// `open_drawer` — kicks the cash drawer (ESC p 0 25 250) without printing.
#[tauri::command]
async fn open_drawer(target: PrintTarget) -> Result<(), PrinterError> {
    target.validate()?;
    send(&target, escpos::drawer_bytes()).await
}

#[must_use]
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("printer")
        .invoke_handler(tauri::generate_handler![printers_list, print_receipt, print_test, open_drawer])
        .build()
}

#[cfg(test)]
#[path = "rust_test.rs"]
mod tests;
