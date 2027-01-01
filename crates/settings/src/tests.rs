use super::*;

const VALID: &str = r##"
    [window]
    title = "terminal"
    title_from_programs = true

    [font]
    family = "SF Mono"
    size = 14
    underline_thickness = 2
    faint = 0.5
    step = 1
    draw_boxes = true
    ligatures = true
    ligature_under_cursor = false

    [colors]
    foreground = "#d8dee9"
    background = "#1e222a"
    normal = ["#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0"]
    bright = ["#4c566a", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4"]
    selection = "#434c5e"
    selection_text = "#eceff4"
    match = "#ebcb8b"
    match_current = "#d08770"

    [cursor]
    shape = "bar"
    color = "#d8dee9"
    inactive = "hollow"
    blink = true
    blink_milliseconds = 500
    thickness = 2

    [shell]
    program = "zsh"
    term = "xterm-256color"
    close_on_exit = true

    [drawing]
    wait_milliseconds = 1000

    [links]
    modifier = "ctrl"
    open_with = "xdg-open"

    [shortcuts]
    font_larger = ["ctrl-plus"]
    font_smaller = ["ctrl-minus"]
    font_reset = ["ctrl-0"]
    page_up = ["shift-pageup"]
    page_down = ["shift-pagedown"]
    top = ["shift-home"]
    bottom = ["shift-end"]
    copy = ["ctrl-shift-c"]
    paste = ["ctrl-shift-v"]
    search = ["ctrl-shift-f"]
    search_previous = ["enter"]
    search_next = ["shift-enter"]

    [search]
    ignore_case = true
    bottom_on_close = true

    [selection]
    copy_on_select = false
    clear_on_typing = true
    word_separators = " \t'\"`|:;,()[]{}<>"
    scroll_milliseconds = 50

    [paste]
    confirm = "unsafe"
    middle_click = true

    [clipboard]
    programs_write = true
    programs_read = false

    [mouse]
    programs = true
    select_modifier = "shift"
    hide_while_typing = true

    [scrollback]
    lines = 10000
    wheel_lines = 3
    bottom_on_typing = true
    bottom_on_output = false
    wheel_as_arrows = true

    [notifications]
    bell = "attention"
    bell_command = "play ding.wav"
    programs = true
    when_active = false
"##;

#[test]
fn reads_font() {
    let settings = parse(VALID).unwrap();

    let expected = Font {
        family: "SF Mono".into(),
        size: 14.0,
        underline_thickness: 2.0,
        faint: 0.5,
        step: 1.0,
        draw_boxes: true,
        ligatures: true,
        ligature_under_cursor: false,
    };
    assert_eq!(settings.font, expected);
}

#[test]
fn reads_colors() {
    let settings = parse(VALID).unwrap();

    let expected = Colors {
        foreground: 0xd8dee9,
        background: 0x1e222a,
        normal: [
            0x3b4252, 0xbf616a, 0xa3be8c, 0xebcb8b, 0x81a1c1, 0xb48ead, 0x88c0d0, 0xe5e9f0,
        ],
        bright: [
            0x4c566a, 0xbf616a, 0xa3be8c, 0xebcb8b, 0x81a1c1, 0xb48ead, 0x8fbcbb, 0xeceff4,
        ],
        selection: 0x434c5e,
        selection_text: 0xeceff4,
        search_match: 0xebcb8b,
        current_match: 0xd08770,
    };
    assert_eq!(settings.colors, expected);
}

#[test]
fn too_few_colors_are_named() {
    let error = parse(&VALID.replace("\"#3b4252\", ", "")).unwrap_err();

    assert!(error.contains("invalid length 7"), "{error}");
}

#[test]
fn line_without_thickness_is_named() {
    let error = parse(&VALID.replace("underline_thickness = 2", "underline_thickness = 0"));

    assert!(error.unwrap_err().contains("`0` is not larger than 0"));
}

#[test]
fn reads_cursor() {
    let settings = parse(VALID).unwrap();

    let expected = Cursor {
        shape: CursorShape::Bar,
        color: 0xd8dee9,
        inactive: InactiveCursor::Hollow,
        blink: true,
        blink_milliseconds: NonZeroU64::new(500).unwrap(),
        thickness: 2.0,
    };
    assert_eq!(settings.cursor, expected);
}

#[test]
fn blinking_without_time_is_named() {
    let error = parse(&VALID.replace("blink_milliseconds = 500", "blink_milliseconds = 0"));

    assert!(error.unwrap_err().contains("expected a nonzero u64"));
}

#[test]
fn invalid_cursor_shape_is_named() {
    let error = parse(&VALID.replace("\"bar\"", "\"circle\"")).unwrap_err();

    assert!(error.contains("unknown variant `circle`"), "{error}");
}

#[test]
fn reads_shell() {
    let settings = parse(VALID).unwrap();

    let expected = Shell {
        program: "zsh".into(),
        term: "xterm-256color".into(),
        close_on_exit: true,
    };
    assert_eq!(settings.shell, expected);
}

#[test]
fn reads_drawing() {
    let settings = parse(VALID).unwrap();

    let expected = Drawing {
        wait_milliseconds: 1000,
    };
    assert_eq!(settings.drawing, expected);
}

#[test]
fn reads_clipboard() {
    let settings = parse(VALID).unwrap();

    let expected = Clipboard {
        programs_write: true,
        programs_read: false,
    };
    assert_eq!(settings.clipboard, expected);
}

#[test]
fn reads_keyboard() {
    let settings = parse("[keyboard]\nctrl_bracket_is_escape = true").unwrap();

    let expected = Keyboard {
        ctrl_bracket_is_escape: true,
    };
    assert_eq!(settings.keyboard, expected);
}

#[test]
fn reads_notifications() {
    let settings = parse(VALID).unwrap();

    let expected = Notifications {
        bell: Bell::Attention,
        bell_command: "play ding.wav".into(),
        programs: true,
        when_active: false,
    };
    assert_eq!(settings.notifications, expected);
}

#[test]
fn invalid_color_is_named() {
    let error = parse(&VALID.replace("#1e222a", "blue")).unwrap_err();

    assert!(error.contains("`blue` is not a color"), "{error}");
}

#[test]
fn color_with_a_plus_sign_is_named() {
    let error = parse(&VALID.replace("#1e222a", "#+12345")).unwrap_err();

    assert!(error.contains("`#+12345` is not a color"), "{error}");
}

#[test]
fn accepts_small_and_capital_hex_digits() {
    for color in ["#a1b2c3", "#A1B2C3"] {
        let settings = parse(&VALID.replace("#1e222a", color)).unwrap();

        assert_eq!(settings.colors.background, 0xa1b2c3, "{color}");
    }
}

#[test]
fn missing_value_comes_from_the_defaults() {
    let settings = parse("[font]\nsize = 30").unwrap();

    let defaults = parse("").unwrap();
    assert_eq!(settings.font.size, 30.0);
    assert_eq!(settings.font.family, defaults.font.family);
    assert_eq!(settings.colors, defaults.colors);
}

#[test]
fn wrong_value_next_to_defaults_is_named() {
    let error = parse("[font]\nsize = \"big\"").unwrap_err();

    assert!(error.contains("expected f32"), "{error}");
    assert!(error.contains("line 2, column 8"), "{error}");
}

#[test]
fn every_key_in_the_list_is_read() {
    let list = r#"["ctrl-plus", "ctrl-equal", "ctrl-numpad_plus", "ctrl-numpad_minus"]"#;

    let settings = parse(&VALID.replace("[\"ctrl-plus\"]", list)).unwrap();

    let keys: Vec<_> = settings
        .shortcuts
        .font_larger
        .iter()
        .map(|shortcut| (shortcut.control, shortcut.key.as_str()))
        .collect();
    assert_eq!(
        keys,
        [(true, "+"), (true, "="), (true, "add"), (true, "subtract")]
    );
}

#[test]
fn unknown_key_in_the_list_is_named() {
    let list = r#"["ctrl-plus", "ctrl-equals"]"#;

    let error = parse(&VALID.replace("[\"ctrl-plus\"]", list)).unwrap_err();

    assert!(error.contains("unknown key name `equals`"), "{error}");
}

#[test]
fn unknown_key_name_is_named() {
    let error = parse(&VALID.replace("ctrl-plus", "ctrl-pluss")).unwrap_err();

    assert!(error.contains("unknown key name `pluss`"), "{error}");
}

#[test]
fn key_name_that_is_never_pressed_is_unknown() {
    for key in ["A", "é"] {
        let error = parse(&VALID.replace("ctrl-plus", &format!("ctrl-{key}"))).unwrap_err();

        assert!(
            error.contains(&format!("unknown key name `{key}`")),
            "{error}"
        );
    }
}

#[test]
fn shift_with_a_symbol_is_refused() {
    let error = parse(&VALID.replace("ctrl-plus", "ctrl-shift-plus")).unwrap_err();

    assert!(error.contains("`shift` only works with"), "{error}");
}

#[test]
fn missing_named_file_is_an_error() {
    let missing = Path::new("/missing/config.toml");

    let error = load(Some(missing), missing).unwrap_err();

    assert!(error.contains("/missing/config.toml"), "{error}");
}

#[test]
fn scrolling_without_time_is_named() {
    let error =
        parse(&VALID.replace("scroll_milliseconds = 50", "scroll_milliseconds = 0")).unwrap_err();

    assert!(error.contains("expected a nonzero u64"), "{error}");
}

#[test]
fn no_settings_file_gives_the_defaults() {
    let settings = load(None, Path::new("/missing/config.toml")).unwrap();

    assert_eq!(settings.font, parse("").unwrap().font);
}

#[test]
fn unknown_name_is_named() {
    for (text, name) in [
        ("[font]\nsizee = 30", "sizee"),
        ("[fnot]\nsize = 30", "fnot"),
    ] {
        let error = parse(text).unwrap_err();

        assert!(
            error.contains(&format!("unknown field `{name}`")),
            "{error}"
        );
    }
}

#[test]
fn font_without_size_is_refused() {
    for size in ["0", "-3"] {
        let error = parse(&format!("[font]\nsize = {size}")).unwrap_err();

        assert!(error.contains("is not larger than 0"), "{error}");
    }
}

#[test]
fn monospace_is_an_installed_font_with_a_fixed_width() {
    let family = installed_font("monospace").unwrap();

    let fixed_width = fontconfig("fc-list", &[":spacing=mono", "--format=%{family[0]}\n"]).unwrap();
    assert!(fixed_width.lines().any(|name| name == family), "{family}");
}

#[test]
fn unknown_font_is_an_error_that_names_it() {
    let error = installed_font("No Such Font").unwrap_err();

    assert_eq!(error, "font `No Such Font` is not installed");
}

#[test]
fn font_is_found_by_each_of_its_names() {
    let installed = "DejaVu Sans Mono\nJetBrainsMono Nerd Font,JetBrainsMono NF\n";

    for name in ["JetBrainsMono Nerd Font", "JetBrainsMono NF"] {
        let family = family_with_name(installed, name);
        assert_eq!(family, Some("JetBrainsMono Nerd Font"), "{name}");
    }
}

#[test]
fn every_setting_is_on_the_page() {
    let page = include_str!("../../../docs/settings.md");
    for (part, settings) in DeTable::parse(DEFAULTS).unwrap().into_inner() {
        let heading = format!("\n## `[{}]`\n", part.get_ref());
        let section = page
            .split_once(&heading)
            .and_then(|(_, rest)| rest.split("\n## ").next())
            .unwrap_or_default();
        for name in settings.get_ref().as_table().unwrap().keys() {
            let row = format!("\n| `{}` |", name.get_ref());
            assert!(section.contains(&row), "{heading} lacks {row}");
        }
    }
}
