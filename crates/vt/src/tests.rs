use std::{
    fs,
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
        mpsc::{Receiver, channel},
    },
    thread::{self, Scope, ScopedJoinHandle},
    time::Duration,
};

use libghostty_vt::fmt::Formatter;

use super::*;

const THEME: Theme = Theme {
    foreground: 0xd8dee9,
    background: 0x1e222a,
    palette: [
        0x3b4252, 0xbf616a, 0xa3be8c, 0xebcb8b, 0x81a1c1, 0xb48ead, 0x88c0d0, 0xe5e9f0, 0x4c566a,
        0xd06f79, 0xb1d196, 0xf0d399, 0x8cafd2, 0xc895bf, 0x93ccdc, 0xeceff4,
    ],
    cursor_color: 0xffcc00,
    cursor_shape: CursorShape::Bar,
    cursor_blink: false,
    selection: 0x434c5e,
    selection_text: 0xfafafa,
    search_match: 0x00ff00,
    current_match: 0x0000ff,
};

const SCROLLBACK: Scrollback = Scrollback {
    lines: 100,
    bottom_on_typing: true,
    bottom_on_output: false,
    wheel_as_arrows: true,
};

const WAIT: Duration = Duration::from_secs(60);

#[test]
fn escape_codes_are_applied() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.write(b"\x1b[31mred\x1b[0m text\x1b[3;5Hmoved");

    assert_eq!(screen(&vt), "red text\n\n    moved");
}

#[test]
fn lines_follow_the_width() {
    let mut vt = Vt::new(
        3,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"0123456789");

    vt.resize(3, 5).unwrap();
    assert_eq!(screen(&vt), "01234\n56789");

    vt.resize(3, 10).unwrap();
    assert_eq!(screen(&vt), "0123456789");
}

#[test]
fn cursor_position_is_answered() {
    let (sender, replies) = channel();
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        sender,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.write(b"\x1b[2;5H\x1b[6n");

    assert_eq!(replies.try_recv().unwrap(), b"\x1b[2;5R");
}

