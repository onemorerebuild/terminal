use std::{cell::Cell, rc::Rc, sync::mpsc, time::Duration};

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
    for answer in ["enter", "escape"] {
        let mut cx = TestAppContext::single();
        // The test platform has its own prompt, Linux draws it in the window.
        cx.update(|cx| {
            let style = question::Style {
                font: font("monospace"),
                font_size: px(14.),
                foreground: 0xffffff,
                background: 0,
                selection: 0x444444,
            };
            question::use_our_own(style, cx);
        });
        let window = open_window(&mut cx);
        let typed = Rc::new(Cell::new(0));
        window
            .update(&mut cx, |view, window, cx| {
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
    let mut vt = vt::Vt::new(3, 10, theme, scrollback, mpsc::channel().0, clipboard).unwrap();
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
        program_takes_mouse: Box::new(|| false),
        mouse: Box::new(|_| {}),
        focus: Box::new(|_| {}),
        select: Box::new(|_| false),
        selected_text: Box::new(|| None),
        paste_needs_confirmation: Box::new(|_| false),
        paste: Box::new(|_| {}),
        clipboard: async_channel::unbounded().1,
        answer_clipboard: Box::new(|_| {}),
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
        },
        background: 0,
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
        select_modifier: Modifier::Shift,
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
        },
        session: None,
        wake: None,
        focus: cx.focus_handle(),
    })
}
