use std::{
    cell::{Cell, RefCell},
    rc::Rc,
    sync::mpsc,
    time::Duration,
};

use gpui::{Modifiers, TestAppContext, VisualTestContext, WindowHandle};

use super::*;

#[test]
fn exit_closes_the_window() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let (exit_sender, exit) = async_channel::bounded(1);
    window
        .update(&mut cx, |_, window, cx| close_when_told(exit, window, cx))
        .unwrap();

    exit_sender.try_send(()).unwrap();
    cx.run_until_parked();

    assert!(cx.windows().is_empty());
}

#[test]
fn output_after_the_window_closed_is_ignored() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let (redraw_sender, redraw) = async_channel::bounded(1);
    window
        .update(&mut cx, |_, window, cx| {
            redraw_when_told(redraw, window, cx);
            window.remove_window();
        })
        .unwrap();

    redraw_sender.try_send(()).unwrap();
    cx.run_until_parked();
}

#[test]
fn title_follows_the_program_while_the_terminal_is_not_drawn() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let _view = window.root(&mut cx).unwrap();
    let (redraw_sender, redraw) = async_channel::bounded(1);
    window
        .update(&mut cx, |view, window, cx| {
            view.session = Some(Session {
                title: Box::new(|| Some("nvim".into())),
                ..session()
            });
            redraw_when_told(redraw, window, cx);
            window.replace_root(cx, |_, _| gpui::Empty);
        })
        .unwrap();

    redraw_sender.try_send(()).unwrap();
    cx.run_until_parked();

    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    assert_eq!(cx.window_title(), Some("nvim".into()));
}

#[test]
fn exit_after_the_window_closed_is_ignored() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let (exit_sender, exit) = async_channel::bounded(1);
    window
        .update(&mut cx, |_, window, cx| {
            close_when_told(exit, window, cx);
            window.remove_window();
        })
        .unwrap();

    exit_sender.try_send(()).unwrap();
    cx.run_until_parked();
}

#[test]
fn busy_program_is_looked_at_again_after_the_wait() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let captures = Rc::new(Cell::new(0));
    let session = Session {
        capture: Box::new({
            let captures = captures.clone();
            move || {
                captures.set(captures.get() + 1);
                Capture {
                    busy: (captures.get() == 1).then_some(Duration::from_secs(1)),
                    ..empty_capture()
                }
            }
        }),
        ..session()
    };
    window
        .update(&mut cx, |view, _, cx| {
            view.session = Some(session);
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(captures.get(), 1);

    cx.executor().advance_clock(Duration::from_secs(1));
    cx.run_until_parked();

    assert_eq!(captures.get(), 2);
}

#[test]
fn font_does_not_shrink_to_nothing() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);

    window
        .update(&mut cx, |view, window, cx| {
            let press = KeyDownEvent {
                keystroke: gpui::Keystroke::parse("ctrl--").unwrap(),
                is_held: false,
                prefer_character_input: false,
            };
            view.key_down(&press, window, cx);
            assert_eq!(view.text.font_size, px(14.));
        })
        .unwrap();
}