#[test]
fn frame_keeps_what_was_captured() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[1;38;2;255;0;0mR\x1b[0mn");

    let frame = frame(&mut vt);
    vt.write(b"\x1b[Hnew text");

    let red = Cell {
        text: "R".into(),
        foreground: 0xff0000,
        background: THEME.background,
        bold: true,
        italic: false,
        faint: false,
        hidden: false,
        struck_through: false,
        underline: None,
    };
    let normal = Cell {
        text: "n".into(),
        foreground: THEME.foreground,
        bold: false,
        ..red.clone()
    };
    assert_eq!(frame.rows[0][..2], [red, normal]);
    assert_eq!((frame.rows.len(), frame.rows[0].len()), (3, 20));
    assert_eq!(
        frame.cursor,
        Some(Cursor {
            row: 0,
            column: 2,
            character_column: 2,
            character_width: 1,
            shape: CursorShape::Bar,
            color: 0xffcc00,
            blinking: false,
        })
    );
}

#[test]
fn every_style_is_in_the_frame() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[1mb\x1b[0;3mi\x1b[0;2mf\x1b[0;8mh\x1b[0;9ms\x1b[0mn");

    let frame = frame(&mut vt);

    let styles: Vec<_> = frame.rows[0][..6]
        .iter()
        .map(|cell| {
            [
                cell.bold,
                cell.italic,
                cell.faint,
                cell.hidden,
                cell.struck_through,
            ]
        })
        .collect();
    assert_eq!(
        styles,
        [
            [true, false, false, false, false],
            [false, true, false, false, false],
            [false, false, true, false, false],
            [false, false, false, true, false],
            [false, false, false, false, true],
            [false, false, false, false, false],
        ]
    );
}

#[test]
fn every_underline_shape_is_in_the_frame() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[4ms\x1b[4:2md\x1b[4:3mc\x1b[4:4mo\x1b[4:5ma\x1b[24mn");

    let frame = frame(&mut vt);

    let shapes: Vec<_> = frame.rows[0][..6]
        .iter()
        .map(|cell| cell.underline.map(|underline| underline.shape))
        .collect();
    assert_eq!(
        shapes,
        [
            Some(UnderlineShape::Straight),
            Some(UnderlineShape::Double),
            Some(UnderlineShape::Curly),
            Some(UnderlineShape::Dotted),
            Some(UnderlineShape::Dashed),
            None,
        ]
    );
}

#[test]
fn underline_has_its_own_color() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[4mt\x1b[58:2::255:0:0mr\x1b[58:5:1mp\x1b[59mt");

    let frame = frame(&mut vt);

    let colors: Vec<_> = frame.rows[0][..4]
        .iter()
        .map(|cell| cell.underline.unwrap().color)
        .collect();
    assert_eq!(colors, [None, Some(0xff0000), Some(0xbf616a), None]);
}

#[test]
fn program_changes_the_cursor() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let shape = |vt: &mut Vt| frame(vt).cursor.map(|cursor| cursor.shape);

    vt.write(b"\x1b[2 q");
    assert_eq!(shape(&mut vt), Some(CursorShape::Block));
    vt.write(b"\x1b[0 q");
    assert_eq!(shape(&mut vt), Some(CursorShape::Bar));
    vt.write(b"\x1b[?25l");
    assert_eq!(shape(&mut vt), None);
}

#[test]
fn program_switches_blinking_on_and_off() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let blinking = |vt: &mut Vt| frame(vt).cursor.map(|cursor| cursor.blinking);

    for (output, expected) in [
        ("\x1b[?12h", true),
        ("\x1b[?12l", false),
        ("\x1b[1 q", true),
        ("\x1b[2 q", false),
        ("\x1b[5 q", true),
        ("\x1b[0 q", false),
    ] {
        vt.write(output.as_bytes());
        assert_eq!(blinking(&mut vt), Some(expected), "{output:?}");
    }
}

#[test]
fn basic_colors_come_from_the_theme() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[31mr\x1b[91mR");

    let frame = frame(&mut vt);

    assert_eq!(frame.rows[0][0].foreground, 0xbf616a);
    assert_eq!(frame.rows[0][1].foreground, 0xd06f79);
}

#[test]
fn inverse_swaps_colors() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[7mx");

    let frame = frame(&mut vt);

    let cell = &frame.rows[0][0];
    assert_eq!(cell.foreground, THEME.background);
    assert_eq!(cell.background, THEME.foreground);
}

#[test]
fn waiting_thread_gets_its_turn() {
    let shared = SharedVt::new(
        Vt::new(
            24,
            80,
            THEME,
            SCROLLBACK,
            channel().0,
            no_clipboard(),
            no_alerts(),
        )
        .unwrap(),
    );

    // More than once, as an ordinary unlock is fair now and then by chance.
    let waits: Vec<usize> = (0..100).map(|_| chunks_before_turn(&shared)).collect();

    // The one chunk is the one that is being written while we stand in line.
    assert!(waits.iter().all(|&chunks| chunks <= 1), "{waits:?}");
}

fn chunks_before_turn(shared: &SharedVt) -> usize {
    let written = AtomicUsize::new(0);
    let done = AtomicBool::new(false);

    thread::scope(|scope| {
        let vt = shared.lock();
        spawn_in_line(scope, || {
            while !done.load(SeqCst) {
                shared.write(b"some output\r\n");
                written.fetch_add(1, SeqCst);
            }
        });
        let waiter = spawn_in_line(scope, || {
            let _vt = shared.lock();
            done.store(true, SeqCst);
            written.load(SeqCst)
        });
        drop(vt);
        waiter.join().unwrap()
    })
}

/// Returns when the thread sleeps, which here means that it stands in line for the lock.
fn spawn_in_line<'scope, T: Send + 'scope>(
    scope: &'scope Scope<'scope, '_>,
    run: impl FnOnce() -> T + Send + 'scope,
) -> ScopedJoinHandle<'scope, T> {
    let (sender, receiver) = channel();
    let handle = scope.spawn(move || {
        sender.send(fs::read_link("/proc/thread-self")).unwrap();
        run()
    });
    let stat = Path::new("/proc")
        .join(receiver.recv().unwrap().unwrap())
        .join("stat");
    while !fs::read_to_string(&stat).unwrap().contains(") S ") {
        thread::yield_now();
    }
    handle
}

#[test]
fn keys_become_bytes() {
    let vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let key = |key: &str| KeyPress {
        key: key.into(),
        ..KeyPress::default()
    };
    let text = |name: &str, text: &str| KeyPress {
        text: Some(text.into()),
        ..key(name)
    };
    let control = |name: &str| KeyPress {
        control: true,
        ..key(name)
    };

    assert_eq!(encode(&vt, &text("a", "a")), b"a");
    assert_eq!(
        encode(
            &vt,
            &KeyPress {
                shift: true,
                ..text("a", "A")
            }
        ),
        b"A"
    );
    assert_eq!(encode(&vt, &text("space", " ")), b" ");
    assert_eq!(encode(&vt, &text("é", "é")), "é".as_bytes());
    assert_eq!(encode(&vt, &key("enter")), b"\r");
    assert_eq!(encode(&vt, &key("backspace")), b"\x7f");
    assert_eq!(encode(&vt, &key("tab")), b"\t");
    assert_eq!(encode(&vt, &key("escape")), b"\x1b");
    assert_eq!(encode(&vt, &key("delete")), b"\x1b[3~");
    assert_eq!(encode(&vt, &key("f5")), b"\x1b[15~");
    assert_eq!(encode(&vt, &control("c")), b"\x03");
    assert_eq!(encode(&vt, &control("space")), b"\0");
    assert_eq!(encode(&vt, &control("right")), b"\x1b[1;5C");
    assert_eq!(
        encode(
            &vt,
            &KeyPress {
                alt: true,
                ..text("f", "f")
            }
        ),
        b"\x1bf"
    );
}

#[test]
#[expect(clippy::too_many_lines, reason = "#162")]
fn modified_keys_are_plain_until_the_program_asks_for_more() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    // Each key with its plain code for shift, ctrl, alt and their combinations.
    let plain = [
        (
            "enter",
            ["\r", "\r", "\r", "\x1b\r", "\x1b\r", "\x1b\r", "\x1b\r"],
        ),
        (
            "tab",
            [
                "\x1b[Z", "\t", "\x1b[Z", "\x1b\t", "\x1b\t", "\x1b\t", "\x1b\t",
            ],
        ),
        (
            "backspace",
            [
                "\x7f", "\x08", "\x08", "\x1b\x7f", "\x1b\x7f", "\x1b\x08", "\x1b\x08",
            ],
        ),
        (
            "escape",
            [
                "\x1b", "\x1b", "\x1b", "\x1b\x1b", "\x1b\x1b", "\x1b\x1b", "\x1b\x1b",
            ],
        ),
    ];
    let press = |key: &str, modifiers: usize| KeyPress {
        key: key.into(),
        shift: modifiers & 1 != 0,
        control: modifiers & 2 != 0,
        alt: modifiers & 4 != 0,
        ..KeyPress::default()
    };

    for (key, codes) in plain {
        for (modifiers, code) in (1..).zip(codes) {
            assert_eq!(
                encode(&vt, &press(key, modifiers)),
                code.as_bytes(),
                "{key} {modifiers}"
            );
        }
    }

    let keys = [
        ("enter", 13),
        ("tab", 9),
        ("backspace", 127),
        ("escape", 27),
    ];
    let shift_control_alt = [(1, 2), (2, 5), (4, 3)];

    vt.write(b"\x1b[>4;2m");
    for (key, number) in keys {
        for (modifiers, sent) in shift_control_alt {
            let code = match (key, modifiers) {
                ("backspace", 2) => "\x08".into(),
                _ => format!("\x1b[27;{sent};{number}~"),
            };
            assert_eq!(
                encode(&vt, &press(key, modifiers)),
                code.as_bytes(),
                "modifyOtherKeys: {key} {modifiers}"
            );
        }
    }

    vt.write(b"\x1b[>4;0m\x1b[>1u");
    for (key, number) in keys {
        for (modifiers, sent) in shift_control_alt {
            assert_eq!(
                encode(&vt, &press(key, modifiers)),
                format!("\x1b[{number};{sent}u").as_bytes(),
                "kitty: {key} {modifiers}"
            );
        }
    }

    vt.write(b"\x1b[<u");
    assert_eq!(encode(&vt, &press("enter", 1)), b"\r");
}

#[test]
fn ctrl_i_and_ctrl_m_are_tab_and_enter_until_the_program_asks_for_more() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let control = |key: &str, shift, alt| KeyPress {
        key: key.into(),
        control: true,
        shift,
        alt,
        ..KeyPress::default()
    };
    // Ctrl alone, with shift and with alt.
    let keys = [(false, false, 5), (true, false, 6), (false, true, 7)];

    for (shift, alt, _) in keys {
        let escape = if alt { "\x1b" } else { "" };
        assert_eq!(
            encode(&vt, &control("i", shift, alt)),
            format!("{escape}\t").as_bytes()
        );
        assert_eq!(
            encode(&vt, &control("m", shift, alt)),
            format!("{escape}\r").as_bytes()
        );
    }

    vt.write(b"\x1b[>4;2m");
    for (shift, alt, sent) in keys {
        for (key, number) in [("i", 105), ("m", 109)] {
            assert_eq!(
                encode(&vt, &control(key, shift, alt)),
                format!("\x1b[27;{sent};{number}~").as_bytes()
            );
        }
    }

    vt.write(b"\x1b[>4;0m\x1b[>1u");
    for (shift, alt, sent) in keys {
        for (key, number) in [("i", 105), ("m", 109)] {
            assert_eq!(
                encode(&vt, &control(key, shift, alt)),
                format!("\x1b[{number};{sent}u").as_bytes()
            );
        }
    }
}

#[test]
fn arrows_follow_the_mode_of_the_program() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let up = KeyPress {
        key: "up".into(),
        ..KeyPress::default()
    };

    assert_eq!(encode(&vt, &up), b"\x1b[A");
    vt.write(b"\x1b[?1h");
    assert_eq!(encode(&vt, &up), b"\x1bOA");
}

#[test]
fn busy_program_is_not_captured() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.write(b"old\x1b[?2026h\x1b[Hhalf");
    let busy = capture(&mut vt, WAIT).unwrap();
    assert_eq!(first_row(&busy.frame), "old");
    assert!(busy.busy.is_some_and(|left| left <= WAIT));

    vt.write(b" done\x1b[?2026l");
    let complete = capture(&mut vt, WAIT).unwrap();
    assert_eq!(first_row(&complete.frame), "half done");
    assert_eq!(complete.busy, None);
}

#[test]
fn busy_program_is_captured_after_the_wait() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let wait = Duration::from_millis(20);

    vt.write(b"\x1b[?2026hhalf");
    thread::sleep(wait * 2);

    let late = capture(&mut vt, wait).unwrap();
    assert_eq!(first_row(&late.frame), "half");
    assert_eq!(late.busy, None);
}

#[test]
fn next_busy_time_starts_again() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let wait = Duration::from_millis(200);

    vt.write(b"\x1b[?2026h");
    thread::sleep(wait);
    vt.write(b"\x1b[?2026l\x1b[?2026h");

    assert!(capture(&mut vt, wait).unwrap().busy.is_some());
}

#[test]
fn finished_frame_is_captured_when_the_next_one_has_started() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.write(b"\x1b[?2026h1\x1b[?2026l\x1b[?2026h\x1b[H2");

    assert_eq!(first_row(&capture(&mut vt, WAIT).unwrap().frame), "1");
}

#[test]
fn scrolled_frame_stays_when_output_arrives() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"1\r\n2\r\n3\r\n4\r\n5");

    Keyboard::new()
        .unwrap()
        .scroll(&mut vt, Scroll::Wheel(-2))
        .unwrap();
    assert_eq!(first_row(&frame(&mut vt)), "1");

    vt.write(b"\r\n6");
    assert_eq!(first_row(&frame(&mut vt)), "1");
}

#[test]
fn top_without_history_follows_new_output() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"1");

    Keyboard::new()
        .unwrap()
        .scroll(&mut vt, Scroll::Top)
        .unwrap();
    vt.write(b"\r\n2\r\n3\r\n4");

    assert_eq!(first_row(&frame(&mut vt)), "2");
}

#[test]
fn broken_line_is_copied_as_one_line() {
    let mut vt = Vt::new(
        4,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let line = "a line that the window breaks";
    vt.write(line.as_bytes());
    let mut selector = Selector::new(" ").unwrap();
    let pointer = |row, column, across| Pointer {
        row,
        column,
        across,
        y: 40.,
        window_height: 80.,
    };

    let at = pointer(0, 0, 0.);
    selector
        .select(&vt, Select::Press { at, clicks: 1 })
        .unwrap();
    selector
        .select(&vt, Select::Drag(pointer(2, 9, 1.)))
        .unwrap();

    assert_eq!(vt.selected_text().unwrap().unwrap(), line);
}

#[test]
fn empty_line_has_no_text_to_copy() {
    let vt = Vt::new(
        4,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let mut selector = Selector::new(" ").unwrap();
    let at = Pointer {
        row: 0,
        column: 0,
        across: 0.,
        y: 40.,
        window_height: 80.,
    };

    selector
        .select(&vt, Select::Press { at, clicks: 3 })
        .unwrap();

    assert_eq!(vt.selected_text().unwrap(), None);
}

#[test]
fn selected_text_has_its_own_color() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"a\x1b[7mb\x1b[0m");

    select(&vt, 3, 0, 0);

    let colors: Vec<_> = frame(&mut vt).rows[0][..2]
        .iter()
        .map(|cell| (cell.foreground, cell.background))
        .collect();
    assert_eq!(colors, [(THEME.selection_text, THEME.selection); 2]);
}

#[test]
fn selected_faint_text_is_not_faint() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[2ma");
    assert!(frame(&mut vt).rows[0][0].faint);

    select(&vt, 3, 0, 0);

    assert!(!frame(&mut vt).rows[0][0].faint);
}

#[test]
fn wide_character_is_selected_completely() {
    let mut vt = Vt::new(
        3,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write("a中b".as_bytes());

    select(&vt, 1, 0, 1);
    assert_eq!(selected_columns(&mut vt), [0, 1, 2]);

    select(&vt, 1, 2, 3);
    assert_eq!(selected_columns(&mut vt), [1, 2, 3]);
}

#[test]
fn block_cursor_covers_a_wide_character() {
    let mut vt = Vt::new(
        3,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write("\x1b[2 qa中".as_bytes());
    let cursor = |vt: &mut Vt| {
        let cursor = frame(vt).cursor.unwrap();
        (cursor.character_column, cursor.character_width)
    };

    for column in [b"\x1b[2G", b"\x1b[3G"] {
        vt.write(column);
        assert_eq!(cursor(&mut vt), (1, 2));
    }
}

#[test]
fn triple_click_stops_at_the_end_of_the_text() {
    let mut vt = Vt::new(
        3,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"  hello");

    let mut selector = select(&vt, 3, 3, 3);
    assert_eq!(selected_columns(&mut vt), [0, 1, 2, 3, 4, 5, 6]);

    selector.select(&vt, Select::Drag(pointer(4, 0.9))).unwrap();
    assert_eq!(selected_columns(&mut vt), [0, 1, 2, 3, 4, 5, 6]);
    assert_eq!(vt.selected_text().unwrap().unwrap(), "  hello");
}

#[test]
fn triple_click_on_an_empty_row_selects_nothing() {
    let mut vt = Vt::new(
        3,
        10,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    select(&vt, 3, 0, 0);

    assert_eq!(selected_columns(&mut vt), [0; 0]);
}

#[test]
fn paste_is_marked_when_the_program_asks() {
    let (sender, replies) = channel();
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        sender,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.paste("ls").unwrap();
    assert_eq!(replies.try_iter().collect::<Vec<_>>().concat(), b"ls");

    vt.write(b"\x1b[?2004h");
    vt.paste("ls").unwrap();
    assert_eq!(
        replies.try_iter().collect::<Vec<_>>().concat(),
        b"\x1b[200~ls\x1b[201~"
    );
}

#[test]
fn click_becomes_bytes_when_the_program_asks() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    let mut mouse = Mouse::new().unwrap();
    let mut click = MouseEvent {
        action: MouseAction::Press,
        button: MouseButton::Left,
        row: 1,
        column: 4,
        control: false,
        alt: false,
        shift: false,
    };
    assert!(!vt.program_takes_mouse().unwrap());
    assert_eq!(mouse.encode(&vt, &click).unwrap(), b"");

    vt.write(b"\x1b[?1000h\x1b[?1006h");

    assert!(vt.program_takes_mouse().unwrap());
    assert_eq!(mouse.encode(&vt, &click).unwrap(), b"\x1b[<0;5;2M");
    click.action = MouseAction::Release;
    assert_eq!(mouse.encode(&vt, &click).unwrap(), b"\x1b[<0;5;2m");
}

#[test]
fn mouse_is_free_after_the_program_stops_asking() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();

    vt.write(b"\x1b[?1002h\x1b[?1003h\x1b[?1003l");

    assert!(!vt.program_takes_mouse().unwrap());
}

#[test]
fn focus_becomes_bytes_when_the_program_asks() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    assert_eq!(vt.focus(false).unwrap(), b"");

    vt.write(b"\x1b[?1004h");
    assert_eq!(vt.focus(false).unwrap(), b"\x1b[O");
    assert_eq!(vt.focus(true).unwrap(), b"\x1b[I");

    vt.write(b"\x1b[?1004l");
    assert_eq!(vt.focus(true).unwrap(), b"");
}

#[test]
fn title_from_a_program_is_passed_on() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    assert_eq!(vt.title().unwrap(), None);

    vt.write(b"\x1b]2;nvim\x07");

    assert_eq!(vt.title().unwrap(), Some("nvim".into()));
}

