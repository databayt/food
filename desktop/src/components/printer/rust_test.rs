use super::{escpos::*, *};

fn doc() -> ReceiptDoc {
    ReceiptDoc {
        restaurant: "Charles Burgers".into(),
        header_lines: vec!["KG 7 Ave, Kigali".into()],
        number_label: "OFFLINE D1-0007".into(),
        meta_left: "Pickup".into(),
        meta_right: "29/11/26 10:15".into(),
        info_lines: vec![],
        lines: vec![
            ReceiptLine {
                quantity: 2,
                name: "Charles Burger".into(),
                total: "8,000 RWF".into(),
                modifiers: vec!["Extra cheese".into()],
                note: Some("no onions".into()),
            },
            ReceiptLine {
                quantity: 1,
                name: "Café".into(),
                total: "1,000 RWF".into(),
                modifiers: vec![],
                note: None,
            },
        ],
        rows: vec![
            ReceiptRow { label: "Total".into(), value: "9,000 RWF".into(), bold: true },
            ReceiptRow { label: "Cash".into(), value: "10,000 RWF".into(), bold: false },
            ReceiptRow { label: "Change".into(), value: "1,000 RWF".into(), bold: false },
        ],
        footer_lines: vec!["Thank you!".into()],
    }
}

fn contains(hay: &[u8], needle: &[u8]) -> bool {
    hay.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn a_receipt_starts_with_init_and_the_code_page_and_ends_with_a_cut() {
    let b = build_receipt(&doc(), 48, false);
    assert_eq!(&b[..5], &[0x1B, b'@', 0x1B, b't', 19]);
    // GS V 66 3 = feed + partial cut, and nothing after it without a drawer kick.
    assert_eq!(&b[b.len() - 4..], &[0x1D, b'V', 66, 3]);
}

#[test]
fn the_header_is_centred_bold_and_double_height() {
    let b = build_receipt(&doc(), 48, false);
    let header = [0x1B, b'a', 1, 0x1B, b'E', 1, 0x1B, b'!', 0x10];
    assert!(contains(&b[..20], &header), "{:?}", &b[..20]);
    assert!(contains(&b, b"Charles Burgers\n"));
    // size and bold are switched off after the header
    assert!(contains(&b, &[0x1B, b'!', 0x00, 0x1B, b'E', 0]));
}

#[test]
fn the_offline_number_is_printed_big() {
    let b = build_receipt(&doc(), 48, false);
    // bold, then double height, then the number
    let mut want = vec![0x1B, b'E', 1, 0x1B, b'!', 0x10];
    want.extend(b"OFFLINE D1-0007\n");
    assert!(contains(&b, &want));
}

#[test]
fn lines_are_two_columns_exactly_as_wide_as_the_paper() {
    let b = build_receipt(&doc(), 48, false);
    let text = String::from_utf8_lossy(&b);
    let row = text.lines().find(|l| l.contains("2x Charles Burger")).unwrap();
    let row = row.trim_start_matches(|c: char| !c.is_ascii_alphanumeric());
    assert_eq!(row.chars().count(), 48, "{row:?}");
    assert!(row.ends_with("8,000 RWF"));
    assert!(text.contains("  + Extra cheese"));
    assert!(text.contains("  * no onions"));
}

#[test]
fn two_col_never_overflows_and_cuts_the_left_side() {
    assert_eq!(two_col("a", "b", 10), "a        b");
    let long = two_col("a very long item name indeed", "4,000 RWF", 24);
    assert_eq!(long.chars().count(), 24);
    assert!(long.ends_with("4,000 RWF"));
    // a value wider than the paper keeps the value whole and drops the label
    assert_eq!(two_col("x", "123456789012345678901234567890", 10), "123456789012345678901234567890");
}

#[test]
fn accents_use_code_page_858_and_arabic_degrades_to_question_marks() {
    assert_eq!(encode("Café"), [b'C', b'a', b'f', 0x82]);
    assert_eq!(encode("€"), [0xD5]);
    assert_eq!(encode("برجر"), [b'?', b'?', b'?', b'?']);
    assert_eq!(encode("4,000 RWF"), b"4,000 RWF");
}

#[test]
fn the_drawer_kick_is_esc_p_0_25_250() {
    assert!(drawer_bytes().ends_with(&[0x1B, b'p', 0, 25, 250]));
    let with = build_receipt(&doc(), 48, true);
    assert!(with.ends_with(&[0x1B, b'p', 0, 25, 250]));
    let without = build_receipt(&doc(), 48, false);
    assert!(!contains(&without, &[0x1B, b'p', 0, 25, 250]));
}

#[test]
fn words_wrap_without_losing_any() {
    let w = wrap("one two three four five", 9);
    assert_eq!(w, ["one two", "three", "four five"]);
    let split = wrap("abcdefghij", 4);
    assert_eq!(split, ["abcd", "efgh", "ij"]);
    assert!(wrap("", 10).is_empty());
}

#[test]
fn the_paper_width_is_clamped() {
    let b = build_receipt(&doc(), 200, false);
    let text = String::from_utf8_lossy(&b);
    assert!(text.lines().all(|l| l.chars().count() <= 70));
}

#[test]
fn a_target_must_say_where_to_print() {
    let lan = |host: &str, port| PrintTarget { transport: Transport::Lan, host: host.into(), port, printer: String::new(), columns: 48 };
    assert!(matches!(lan("", 9100).validate(), Err(PrinterError::NotConfigured)));
    assert!(matches!(lan("10.0.0.5/x", 9100).validate(), Err(PrinterError::Invalid(_))));
    assert!(matches!(lan("10.0.0.5", 0).validate(), Err(PrinterError::Invalid(_))));
    assert!(lan("10.0.0.5", 9100).validate().is_ok());
    let sys = PrintTarget { transport: Transport::System, host: String::new(), port: 9100, printer: " ".into(), columns: 48 };
    assert!(matches!(sys.validate(), Err(PrinterError::NotConfigured)));
}

#[test]
fn printer_lists_are_trimmed_and_deduplicated() {
    assert_eq!(parse_printers("EPSON_TM\n\n  HP \nEPSON_TM\n"), ["EPSON_TM", "HP"]);
}

#[tokio::test]
async fn bytes_reach_a_lan_printer_over_raw_tcp() {
    use tokio::{io::AsyncReadExt, net::TcpListener};
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let reader = tokio::spawn(async move {
        let (mut s, _) = listener.accept().await.unwrap();
        let mut got = Vec::new();
        s.read_to_end(&mut got).await.unwrap();
        got
    });
    let target = PrintTarget { transport: Transport::Lan, host: "127.0.0.1".into(), port, printer: String::new(), columns: 48 };
    print_test(target).await.unwrap();
    let got = reader.await.unwrap();
    assert!(contains(&got, b"Charles POS"));
    assert_eq!(&got[got.len() - 4..], &[0x1D, b'V', 66, 3]);
}
