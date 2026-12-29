use super::*;

const VALID: &str = r##"
    [font]
    family = "SF Mono"
    size = 14

    [colors]
    foreground = "#d8dee9"
    background = "#1e222a"

    [shell]
    program = "zsh"
    term = "xterm-256color"
"##;

#[test]
fn reads_font() {
    let settings = parse(VALID).unwrap();

    let expected = Font {
        family: "SF Mono".into(),
        size: 14.0,
    };
    assert_eq!(settings.font, expected);
}

#[test]
fn reads_colors() {
    let settings = parse(VALID).unwrap();

    let expected = Colors {
        foreground: 0xd8dee9,
        background: 0x1e222a,
    };
    assert_eq!(settings.colors, expected);
}

#[test]
fn reads_shell() {
    let settings = parse(VALID).unwrap();

    let expected = Shell {
        program: "zsh".into(),
        term: "xterm-256color".into(),
    };
    assert_eq!(settings.shell, expected);
}

#[test]
fn invalid_color_is_named() {
    let error = parse(&VALID.replace("#1e222a", "blue")).unwrap_err();

    assert!(error.contains("`blue` is not a color"), "{error}");
}

#[test]
fn missing_value_is_named() {
    let error = parse(&VALID.replace("size = 14", "")).unwrap_err();

    assert!(error.contains("missing field `size`"), "{error}");
}

#[test]
fn missing_file_is_named() {
    let error = load(Path::new("/missing/config.toml")).unwrap_err();

    assert!(error.contains("/missing/config.toml"), "{error}");
}