#[test]
fn program_writes_the_clipboard_when_allowed() {
    let (mut vt, _, requests) = with_clipboard(true, false);

    vt.write(b"\x1b]52;c;aGVsbG8=\x07\x1b]52;p;aGk=\x07");

    assert!(matches!(
        requests.try_recv().unwrap(),
        ClipboardRequest::Write { primary: false, text } if text == "hello"
    ));
    assert!(matches!(
        requests.try_recv().unwrap(),
        ClipboardRequest::Write { primary: true, text } if text == "hi"
    ));
}

#[test]
fn program_gets_nothing_that_is_not_allowed() {
    let (mut vt, replies, requests) = with_clipboard(false, false);

    vt.write(b"\x1b]52;c;aGVsbG8=\x07\x1b]52;c;?\x07");

    assert!(requests.is_empty());
    assert!(replies.try_recv().is_err());
}

#[test]
fn program_reads_the_clipboard_when_allowed() {
    let (mut vt, replies, requests) = with_clipboard(false, true);

    vt.write(b"\x1b]52;c;aGVsbG8=\x07\x1b]52;c;?\x07");

    let Ok(ClipboardRequest::Read(question)) = requests.try_recv() else {
        panic!("no question");
    };
    assert!(!question.primary);
    assert_eq!(question.answer("hello"), b"\x1b]52;c;aGVsbG8=\x07");
    assert!(replies.try_recv().is_err());
    assert!(requests.is_empty());
}

