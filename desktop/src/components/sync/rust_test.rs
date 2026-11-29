use super::*;
use serde_json::json;

fn reply(status: u16, body: Value) -> ApiReply {
    ApiReply {
        status,
        ok: (200..300).contains(&status),
        offline: status == 0 || status >= 500,
        etag: None,
        body,
    }
}

#[test]
fn only_pos_api_paths_carry_the_token() {
    assert!(path_allowed("/api/pos/orders"));
    assert!(path_allowed("/api/pos/menu?locale=en"));
    assert!(path_allowed("/api/pos/inbox/abc/reply"));
    for bad in [
        "/api/admin/users",
        "https://evil.example/api/pos/x",
        "/api/pos/../admin",
        "//evil.example/api/pos/",
        "/api/pos/a b",
        "api/pos/orders",
        "/api/pos//x",
    ] {
        assert!(!path_allowed(bad), "{bad:?}");
    }
}

#[test]
fn a_created_order_is_synced() {
    let r = reply(200, json!({"success": true, "data": {"orderId": "ord_9", "number": 41}}));
    assert_eq!(classify(&r), Outcome::Synced("ord_9".into()));
}

#[test]
fn no_answer_or_a_5xx_is_retried_not_dropped() {
    assert_eq!(classify(&reply(0, Value::Null)), Outcome::Retry("OFFLINE".into()));
    assert_eq!(classify(&reply(503, Value::Null)), Outcome::Retry("OFFLINE".into()));
    assert!(matches!(classify(&reply(429, json!({"success": false, "error": "RATE_LIMITED"}))), Outcome::Retry(_)));
}

#[test]
fn a_refusal_is_dead_and_does_not_block_the_next_ticket() {
    let r = reply(422, json!({"success": false, "error": "ITEM_UNAVAILABLE"}));
    assert_eq!(classify(&r), Outcome::Dead("ITEM_UNAVAILABLE".into()));
}

#[test]
fn a_revoked_device_is_unauthorized() {
    assert_eq!(classify(&reply(401, json!({"success": false, "error": "UNAUTHORIZED"}))), Outcome::Unauthorized);
}

#[test]
fn a_200_without_an_order_id_is_retried_so_nothing_is_lost() {
    assert!(matches!(classify(&reply(200, json!({"success": true, "data": {}}))), Outcome::Retry(_)));
}

#[test]
fn new_orders_are_counted_from_either_queue_shape() {
    let orders = json!([{"status": "NEW"}, {"status": "CONFIRMED"}, {"status": "NEW"}]);
    assert_eq!(count_new(&orders), 2);
    assert_eq!(count_new(&json!({"orders": [{"status": "NEW"}]})), 1);
    assert_eq!(count_new(&Value::Null), 0);
    assert_eq!(count_new(&json!({"orders": "x"})), 0);
}

#[test]
fn the_chime_rings_on_arrival_then_every_thirty_seconds() {
    // nothing NEW: silent, and the taskbar flash clears
    assert_eq!(ring_decision(2, 0, Some(Duration::from_secs(1))), Ring { chime: false, notify: false, attention: false });
    // first new order: ring + notify
    assert_eq!(ring_decision(0, 1, None), Ring { chime: true, notify: true, attention: true });
    // still NEW 10 s later: quiet
    assert_eq!(ring_decision(1, 1, Some(Duration::from_secs(10))), Ring { chime: false, notify: false, attention: true });
    // still NEW 30 s later: ring again, no new toast
    assert_eq!(ring_decision(1, 1, Some(Duration::from_secs(30))), Ring { chime: true, notify: false, attention: true });
    // a second order arrives between repeats: ring now
    assert_eq!(ring_decision(1, 2, Some(Duration::from_secs(5))), Ring { chime: true, notify: true, attention: true });
}

#[test]
fn the_outbox_body_carries_the_offline_ticket_and_the_local_time() {
    let row = store::OutboxRow {
        idempotency_key: "k".into(),
        payload: "{\"method\":\"CASH\"}".into(),
        offline_ticket: Some("D1-0007".into()),
        created_at: "2026-11-29T10:00:00.000Z".into(),
        attempts: 0,
        last_error: None,
    };
    let b = outbox_body(&row);
    assert_eq!(b["offlineTicket"], "D1-0007");
    assert_eq!(b["createdAtLocal"], "2026-11-29T10:00:00.000Z");
    assert_eq!(b["method"], "CASH");
}

#[test]
fn online_means_an_answer_below_500() {
    let s = Shared::default();
    s.record(200, false);
    assert!(s.online.load(Ordering::Relaxed));
    s.record(0, true);
    assert!(!s.online.load(Ordering::Relaxed));
    s.record(502, true);
    assert!(!s.online.load(Ordering::Relaxed));
    s.record(401, false);
    assert!(s.online.load(Ordering::Relaxed) && s.unauthorized.load(Ordering::Relaxed));
    s.record(200, false);
    assert!(!s.unauthorized.load(Ordering::Relaxed));
}
