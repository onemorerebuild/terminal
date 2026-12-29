use std::{cell::Cell, rc::Rc, time::Duration};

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
            redraw_when_told(redraw, cx);
            window.remove_window();
        })
        .unwrap();

    redraw_sender.try_send(()).unwrap();
    cx.run_until_parked();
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
        text: TextStyle {
            font: font("monospace"),
            font_size: px(14.),
            underline_thickness: px(1.),
            faint: 0.5,
        },
        background: 0,
        inactive_cursor: InactiveCursor::Hollow,
        size: None,
        configured_font_size: px(14.),
        font_step: px(14.),
        wheel_lines: 3.,
        wheel_rest: 0.,
        copy_on_select: false,
        middle_click_paste: false,
        select_modifier: Modifier::Shift,
        held: Vec::new(),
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