#[test]
fn kitty_clipboard_read_is_not_supported() {
    let (mut vt, replies, requests) = with_clipboard(false, true);

    vt.write(b"\x1b]5522;type=read;dGV4dC9wbGFpbg==\x1b\\");

    let reply = replies.try_recv().unwrap();
    assert_eq!(reply, b"\x1b]5522;type=read:status=ENOSYS\x1b\\");
    assert!(requests.is_empty());
}

#[test]
fn paste_sends_the_text_when_the_program_asks_for_events() {
    let (mut vt, replies, _requests) = with_clipboard(false, true);

    vt.write(b"\x1b[?5522h");
    vt.paste("ls").unwrap();

    assert_eq!(replies.try_iter().collect::<Vec<_>>().concat(), b"ls");
}

#[test]
fn bell_is_passed_on() {
    let (mut vt, alerts) = with_alerts();

    vt.write(b"\x07");

    assert_eq!(alerts.try_recv(), Ok(Alert::Bell));
}

#[test]
fn notification_of_a_program_is_passed_on() {
    let (mut vt, alerts) = with_alerts();

    vt.write(b"\x1b]9;done\x07\x1b]777;notify;build;failed\x1b\\");

    let notification = |title: &str, body: &str| Alert::Notification {
        title: title.into(),
        body: body.into(),
    };
    assert_eq!(alerts.try_recv(), Ok(notification("", "done")));
    assert_eq!(alerts.try_recv(), Ok(notification("build", "failed")));
    assert!(alerts.is_empty());
}