#[test]
fn mouse_does_not_reach_the_terminal_behind_the_paste_question() {
    let mut cx = TestAppContext::single();
    // The test platform has its own prompt, Linux draws it in the window.
    cx.update(|cx| {
        let style = question::Style {
            font: font("monospace"),
            font_size: px(14.),
            foreground: 0xffffff,
            background: 0,
            selection: 0x444444,
            ctrl_bracket_is_escape: false,
        };
        question::use_our_own(style, cx);
    });
    let window = open_window(&mut cx);
    let reached = Rc::new(Cell::new(0));
    let count = || {
        let reached = reached.clone();
        move || reached.set(reached.get() + 1)
    };
    let (selected, scrolled, typed) = (count(), count(), count());
    window
        .update(&mut cx, |view, window, cx| {
            view.size = Some(GridSize {
                rows: 24,
                columns: 80,
            });
            view.session = Some(Session {
                select: Box::new(move |_| {
                    selected();
                    false
                }),
                scroll: Box::new(move |_| scrolled()),
                press_key: Box::new(move |_| typed()),
                paste_needs_confirmation: Box::new(|_| true),
                ..session()
            });
            cx.notify();
            view.paste(Some(ClipboardItem::new_string("a\nb".into())), window, cx);
            assert!(window.has_active_prompt());
        })
        .unwrap();
    cx.run_until_parked();

    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    let position = point(px(5.), px(5.));
    cx.simulate_click(position, Modifiers::default());
    cx.simulate_event(ScrollEvent {
        position,
        delta: ScrollDelta::Lines(point(0., 3.)),
        ..Default::default()
    });
    cx.simulate_keystrokes("x");

    assert_eq!(reached.get(), 0);
}

#[test]
fn key_held_to_answer_the_paste_question_does_not_reach_the_shell() {
    for answer in ["enter", "escape", "ctrl-["] {
        let mut cx = TestAppContext::single();
        // The test platform has its own prompt, Linux draws it in the window.
        cx.update(|cx| {
            let style = question::Style {
                font: font("monospace"),
                font_size: px(14.),
                foreground: 0xffffff,
                background: 0,
                selection: 0x444444,
                ctrl_bracket_is_escape: true,
            };
            question::use_our_own(style, cx);
        });
        let window = open_window(&mut cx);
        let typed = Rc::new(Cell::new(0));
        window
            .update(&mut cx, |view, window, cx| {
                view.ctrl_bracket_is_escape = true;
                view.session = Some(Session {
                    press_key: Box::new({
                        let typed = typed.clone();
                        move |_| typed.set(typed.get() + 1)
                    }),
                    paste_needs_confirmation: Box::new(|_| true),
                    ..session()
                });
                view.focus.focus(window, cx);
                view.paste(Some(ClipboardItem::new_string("a\nb".into())), window, cx);
            })
            .unwrap();
        cx.run_until_parked();
        let mut cx = VisualTestContext::from_window(window.into(), &cx);
        let key = |is_held| KeyDownEvent {
            keystroke: gpui::Keystroke::parse(answer).unwrap(),
            is_held,
            prefer_character_input: false,
        };

        cx.simulate_event(key(false));
        cx.simulate_event(key(true));
        assert!(!cx.update(|window, _| window.has_active_prompt()));
        assert_eq!(typed.get(), 0, "{answer}");

        cx.simulate_event(key(false));
        cx.simulate_event(key(true));
        assert_eq!(typed.get(), 2, "{answer}");
    }
}

#[test]
fn every_key_in_the_list_works() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);

    window
        .update(&mut cx, |view, window, cx| {
            view.shortcuts.font_larger = ["+", "=", "add"].map(shortcut).into();
            for key in ["ctrl-+", "ctrl-=", "ctrl-add"] {
                view.text.font_size = px(14.);
                let press = KeyDownEvent {
                    keystroke: gpui::Keystroke::parse(key).unwrap(),
                    is_held: false,
                    prefer_character_input: false,
                };
                view.key_down(&press, window, cx);
                assert_eq!(view.text.font_size, px(28.), "{key}");
            }
        })
        .unwrap();
}

#[test]
fn one_notch_of_the_wheel_is_one_event_for_the_program() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let events = Rc::new(Cell::new(0));
    let session = Session {
        program_takes_mouse: Box::new(|| true),
        mouse: Box::new({
            let events = events.clone();
            move |_| events.set(events.get() + 1)
        }),
        ..session()
    };

    window
        .update(&mut cx, |view, window, cx| {
            view.size = Some(GridSize {
                rows: 24,
                columns: 80,
            });
            view.session = Some(session);
            let notch = ScrollEvent {
                delta: ScrollDelta::Lines(point(0., LINES_PER_NOTCH)),
                ..Default::default()
            };
            view.wheel(&notch, window, cx);
        })
        .unwrap();

    assert_eq!(events.get(), 1);
}

