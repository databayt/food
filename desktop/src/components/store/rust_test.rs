use super::*;

#[test]
fn offline_tickets_count_up_per_device_and_never_repeat() {
    let s = Store::memory().unwrap();
    assert_eq!(s.next_offline_ticket().unwrap(), "D1-0001");
    assert_eq!(s.next_offline_ticket().unwrap(), "D1-0002");
    s.setting_set("device_seq", "2").unwrap();
    assert_eq!(s.next_offline_ticket().unwrap(), "D2-0003");
    s.setting_set("device_seq", "nonsense").unwrap();
    assert_eq!(s.next_offline_ticket().unwrap(), "D1-0004");
}

#[test]
fn ticket_numbers_widen_past_four_digits() {
    assert_eq!(format_ticket(1, 7), "D1-0007");
    assert_eq!(format_ticket(12, 12345), "D12-12345");
}

#[test]
fn the_outbox_is_oldest_first_and_idempotent() {
    let s = Store::memory().unwrap();
    s.outbox_add("b", "{\"n\":2}", Some("D1-0002")).unwrap();
    s.outbox_add("a", "{\"n\":1}", Some("D1-0001")).unwrap();
    // The same key again is ignored: the first write wins.
    s.outbox_add("b", "{\"n\":99}", None).unwrap();
    let rows = s.outbox_pending().unwrap();
    let keys: Vec<_> = rows.iter().map(|r| r.idempotency_key.as_str()).collect();
    assert_eq!(keys, ["b", "a"]);
    assert_eq!(rows[0].payload, "{\"n\":2}");
    assert_eq!(s.outbox_stats().unwrap(), OutboxStats { pending: 2, dead: 0 });
}

#[test]
fn a_synced_ticket_leaves_the_queue_and_keeps_its_offline_number() {
    let s = Store::memory().unwrap();
    s.outbox_add("a", "{}", Some("D1-0001")).unwrap();
    s.outbox_mark_synced("a", "ord_1").unwrap();
    assert!(s.outbox_pending().unwrap().is_empty());
    let synced = s.outbox_synced().unwrap();
    assert_eq!(
        synced,
        vec![SyncedTicket {
            order_id: "ord_1".into(),
            offline_ticket: "D1-0001".into()
        }]
    );
}

#[test]
fn a_failed_send_counts_an_attempt_and_a_dead_one_stops_retrying() {
    let s = Store::memory().unwrap();
    s.outbox_add("a", "{}", None).unwrap();
    s.outbox_mark_failed("a", "timeout", false).unwrap();
    let row = &s.outbox_pending().unwrap()[0];
    assert_eq!((row.attempts, row.last_error.as_deref()), (1, Some("timeout")));

    s.outbox_mark_failed("a", "ITEM_UNAVAILABLE", true).unwrap();
    assert!(s.outbox_pending().unwrap().is_empty());
    assert_eq!(s.outbox_stats().unwrap(), OutboxStats { pending: 0, dead: 1 });
    assert_eq!(s.outbox_dead().unwrap().len(), 1);

    s.outbox_retry("a").unwrap();
    assert_eq!(s.outbox_pending().unwrap().len(), 1);
}

#[test]
fn the_menu_cache_keeps_one_row_per_locale() {
    let s = Store::memory().unwrap();
    assert!(s.menu_get("en").unwrap().is_none());
    s.menu_put("en", "v1", "{\"a\":1}").unwrap();
    s.menu_put("en", "v2", "{\"a\":2}").unwrap();
    s.menu_put("ar", "v9", "{}").unwrap();
    let en = s.menu_get("en").unwrap().unwrap();
    assert_eq!((en.version.as_str(), en.json.as_str()), ("v2", "{\"a\":2}"));
    assert_eq!(s.menu_get("ar").unwrap().unwrap().version, "v9");
}

#[test]
fn settings_round_trip_and_overwrite() {
    let s = Store::memory().unwrap();
    assert_eq!(s.setting_get("x").unwrap(), None);
    s.setting_set("x", "1").unwrap();
    s.setting_set("x", "2").unwrap();
    assert_eq!(s.setting_get("x").unwrap().as_deref(), Some("2"));
}

#[test]
fn the_database_survives_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("t.sqlite3");
    {
        let s = Store::open(&path).unwrap();
        s.outbox_add("a", "{}", Some("D1-0001")).unwrap();
        assert_eq!(s.next_offline_ticket().unwrap(), "D1-0001");
    }
    let s = Store::open(&path).unwrap();
    assert_eq!(s.outbox_pending().unwrap().len(), 1);
    assert_eq!(s.next_offline_ticket().unwrap(), "D1-0002");
}