fn no_alerts() -> async_channel::Sender<Alert> {
    async_channel::unbounded().0
}

fn with_alerts() -> (Vt, async_channel::Receiver<Alert>) {
    let (sender, alerts) = async_channel::unbounded();
    let vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        sender,
    )
    .unwrap();
    (vt, alerts)
}

fn no_clipboard() -> Clipboard {
    Clipboard {
        programs_write: false,
        programs_read: false,
        requests: async_channel::unbounded().0,
    }
}

fn with_clipboard(
    programs_write: bool,
    programs_read: bool,
) -> (
    Vt,
    Receiver<Vec<u8>>,
    async_channel::Receiver<ClipboardRequest>,
) {
    let (sender, replies) = channel();
    let (requests_sender, requests) = async_channel::unbounded();
    let clipboard = Clipboard {
        programs_write,
        programs_read,
        requests: requests_sender,
    };
    let vt = Vt::new(3, 20, THEME, SCROLLBACK, sender, clipboard, no_alerts()).unwrap();
    (vt, replies, requests)
}

fn frame(vt: &mut Vt) -> Frame {
    capture(vt, WAIT).unwrap().frame
}

fn pointer(column: u16, across: f32) -> Pointer {
    Pointer {
        row: 0,
        column,
        across,
        y: 10.,
        window_height: 80.,
    }
}

