use super::*;

#[test]
fn the_chime_command_never_opens_a_shell_on_a_string() {
    // Fixed program + fixed args: nothing from the network or the UI ever reaches it.
    if let Some((program, args)) = chime_command() {
        assert!(["afplay", "powershell"].contains(&program));
        assert!(!args.is_empty());
    }
}

#[test]
fn muting_is_a_flag_the_chime_respects() {
    alert_set_muted(true);
    assert!(MUTED.load(Ordering::Relaxed));
    chime(); // returns at once while muted
    alert_set_muted(false);
    assert!(!MUTED.load(Ordering::Relaxed));
}