#[test]
fn hollow_cursor_covers_a_wide_character() {
    for shape in [CursorShape::Block, CursorShape::Bar, CursorShape::Underline] {
        for column in ["\x1b[2G", "\x1b[3G"] {
            let cursor = cursor_after(shape, &format!("a中{column}"));
            let hollow = InactiveCursor::Hollow.apply(cursor).unwrap();
            assert_eq!(cursor_columns(&hollow), 1..3, "{shape:?}");
        }
    }
}

fn cursor_after(cursor_shape: CursorShape, output: &str) -> Option<Cursor> {
    let theme = vt::Theme {
        foreground: 0xffffff,
        background: 0,
        palette: [0; 16],
        cursor_color: 0xffffff,
        cursor_shape,
        cursor_blink: false,
        selection: 0x444444,
        selection_text: 0xffffff,
        search_match: 0x777777,
        current_match: 0x888888,
    };
    let scrollback = vt::Scrollback {
        lines: 0,
        bottom_on_typing: false,
        bottom_on_output: false,
        wheel_as_arrows: false,
    };
    let clipboard = vt::Clipboard {
        programs_write: false,
        programs_read: false,
        requests: async_channel::unbounded().0,
    };
    let mut vt = vt::Vt::new(
        3,
        10,
        theme,
        scrollback,
        mpsc::channel().0,
        clipboard,
        async_channel::unbounded().0,
    )
    .unwrap();
    vt.write(output.as_bytes());
    let vt = vt::SharedVt::new(vt);
    vt::capture(vt.lock(), Duration::ZERO).unwrap().frame.cursor
}

fn empty_capture() -> Capture {
    Capture {
        frame: Frame {
            rows: Vec::new(),
            cursor: None,
        },
        busy: None,
    }
}

fn session() -> Session {
    Session {
        capture: Box::new(empty_capture),
        title: Box::new(|| None),
        resize: Box::new(|_| {}),
        press_key: Box::new(|_| {}),
        scroll: Box::new(|_| {}),
        find: Box::new(|_| {}),
        program_takes_mouse: Box::new(|| false),
        mouse: Box::new(|_| {}),
        focus: Box::new(|_| {}),
        select: Box::new(|_| false),
        selected_text: Box::new(|| None),
        paste_needs_confirmation: Box::new(|_| false),
        paste: Box::new(|_| {}),
        clipboard: async_channel::unbounded().1,
        link: Box::new(|_, _| None),
        open_link: Box::new(|_| {}),
        answer_clipboard: Box::new(|_| {}),
        alerts: async_channel::unbounded().1,
        run_bell_command: Box::new(|| {}),
        redraw: async_channel::bounded(1).1,
        exit: async_channel::bounded(1).1,
    }
}

fn shortcut(key: &str) -> Shortcut {
    Shortcut {
        key: key.into(),
        control: true,
        alt: false,
        shift: false,
        platform: false,
    }
}