/// Selects in the first row, from the left of one column to the right of another.
fn select(vt: &Vt, clicks: usize, from: u16, to: u16) -> Selector {
    let mut selector = Selector::new(" ").unwrap();
    let at = pointer(from, 0.);
    selector.select(vt, Select::Press { at, clicks }).unwrap();
    if clicks == 1 {
        selector.select(vt, Select::Drag(pointer(to, 0.9))).unwrap();
    }
    selector
}

fn selected_columns(vt: &mut Vt) -> Vec<usize> {
    frame(vt).rows[0]
        .iter()
        .enumerate()
        .filter(|(_, cell)| cell.background == THEME.selection)
        .map(|(column, _)| column)
        .collect()
}

fn first_row(frame: &Frame) -> String {
    frame.rows[0]
        .iter()
        .map(|cell| cell.text.as_str())
        .collect()
}

fn encode(vt: &Vt, press: &KeyPress) -> Vec<u8> {
    Keyboard::new().unwrap().encode(vt, press).unwrap()
}

fn screen(vt: &Vt) -> String {
    let mut formatter = Formatter::new(&vt.terminal).unwrap();
    let mut buffer = vec![0; formatter.format_len().unwrap()];
    let length = formatter.format_buf(&mut buffer).unwrap();
    String::from_utf8(buffer[..length].to_vec()).unwrap()
}

#[test]
fn address_is_found_over_two_lines_without_the_dot() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"see https://example.com/page.");

    let link = vt.link_at(1, 2).unwrap().unwrap();

    assert_eq!(link.address, "https://example.com/page");
    let cells: Vec<_> = (4..20)
        .map(|column| (0, column))
        .chain((0..8).map(|column| (1, column)))
        .collect();
    assert_eq!(link.cells, cells);
}

