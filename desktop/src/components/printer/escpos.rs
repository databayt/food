//! ESC/POS receipt bytes for an 80 mm thermal printer. Pure: a document in, bytes out — the
//! transports (LAN, `lp`, the Windows spooler) live in `rust.rs`.
//!
//! Text is encoded for code page 858 (Latin + common accents). The printer has no Arabic shaping,
//! so any other character prints as `?`: receipts are printed with Latin labels and names.

use super::{Align, ReceiptDoc};

const ESC: u8 = 0x1B;
const GS: u8 = 0x1D;

/// A byte buffer with the ESC/POS commands a receipt needs.
pub(super) struct Escpos {
    buf: Vec<u8>,
    cols: usize,
}

/// One character as a CP858 byte (`?` when the code page has no such letter).
#[must_use]
fn cp858(c: char) -> u8 {
    match c {
        '\u{20}'..='\u{7E}' => c as u8,
        'é' => 0x82,
        'è' => 0x8A,
        'ê' => 0x88,
        'ë' => 0x89,
        'à' => 0x85,
        'â' => 0x83,
        'ä' => 0x84,
        'ç' => 0x87,
        'ï' => 0x8B,
        'î' => 0x8C,
        'ô' => 0x93,
        'ö' => 0x94,
        'ù' => 0x97,
        'û' => 0x96,
        'ü' => 0x81,
        'É' => 0x90,
        'À' => 0xB7,
        'Ç' => 0x80,
        '€' => 0xD5,
        '’' | '‘' => b'\'',
        '“' | '”' => b'"',
        '–' | '—' | '·' | '•' => b'-',
        '×' => b'x',
        _ => b'?',
    }
}

/// Text as printer bytes, one per character.
#[must_use]
pub(super) fn encode(text: &str) -> Vec<u8> {
    text.chars().map(cp858).collect()
}

impl Escpos {
    pub(super) fn new(cols: usize) -> Self {
        let mut b = Self {
            buf: Vec::with_capacity(1024),
            cols: cols.clamp(24, 64),
        };
        b.buf.extend([ESC, b'@']); // initialize
        b.buf.extend([ESC, b't', 19]); // code page 858
        b
    }

    pub(super) fn align(&mut self, a: Align) -> &mut Self {
        let n = match a {
            Align::Left => 0,
            Align::Center => 1,
            Align::Right => 2,
        };
        self.buf.extend([ESC, b'a', n]);
        self
    }

    pub(super) fn bold(&mut self, on: bool) -> &mut Self {
        self.buf.extend([ESC, b'E', u8::from(on)]);
        self
    }

    /// Double height (ESC ! 0x10), the receipt's header size.
    pub(super) fn double_height(&mut self, on: bool) -> &mut Self {
        self.buf.extend([ESC, b'!', if on { 0x10 } else { 0x00 }]);
        self
    }

    /// Text, then a line feed.
    pub(super) fn line(&mut self, text: &str) -> &mut Self {
        self.buf.extend(encode(text));
        self.buf.push(b'\n');
        self
    }

    pub(super) fn feed(&mut self, lines: u8) -> &mut Self {
        self.buf.extend([ESC, b'd', lines]);
        self
    }

    /// `left` … `right` on one line, the gap padded with spaces; a long `left` is cut to fit.
    pub(super) fn two_col(&mut self, left: &str, right: &str) -> &mut Self {
        let line = two_col(left, right, self.cols);
        self.line(&line)
    }

    pub(super) fn rule(&mut self) -> &mut Self {
        let r = "-".repeat(self.cols);
        self.line(&r)
    }

    /// Feed and partial cut (GS V 66 n).
    pub(super) fn cut(&mut self) -> &mut Self {
        self.buf.extend([GS, b'V', 66, 3]);
        self
    }

    /// Kick the cash drawer: pin 2, 50 ms on, 500 ms off (ESC p 0 25 250).
    pub(super) fn drawer_kick(&mut self) -> &mut Self {
        self.buf.extend([ESC, b'p', 0, 25, 250]);
        self
    }