fn open_window(cx: &mut TestAppContext) -> WindowHandle<TerminalView> {
    cx.add_window(|_, cx| TerminalView {
        configured_title: String::new(),
        title: String::new(),
        text: TextStyle {
            font: font("monospace"),
            font_size: px(14.),
            underline_thickness: px(1.),
            faint: 0.5,
            draw_boxes: true,
            ligatures: true,
            ligature_under_cursor: false,
        },
        foreground: 0xffffff,
        background: 0,
        search: None,
        inactive_cursor: InactiveCursor::Hollow,
        cursor_thickness: px(2.),
        blink_interval: Duration::from_millis(500),
        blink: None,
        blinked_off: false,
        size: None,
        configured_font_size: px(14.),
        font_step: px(14.),
        wheel_lines: 3.,
        wheel_rest: 0.,
        copy_on_select: false,
        middle_click_paste: false,
        ctrl_bracket_is_escape: false,
        select_modifier: Modifier::Shift,
        link_modifier: Some(Modifier::Control),
        bell: Bell::Nothing,
        program_notifications: false,
        alert_when_active: false,
        mouse_cell: None,
        pressed_link: None,
        held: Vec::new(),
        ignore_repeats: false,
        selecting: None,
        autoscroll: None,
        autoscroll_interval: Duration::from_millis(50),
        shortcuts: Shortcuts {
            font_larger: vec![shortcut("+")],
            font_smaller: vec![shortcut("-")],
            font_reset: vec![shortcut("0")],
            page_up: vec![shortcut("pageup")],
            page_down: vec![shortcut("pagedown")],
            top: vec![shortcut("home")],
            bottom: vec![shortcut("end")],
            copy: vec![shortcut("c")],
            paste: vec![shortcut("v")],
            search: vec![shortcut("f")],
            search_previous: vec![shortcut("p")],
            search_next: vec![shortcut("n")],
        },
        session: None,
        wake: None,
        focus: cx.focus_handle(),
    })
}

/// The pixels that the rectangles of a character fill.
fn pixels(character: char, width: usize, height: usize, light: f32) -> Vec<Vec<bool>> {
    let mut pixels = vec![vec![false; width]; height];
    let text = character.to_string();
    for shape in boxes::shapes(&text, width as f32, height as f32, light).unwrap() {
        let boxes::Shape::Rectangle {
            left,
            top,
            right,
            bottom,
            ..
        } = shape
        else {
            panic!("{character} is not made of rectangles");
        };
        assert!(left >= 0. && top >= 0., "{character}");
        for row in &mut pixels[top as usize..bottom as usize] {
            row[left as usize..right as usize].fill(true);
        }
    }
    pixels
}

/// The pixels at the top, right, bottom and left edge of the cell.
fn edges(pixels: &[Vec<bool>]) -> [Vec<bool>; 4] {
    let column = |at: usize| pixels.iter().map(|row| row[at]).collect();
    [
        pixels[0].clone(),
        column(pixels[0].len() - 1),
        pixels[pixels.len() - 1].clone(),
        column(0),
    ]
}

// A neighbour connects when every line meets the edge where the straight line does.
#[test]
fn table_lines_connect_in_every_size() {
    let straight = [
        ['│', '─', '│', '─'],
        ['┃', '━', '┃', '━'],
        ['║', '═', '║', '═'],
    ];
    let tables =
        ('\u{2500}'..='\u{257f}').filter(|c| !matches!(c, '┄'..='┋' | '╌'..='╏' | '╭'..='╳'));
    for (width, height) in [(5, 10), (8, 17), (9, 18), (11, 23), (16, 33), (30, 61)] {
        let light = (width as f32 / 8.).round().max(1.);
        let straight = straight.map(|characters| {
            [0, 1, 2, 3]
                .map(|side| edges(&pixels(characters[side], width, height, light))[side].clone())
        });
        for character in tables.clone() {
            let edges = edges(&pixels(character, width, height, light));
            for (side, edge) in edges.iter().enumerate() {
                let connects =
                    !edge.contains(&true) || straight.iter().any(|lines| &lines[side] == edge);
                assert!(connects, "{character} side {side} at {width}x{height}");
            }
        }
    }
}

#[test]
fn double_corner_is_closed_and_hollow() {
    let picture: Vec<String> = pixels('╔', 5, 5, 1.)
        .iter()
        .map(|row| row.iter().map(|&on| if on { '#' } else { '.' }).collect())
        .collect();

    assert_eq!(picture, [".....", ".####", ".#...", ".#.##", ".#.#."]);
}