#[test]
fn address_inside_an_address_is_one_link() {
    let mut vt = Vt::new(
        3,
        40,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"https://example.com/http://example.org");

    let link = vt.link_at(0, 30).unwrap().unwrap();

    assert_eq!(link.address, "https://example.com/http://example.org");
}

#[test]
fn matches_are_found_in_old_output() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"needle\r\n2\r\n3\r\n4\r\n5");

    vt.find(Find::Text("needle".into()), true, true).unwrap();
    vt.find(Find::Previous, true, true).unwrap();

    let frame = frame(&mut vt);
    assert_eq!(first_row(&frame).trim_end(), "needle");
    let matched = frame.rows[0]
        .iter()
        .filter(|cell| cell.background == THEME.current_match)
        .count();
    assert_eq!(matched, 6);
}

#[test]
fn match_is_readable_on_its_own_color() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"\x1b[48;2;0;255;0mneedle");

    vt.find(Find::Text("needle".into()), true, true).unwrap();

    let cell = &frame(&mut vt).rows[0][0];
    assert_eq!(cell.background, THEME.search_match);
    assert_eq!(cell.foreground, THEME.background);
}

#[test]
fn letter_with_a_loose_accent_is_found_with_exact_case() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write("A\u{301}a\u{301}".as_bytes());

    vt.find(Find::Text("a".into()), false, true).unwrap();

    let row = &frame(&mut vt).rows[0];
    assert_ne!(row[0].background, THEME.search_match);
    assert_eq!(row[1].background, THEME.search_match);
}

#[test]
fn current_match_has_its_own_color_that_moves_along() {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(b"hit\r\nhit");
    let colors = |vt: &mut Vt| {
        let rows = frame(vt).rows;
        [rows[0][0].background, rows[1][0].background]
    };

    vt.find(Find::Text("hit".into()), true, true).unwrap();
    vt.find(Find::Previous, true, true).unwrap();
    assert_eq!(colors(&mut vt), [THEME.search_match, THEME.current_match]);

    vt.find(Find::Previous, true, true).unwrap();
    assert_eq!(colors(&mut vt), [THEME.current_match, THEME.search_match]);
}