    pub(super) fn finish(self) -> Vec<u8> {
        self.buf
    }
}

/// `left` and `right` on one line of `cols` characters. Never wider than `cols`.
#[must_use]
pub(super) fn two_col(left: &str, right: &str, cols: usize) -> String {
    let right_w = right.chars().count();
    let room = cols.saturating_sub(right_w + 1);
    let left: String = left.chars().take(room).collect();
    let pad = cols.saturating_sub(left.chars().count() + right_w);
    format!("{left}{}{right}", " ".repeat(pad))
}

/// Greedy word wrap to `cols`; a word longer than the line is split.
#[must_use]
pub(super) fn wrap(text: &str, cols: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut cur = String::new();
    for word in text.split_whitespace() {
        let mut word = word.to_owned();
        while word.chars().count() > cols {
            if !cur.is_empty() {
                lines.push(std::mem::take(&mut cur));
            }
            let head: String = word.chars().take(cols).collect();
            word = word.chars().skip(cols).collect();
            lines.push(head);
        }
        let extra = usize::from(!cur.is_empty());
        if cur.chars().count() + extra + word.chars().count() > cols {
            lines.push(std::mem::take(&mut cur));
        }
        if !cur.is_empty() {
            cur.push(' ');
        }
        cur.push_str(&word);
    }
    if !cur.is_empty() {
        lines.push(cur);
    }
    lines
}

/// `text` wrapped under a marker: the first line starts with `marker`, the rest are aligned beneath it.
fn indented(b: &mut Escpos, marker: &str, text: &str, cols: usize) {
    let pad = " ".repeat(marker.chars().count());
    let inner = cols.saturating_sub(pad.len()).max(8);
    for (i, w) in wrap(text, inner).iter().enumerate() {
        b.line(&format!("{}{w}", if i == 0 { marker } else { &pad }));
    }
}

/// The drawer-kick pulse alone.
#[must_use]
pub(super) fn drawer_bytes() -> Vec<u8> {
    let mut b = Escpos::new(48);
    b.drawer_kick();
    b.finish()
}

/// The whole receipt.
#[must_use]
pub(super) fn build_receipt(doc: &ReceiptDoc, cols: usize, kick_drawer: bool) -> Vec<u8> {
    let mut b = Escpos::new(cols);
    let width = b.cols;
    // Header: the restaurant, big and centred.
    b.align(Align::Center).bold(true).double_height(true);
    for l in wrap(&doc.restaurant, width) {
        b.line(&l);
    }
    b.double_height(false).bold(false);
    for extra in doc.header_lines.iter().filter(|l| !l.is_empty()) {
        for l in wrap(extra, width) {
            b.line(&l);
        }
    }
    b.align(Align::Left).rule();
    // The ticket number is the thing the kitchen shouts: bold and tall.
    b.bold(true).double_height(true).line(&doc.number_label);
    b.double_height(false);
    b.two_col(&doc.meta_left, &doc.meta_right).bold(false);
    for l in doc.info_lines.iter().filter(|l| !l.is_empty()) {
        for w in wrap(l, width) {
            b.line(&w);
        }
    }
    b.rule();
    for item in &doc.lines {
        b.two_col(&format!("{}x {}", item.quantity, item.name), &item.total);
        for m in &item.modifiers {
            indented(&mut b, "  + ", m, width);
        }
        if let Some(note) = item.note.as_ref().filter(|n| !n.is_empty()) {
            indented(&mut b, "  * ", note, width);
        }
    }
    b.rule();
    for row in &doc.rows {
        b.bold(row.bold).two_col(&row.label, &row.value).bold(false);
    }
    b.rule().align(Align::Center);
    for l in doc.footer_lines.iter().filter(|l| !l.is_empty()) {
        for w in wrap(l, width) {
            b.line(&w);
        }
    }
    b.feed(4).cut();
    if kick_drawer {
        b.drawer_kick();
    }
    b.finish()
}
