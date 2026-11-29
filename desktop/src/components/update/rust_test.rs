//! The updater is only as safe as its config: the endpoint, a real public key, and signed artifacts.

fn conf() -> serde_json::Value {
    serde_json::from_str(include_str!("../../../shell/tauri.conf.json")).unwrap()
}

#[test]
fn the_updater_config_is_present_and_points_at_the_fixed_desktop_feed() {
    let c = conf();
    let u = &c["plugins"]["updater"];
    // A fixed tag, not `releases/latest`: a web release of the food repo must never become the feed.
    assert_eq!(
        u["endpoints"][0],
        "https://github.com/databayt/food/releases/download/desktop-latest/latest.json"
    );
    let key = u["pubkey"].as_str().unwrap();
    assert!(key.len() > 60, "a minisign public key, not a placeholder");
    assert!(!key.to_ascii_uppercase().contains("PRIVATE"));
    assert_eq!(c["bundle"]["createUpdaterArtifacts"], true);
    assert_eq!(c["identifier"], "org.databayt.charles.pos");
}

#[test]
fn the_release_workflow_signs_with_secrets_only() {
    let wf = include_str!("../../../../.github/workflows/desktop-release.yml");
    assert!(wf.contains("TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}"));
    assert!(wf.contains("TAURI_SIGNING_PRIVATE_KEY_PASSWORD"));
    assert!(wf.contains("desktop-v*") && wf.contains("macos-latest") && wf.contains("windows-latest"));
    assert!(wf.contains("desktop-latest"));
}