fn after_a_very_long_line(output: &str) -> Vt {
    let scrollback = Scrollback {
        lines: 20_000,
        ..SCROLLBACK
    };
    let mut vt = Vt::new(
        3,
        80,
        THEME,
        scrollback,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(output.as_bytes());
    vt
}

fn cells_read(vt: &Vt, row: u16, column: u16) -> Option<usize> {
    let top = vt.screen_row(0).unwrap().unwrap();
    let part = vt
        .part_around(&(top..top + 3), top + u32::from(row), column)
        .unwrap();
    part.map(|(part, _)| part.len())
}

#[test]
fn link_in_a_very_long_line_reads_only_a_small_part() {
    let words = "word ".repeat(200_000);
    let vt = after_a_very_long_line(&format!("{words}https://example.com/page end"));

    let link = vt.link_at(2, 5).unwrap().unwrap();

    assert_eq!(link.address, "https://example.com/page");
    assert_eq!(cells_read(&vt, 2, 5), Some(link.address.len()));
}

#[test]
fn very_long_line_without_spaces_is_not_read_as_an_address() {
    let vt = after_a_very_long_line(&"a".repeat(1_000_000));

    assert_eq!(cells_read(&vt, 1, 5), None);
    assert_eq!(vt.link_at(1, 5).unwrap(), None);
}

#[test]
fn very_long_marked_link_is_read_only_where_it_is_visible() {
    let text = "a".repeat(1_000_000);
    let vt = after_a_very_long_line(&format!("\x1b]8;;https://example.com\x1b\\{text}"));

    let link = vt.link_at(1, 5).unwrap().unwrap();

    assert_eq!(link.address, "https://example.com");
    assert_eq!(link.cells.len(), 3 * 80);
    assert_eq!(cells_read(&vt, 1, 5), Some(3 * 80));
}

fn searched(output: &str) -> Vt {
    let mut vt = Vt::new(
        3,
        20,
        THEME,
        SCROLLBACK,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap();
    vt.write(output.as_bytes());
    vt
}

// A letter per cell of the first rows: `m` marked, `c` the current match, `.` neither.
fn marks(vt: &mut Vt, rows: usize) -> Vec<String> {
    frame(vt).rows[..rows]
        .iter()
        .map(|row| {
            row[..6]
                .iter()
                .map(|cell| match cell.background {
                    color if color == THEME.search_match => 'm',
                    color if color == THEME.current_match => 'c',
                    _ => '.',
                })
                .collect()
        })
        .collect()
}

#[test]
fn letters_with_an_accent_are_found_in_either_case() {
    for (output, text) in [
        ("CAFÉ", "café"),
        ("café", "CAFÉ"),
        ("ΟΔΟΣ", "οδος"),
        ("МИР", "мир"),
    ] {
        let mut vt = searched(output);

        vt.find(Find::Text(text.into()), true, true).unwrap();

        let length = text.chars().count();
        let expected = "m".repeat(length) + &".".repeat(6 - length);
        assert_eq!(marks(&mut vt, 1), [expected], "{text} in {output}");
    }
}

#[test]
fn letters_with_an_accent_keep_their_case_when_it_counts() {
    let mut vt = searched("CAFÉ\r\ncafé");

    vt.find(Find::Text("café".into()), false, true).unwrap();

    assert_eq!(marks(&mut vt, 2), ["......", "mmmm.."]);
}

#[test]
fn letter_without_the_accent_does_not_find_the_one_with_it() {
    let mut vt = searched("café CAFÉ");

    vt.find(Find::Text("cafe".into()), true, true).unwrap();

    assert_eq!(
        frame(&mut vt).rows[0],
        frame(&mut searched("café CAFÉ")).rows[0]
    );
}

#[test]
fn search_steps_through_every_spelling_from_new_to_old() {
    let mut vt = searched("CAFÉ\r\ncafé\r\nCafÉ");
    vt.find(Find::Text("café".into()), true, true).unwrap();
    let mut step = |find| {
        vt.find(find, true, true).unwrap();
        marks(&mut vt, 3).join(" ")
    };

    let newest = "mmmm.. mmmm.. cccc..";
    let middle = "mmmm.. cccc.. mmmm..";
    let oldest = "cccc.. mmmm.. mmmm..";
    assert_eq!(step(Find::Previous), newest);
    assert_eq!(step(Find::Previous), middle);
    assert_eq!(step(Find::Previous), oldest);
    assert_eq!(step(Find::Previous), newest);
    assert_eq!(step(Find::Next), oldest);
    assert_eq!(step(Find::Next), middle);
}

#[test]
fn spelling_that_is_printed_during_the_search_is_found() {
    let mut vt = searched("café\r\n");
    vt.find(Find::Text("café".into()), true, true).unwrap();
    assert_eq!(marks(&mut vt, 2), ["mmmm..", "......"]);

    vt.write("CAFÉ".as_bytes());

    assert_eq!(marks(&mut vt, 2), ["mmmm..", "mmmm.."]);
}

#[test]
fn other_spelling_in_old_output_is_scrolled_to() {
    let mut vt = searched("CAFÉ\r\n2\r\n3\r\n4\r\n5");
    vt.find(Find::Text("café".into()), true, true).unwrap();

    vt.find(Find::Previous, true, true).unwrap();

    assert_eq!(marks(&mut vt, 1), ["cccc.."]);
}

fn keeping(lines: usize, columns: u16) -> Vt {
    let scrollback = Scrollback {
        lines,
        ..SCROLLBACK
    };
    Vt::new(
        30,
        columns,
        THEME,
        scrollback,
        channel().0,
        no_clipboard(),
        no_alerts(),
    )
    .unwrap()
}

fn history(vt: &Vt) -> usize {
    vt.terminal.scrollback_rows().unwrap()
}

#[test]
fn no_lines_keep_no_history() {
    let mut vt = keeping(0, 100);

    vt.write("line\r\n".repeat(30_000).as_bytes());
    assert_eq!(history(&vt), 0);

    vt.resize(10, 40).unwrap();
    assert_eq!(history(&vt), 0);
}

#[test]
fn at_least_the_asked_lines_are_kept() {
    for columns in [10, 100, 500] {
        for lines in [1, 1000, 10_000] {
            let mut vt = keeping(lines, columns);

            vt.write("line\r\n".repeat(30_000).as_bytes());

            let kept = history(&vt);
            let a_little_more = 65_536 / usize::from(columns);
            assert!(
                (lines..=lines + a_little_more).contains(&kept),
                "{kept} lines kept of {lines} at {columns} columns"
            );
        }
    }
}

#[test]
fn at_least_the_asked_lines_are_kept_after_a_change_of_width() {
    for (before, after) in [(100, 10), (10, 100)] {
        let mut vt = keeping(10_000, before);
        vt.write("line\r\n".repeat(30_000).as_bytes());

        vt.resize(30, after).unwrap();
        assert!(history(&vt) >= 10_000, "{} after the resize", history(&vt));

        vt.write("line\r\n".repeat(30_000).as_bytes());
        let kept = history(&vt);
        assert!(
            (10_000..=10_000 + 65_536 / usize::from(after)).contains(&kept),
            "{kept} lines kept after going from {before} to {after} columns"
        );
    }
}