#[test]
fn halves_of_a_block_fill_the_cell_exactly() {
    for (width, height) in [(7, 15), (8, 16), (9, 19)] {
        let full = pixels('█', width, height, 1.);
        assert!(full.iter().flatten().all(|&on| on));
        for (one, other) in [('▀', '▄'), ('▌', '▐'), ('▚', '▞')] {
            let one = pixels(one, width, height, 1.);
            let other = pixels(other, width, height, 1.);
            for (one, other) in one.iter().flatten().zip(other.iter().flatten()) {
                assert!(one != other, "{width}x{height}");
            }
        }
    }
}

#[test]
fn arrows_are_as_large_as_the_cell() {
    for arrow in ["\u{e0b0}", "\u{e0b1}", "\u{e0b2}", "\u{e0b3}"] {
        let shapes = boxes::shapes(arrow, 9., 19., 1.).unwrap();
        let [boxes::Shape::Polygon(corners)] = &shapes[..] else {
            panic!("{shapes:?}");
        };
        let (across, down): (Vec<f32>, Vec<f32>) = corners.iter().copied().unzip();
        for (values, size) in [(across, 9.), (down, 19.)] {
            assert_eq!(values.iter().copied().fold(size, f32::min), 0., "{arrow:?}");
            assert_eq!(values.iter().copied().fold(0., f32::max), size, "{arrow:?}");
        }
    }
}

#[test]
fn every_line_block_and_arrow_is_drawn() {
    for character in ('\u{2500}'..='\u{259f}').chain('\u{e0b0}'..='\u{e0b3}') {
        let shapes = boxes::shapes(&character.to_string(), 9., 19., 1.);
        assert!(
            shapes.is_some_and(|shapes| !shapes.is_empty()),
            "{character}"
        );
    }
    assert_eq!(boxes::shapes("a", 9., 19., 1.), None);
    assert_eq!(boxes::shapes("─\u{301}", 9., 19., 1.), None);
}

#[test]
fn no_dash_disappears_in_a_small_cell() {
    for character in ('┄'..='┋').chain('╌'..='╏') {
        for width in 4..=16 {
            let height = width * 2;
            for shape in
                boxes::shapes(&character.to_string(), width as f32, height as f32, 1.).unwrap()
            {
                let boxes::Shape::Rectangle {
                    left,
                    top,
                    right,
                    bottom,
                    ..
                } = shape
                else {
                    panic!("{character} is not made of rectangles");
                };
                assert!(
                    right > left && bottom > top,
                    "{character} at {width}x{height}"
                );
            }
        }
    }
}

// Strokes of one character overlap, which shows when their color is transparent.
#[test]
fn faint_color_is_not_transparent() {
    let mut frame = empty_capture().frame;
    frame.rows = vec![vec![vt::Cell {
        text: "┼".into(),
        foreground: 0xffffff,
        background: 0x000000,
        bold: false,
        italic: false,
        faint: true,
        hidden: false,
        struck_through: false,
        underline: None,
    }]];
    assert_eq!(text_color(&frame, 0, 0, 0.2), rgb(0x333333).into());

    frame.cursor = Some(Cursor {
        row: 0,
        column: 0,
        character_column: 0,
        character_width: 1,
        shape: CursorShape::Block,
        color: 0xffffff,
        blinking: false,
    });
    assert_eq!(text_color(&frame, 0, 0, 0.2), rgb(0xcccccc).into());
}

#[test]
fn paste_while_searching_goes_into_the_search_field() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let pasted = Rc::new(Cell::new(false));
    let found = Rc::new(RefCell::new(Vec::new()));

    window
        .update(&mut cx, |view, window, cx| {
            view.session = Some(Session {
                paste: Box::new({
                    let pasted = pasted.clone();
                    move |_| pasted.set(true)
                }),
                find: Box::new({
                    let found = found.clone();
                    move |find| found.borrow_mut().push(find)
                }),
                ..session()
            });
            view.search = Some("a".into());
            view.paste(Some(ClipboardItem::new_string("bc\n".into())), window, cx);
            assert_eq!(view.search.as_deref(), Some("abc"));
        })
        .unwrap();

    assert!(!pasted.get());
    assert_eq!(*found.borrow(), [Find::Text("abc".into())]);
}

