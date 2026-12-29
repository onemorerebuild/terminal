use gpui::{TestAppContext, WindowHandle};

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

fn open_window(cx: &mut TestAppContext) -> WindowHandle<TerminalView> {
    cx.add_window(|_, cx| TerminalView {
        text: TextStyle {
            font: font("monospace"),
            font_size: px(14.),
            underline_thickness: px(1.),
            faint: 0.5,
        },
        background: 0,
        size: None,
        session: None,
        focus: cx.focus_handle(),
    })
}
