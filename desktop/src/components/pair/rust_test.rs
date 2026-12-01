use super::*;
use serde_json::json;

#[test]
fn the_server_is_normalized_to_an_origin() {
    assert_eq!(normalize_server("bu.databayt.org").unwrap(), "https://bu.databayt.org");
    assert_eq!(normalize_server("  https://bu.databayt.org/ ").unwrap(), "https://bu.databayt.org");
    assert_eq!(
        normalize_server("https://bu.databayt.org/en/admin?x=1").unwrap(),
        "https://bu.databayt.org"
    );
    assert_eq!(normalize_server("https://example.com:8443").unwrap(), "https://example.com:8443");
}

#[test]
fn a_bare_restaurant_slug_is_a_food_subdomain() {
    assert_eq!(normalize_server("charles").unwrap(), "https://charles.food.databayt.org");
    assert_eq!(normalize_server("  Pizza-Place ").unwrap(), "https://pizza-place.food.databayt.org");
    assert_eq!(normalize_server("r2d2").unwrap(), "https://r2d2.food.databayt.org");
    // Anything with a dot, a scheme or a port is still taken as the address it is.
    assert_eq!(normalize_server("example.com").unwrap(), "https://example.com");
    assert_eq!(normalize_server("localhost:3000").unwrap(), "https://localhost:3000");
    assert_eq!(normalize_server("http://localhost").unwrap(), "http://localhost");
    // `localhost` is a host, not a restaurant; malformed slugs are refused.
    assert_eq!(normalize_server("localhost").unwrap(), "https://localhost");
    assert!(normalize_server("-charles").is_err());
    assert!(normalize_server("charles-").is_err());
    assert!(normalize_server("char_les").is_err());
}

#[test]
fn plain_http_is_only_for_the_local_network() {
    assert_eq!(normalize_server("http://localhost:3000").unwrap(), "http://localhost:3000");
    assert_eq!(normalize_server("http://192.168.1.20:3000").unwrap(), "http://192.168.1.20:3000");
    assert_eq!(normalize_server("http://172.20.0.5").unwrap(), "http://172.20.0.5");
    assert!(normalize_server("http://bu.databayt.org").is_err());
    assert!(normalize_server("http://172.40.0.5").is_err());
}

#[test]
fn junk_servers_are_refused() {
    for bad in ["", "   ", "ftp://x.org", "https://user@x.org", "https://", "a b.org"] {
        assert!(normalize_server(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn the_code_is_exactly_six_digits() {
    assert!(valid_code("012345"));
    for bad in ["12345", "1234567", "12345a", "", "12 456"] {
        assert!(!valid_code(bad), "{bad:?}");
    }
}

#[test]
fn a_pair_response_becomes_a_session() {
    let body = json!({"success": true, "data": {
        "token": "tok", "device": {"id": "d1", "name": "Till 1"}, "restaurant": {"name": "Charles Burgers"}}});
    let s = parse_pair("https://bu.databayt.org", &body).unwrap();
    assert_eq!((s.token.as_str(), s.device_name.as_str(), s.restaurant.as_str()), ("tok", "Till 1", "Charles Burgers"));
    let info = PairInfo::from(&s);
    assert_eq!(info.device_id, "d1");
}

#[test]
fn a_refused_pair_surfaces_the_server_code_and_never_a_session() {
    let body = json!({"success": false, "error": "CODE_EXPIRED"});
    match parse_pair("https://x.org", &body) {
        Err(PairError::Rejected(c)) => assert_eq!(c, "CODE_EXPIRED"),
        other => panic!("{other:?}"),
    }
    let empty = json!({"success": true, "data": {"token": ""}});
    assert!(matches!(parse_pair("https://x.org", &empty), Err(PairError::Unexpected)));
}

#[test]
fn the_token_never_prints() {
    let s = Session {
        server: "https://x.org".into(),
        token: "super-secret".into(),
        device_id: "d".into(),
        device_name: "n".into(),
        restaurant: "r".into(),
    };
    assert!(!format!("{s:?}").contains("super-secret"));
}