#[test]
fn click_on_the_search_field_does_not_reach_the_terminal() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let selected = Rc::new(Cell::new(0));
    window
        .update(&mut cx, |view, _, cx| {
            view.size = Some(GridSize {
                rows: 24,
                columns: 80,
            });
            view.session = Some(Session {
                select: Box::new({
                    let selected = selected.clone();
                    move |_| {
                        selected.set(selected.get() + 1);
                        false
                    }
                }),
                ..session()
            });
            view.search = Some(String::new());
            cx.notify();
        })
        .unwrap();
    cx.run_until_parked();

    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    let corner = cx.update(|window, _| window.viewport_size());
    let field = point(corner.width - px(5.), corner.height - px(5.));
    cx.simulate_click(field, Modifiers::default());
    assert_eq!(selected.get(), 0);

    cx.simulate_click(point(px(5.), px(5.)), Modifiers::default());
    assert_eq!(selected.get(), 1);
}

#[test]
fn bell_asks_for_attention_when_the_window_is_not_active() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    cx.deactivate_window();

    ring(window, &mut cx, Bell::Attention, false);

    assert!(cx.update(|window, _| window.is_window_active()));
}

#[test]
fn bell_runs_the_command() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    cx.deactivate_window();

    let rung = ring(window, &mut cx, Bell::Command, false);

    assert_eq!(rung, 1);
    assert!(!cx.update(|window, _| window.is_window_active()));
}

#[test]
fn bell_can_do_nothing() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    cx.deactivate_window();

    let rung = ring(window, &mut cx, Bell::Nothing, false);

    assert_eq!(rung, 0);
    assert!(!cx.update(|window, _| window.is_window_active()));
}

#[test]
fn bell_in_the_active_window_follows_the_setting() {
    for when_active in [false, true] {
        let mut cx = TestAppContext::single();
        let window = open_window(&mut cx);
        let mut cx = VisualTestContext::from_window(window.into(), &cx);
        cx.update(|window, _| window.activate_window());
        cx.run_until_parked();

        let rung = ring(window, &mut cx, Bell::Command, when_active);

        assert_eq!(rung, u32::from(when_active));
    }
}

#[test]
fn notification_of_a_program_is_shown_when_allowed() {
    for programs in [false, true] {
        let mut cx = TestAppContext::single();
        cx.update(|cx| cx.set_app_identity(APP_ID, APP_ID));
        let window = open_window(&mut cx);
        let mut cx = VisualTestContext::from_window(window.into(), &cx);
        cx.deactivate_window();

        window
            .update(&mut cx, |view, window, cx| {
                view.title = "terminal".into();
                view.program_notifications = programs;
                let alert = Alert::Notification {
                    title: String::new(),
                    body: "done".into(),
                };
                view.alert(alert, window, cx);
            })
            .unwrap();

        let shown: Vec<_> = cx
            .shown_system_notifications()
            .into_iter()
            .map(|notification| (notification.title, notification.body))
            .collect();
        let expected = programs.then(|| ("terminal".into(), "done".into()));
        assert_eq!(shown, Vec::from_iter(expected));
    }
}

#[test]
fn text_of_a_notification_is_not_markup() {
    let mut cx = TestAppContext::single();
    cx.update(|cx| cx.set_app_identity(APP_ID, APP_ID));
    let window = open_window(&mut cx);
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    cx.deactivate_window();

    window
        .update(&mut cx, |view, window, cx| {
            view.program_notifications = true;
            let alert = Alert::Notification {
                title: "a < b".into(),
                body: "<b>x</b> && y".into(),
            };
            view.alert(alert, window, cx);
        })
        .unwrap();

    let shown = cx.shown_system_notifications().remove(0);
    assert_eq!(shown.title, "a < b");
    assert_eq!(shown.body, "&lt;b&gt;x&lt;/b&gt; &amp;&amp; y");
}

#[test]
fn many_bells_at_once_run_the_command_once() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    cx.deactivate_window();
    let (sender, alerts) = async_channel::unbounded();
    let rung = Rc::new(Cell::new(0));
    window
        .update(&mut cx, |view, window, cx| {
            view.bell = Bell::Command;
            view.session = Some(Session {
                run_bell_command: Box::new({
                    let rung = rung.clone();
                    move || rung.set(rung.get() + 1)
                }),
                ..session()
            });
            alert_when_told(alerts, window, cx);
        })
        .unwrap();

    for _ in 0..1000 {
        sender.try_send(Alert::Bell).unwrap();
    }
    cx.run_until_parked();

    assert_eq!(rung.get(), 1);
}

// Returns how often the command ran.
fn ring(
    window: WindowHandle<TerminalView>,
    cx: &mut VisualTestContext,
    bell: Bell,
    when_active: bool,
) -> u32 {
    let rung = Rc::new(Cell::new(0));
    window
        .update(cx, |view, window, cx| {
            view.bell = bell;
            view.alert_when_active = when_active;
            view.session = Some(Session {
                run_bell_command: Box::new({
                    let rung = rung.clone();
                    move || rung.set(rung.get() + 1)
                }),
                ..session()
            });
            view.alert(Alert::Bell, window, cx);
        })
        .unwrap();
    cx.run_until_parked();
    rung.get()
}

fn row(text: &str) -> Vec<vt::Cell> {
    text.chars()
        .map(|character| vt::Cell {
            text: character.to_string(),
            foreground: 0xffffff,
            background: 0,
            bold: false,
            italic: false,
            faint: false,
            hidden: false,
            struck_through: false,
            underline: None,
        })
        .collect()
}

fn all_shaped(columns: Range<usize>) -> Vec<bool> {
    vec![true; columns.len()]
}

#[test]
fn characters_that_belong_together_are_shaped_as_one() {
    let runs = text_runs(&row("a->b != 1"), true, None, all_shaped);

    assert_eq!(runs, [0..1, 1..3, 3..4, 4..5, 5..7, 7..8, 8..9]);
}

#[test]
fn characters_in_another_style_are_not_joined() {
    let mut cells = row("=>");
    cells[1].foreground = 0;

    assert_eq!(text_runs(&cells, true, None, all_shaped), [0..1, 1..2]);
}

#[test]
fn without_ligatures_every_cell_is_on_its_own() {
    let runs = text_runs(&row("->"), false, None, all_shaped);

    assert_eq!(runs, [0..1, 1..2]);
}

#[test]
fn shape_under_the_cursor_is_taken_apart() {
    let runs = text_runs(&row("=> ==="), true, Some(4), all_shaped);

    assert_eq!(runs, [0..2, 2..3, 3..4, 4..5, 5..6]);
}

#[test]
fn shape_next_to_the_cursor_stays_whole() {
    let arrow = |_| vec![false, false, true, true];

    let beside = text_runs(&row("()-> "), true, Some(1), arrow);
    let inside = text_runs(&row("()-> "), true, Some(2), arrow);

    assert_eq!(beside, [0..4, 4..5]);
    assert_eq!(inside, [0..2, 2..3, 3..4, 4..5]);
}

#[test]
fn only_a_new_enter_answers_the_paste_question() {
    let mut cx = TestAppContext::single();
    cx.update(|cx| {
        let style = question::Style {
            font: font("monospace"),
            font_size: px(14.),
            foreground: 0xffffff,
            background: 0,
            selection: 0x444444,
            ctrl_bracket_is_escape: false,
        };
        question::use_our_own(style, cx);
    });
    let window = open_window(&mut cx);
    window
        .update(&mut cx, |view, window, cx| {
            view.session = Some(Session {
                paste_needs_confirmation: Box::new(|_| true),
                ..session()
            });
            view.focus.focus(window, cx);
            view.paste(Some(ClipboardItem::new_string("a\nb".into())), window, cx);
        })
        .unwrap();
    cx.run_until_parked();
    let mut cx = VisualTestContext::from_window(window.into(), &cx);
    let enter = |is_held| KeyDownEvent {
        keystroke: gpui::Keystroke::parse("enter").unwrap(),
        is_held,
        prefer_character_input: false,
    };

    cx.simulate_event(enter(true));
    assert!(cx.update(|window, _| window.has_active_prompt()));

    cx.simulate_event(enter(false));
    assert!(!cx.update(|window, _| window.has_active_prompt()));
}

// The bytes a program gets for one key.
fn bytes_for(key: &'static str, ctrl_bracket_is_escape: bool, asked_by_program: &[u8]) -> Vec<u8> {
    let theme = vt::Theme {
        foreground: 0,
        background: 0,
        palette: [0; 16],
        cursor_color: 0,
        cursor_shape: CursorShape::Block,
        cursor_blink: false,
        selection: 0,
        selection_text: 0,
        search_match: 0,
        current_match: 0,
    };
    let scrollback = vt::Scrollback {
        lines: 0,
        bottom_on_typing: true,
        bottom_on_output: false,
        wheel_as_arrows: false,
    };
    let clipboard = vt::Clipboard {
        programs_write: false,
        programs_read: false,
        requests: async_channel::unbounded().0,
    };
    let replies = std::sync::mpsc::channel().0;
    let alerts = async_channel::unbounded().0;
    let mut vt = vt::Vt::new(3, 20, theme, scrollback, replies, clipboard, alerts).unwrap();
    vt.write(asked_by_program);
    let mut keyboard = vt::Keyboard::new().unwrap();
    let bytes = Rc::new(RefCell::new(Vec::new()));

    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);
    window
        .update(&mut cx, |view, window, cx| {
            view.ctrl_bracket_is_escape = ctrl_bracket_is_escape;
            view.session = Some(Session {
                press_key: Box::new({
                    let bytes = bytes.clone();
                    move |press| *bytes.borrow_mut() = keyboard.encode(&vt, &press).unwrap()
                }),
                ..session()
            });
            view.key_down(&key_down(key), window, cx);
        })
        .unwrap();
    bytes.take()
}

fn key_down(key: &'static str) -> KeyDownEvent {
    KeyDownEvent {
        keystroke: gpui::Keystroke::parse(key).unwrap(),
        is_held: false,
        prefer_character_input: false,
    }
}

const PLAIN: &[u8] = b"";
const NEWER_CODES: &[u8] = b"\x1b[>1u";

#[test]
fn ctrl_bracket_sends_what_escape_sends() {
    for program in [PLAIN, NEWER_CODES] {
        let escape = bytes_for("escape", true, program);
        assert_eq!(bytes_for("ctrl-[", true, program), escape);
        for other in ["ctrl-shift-[", "ctrl-alt-["] {
            assert_eq!(
                bytes_for(other, true, program),
                bytes_for(other, false, program),
                "{other}"
            );
        }
    }
}

#[test]
fn ctrl_bracket_is_its_own_key_without_the_setting() {
    for program in [PLAIN, NEWER_CODES] {
        assert_eq!(bytes_for("ctrl-[", false, program), b"\x1b[91;5u");
    }
}

#[test]
fn ctrl_bracket_closes_the_search() {
    let mut cx = TestAppContext::single();
    let window = open_window(&mut cx);

    window
        .update(&mut cx, |view, window, cx| {
            view.search = Some("a".into());
            view.key_down(&key_down("ctrl-["), window, cx);
            assert_eq!(view.search.as_deref(), Some("a"));

            view.ctrl_bracket_is_escape = true;
            view.key_down(&key_down("ctrl-["), window, cx);
            assert_eq!(view.search, None);
        })
        .unwrap();
}
