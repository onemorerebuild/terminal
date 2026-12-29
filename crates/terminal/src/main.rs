use std::{
    env,
    path::PathBuf,
    process,
    sync::{
        Arc,
        mpsc::{Receiver, channel},
    },
    thread,
    time::Duration,
};

use async_channel::Sender;
use pty::Pty;
use settings::Settings;
use vt::{CursorShape, Keyboard, Scrollback, SharedVt, Theme, Vt};
use window::{GridSize, Session, Shortcut, Shortcuts, Style};

fn main() {
    let settings = settings::load(&settings_path()).unwrap_or_else(|error| stop_with(&error));

    let style = Style {
        font_family: settings.font.family.clone(),
        font_size: settings.font.size,
        underline_thickness: settings.font.underline_thickness,
        faint: settings.font.faint,
        background: settings.colors.background,
        font_step: settings.font.step,
        wheel_lines: f32::from(settings.scrollback.wheel_lines),
        shortcuts: Shortcuts {
            font_larger: shortcut(&settings.shortcuts.font_larger),
            font_smaller: shortcut(&settings.shortcuts.font_smaller),
            font_reset: shortcut(&settings.shortcuts.font_reset),
            page_up: shortcut(&settings.shortcuts.page_up),
            page_down: shortcut(&settings.shortcuts.page_down),
            top: shortcut(&settings.shortcuts.top),
            bottom: shortcut(&settings.shortcuts.bottom),
        },
    };
    window::run(style, move |size| start_session(&settings, size));
}

fn shortcut(shortcut: &settings::Shortcut) -> Shortcut {
    Shortcut {
        key: shortcut.key.clone(),
        control: shortcut.control,
        alt: shortcut.alt,
        shift: shortcut.shift,
        platform: shortcut.platform,
    }
}

fn start_session(settings: &Settings, size: GridSize) -> Session {
    let mut palette = [0; 16];
    palette[..8].copy_from_slice(&settings.colors.normal);
    palette[8..].copy_from_slice(&settings.colors.bright);
    let theme = Theme {
        foreground: settings.colors.foreground,
        background: settings.colors.background,
        palette,
        cursor_color: settings.cursor.color,
        cursor_shape: match settings.cursor.shape {
            settings::CursorShape::Block => CursorShape::Block,
            settings::CursorShape::Bar => CursorShape::Bar,
            settings::CursorShape::Underline => CursorShape::Underline,
        },
    };
    let (input_sender, input) = channel();
    let scrollback = Scrollback {
        lines: settings.scrollback.lines,
        bottom_on_typing: settings.scrollback.bottom_on_typing,
        bottom_on_output: settings.scrollback.bottom_on_output,
        wheel_as_arrows: settings.scrollback.wheel_as_arrows,
    };
    let vt = Vt::new(
        size.rows,
        size.columns,
        theme,
        scrollback,
        input_sender.clone(),
    )
    .unwrap();
    let vt = SharedVt::new(vt);

    let (pty, shell) = pty::open().unwrap();
    let pty = Arc::new(pty);
    pty.resize(pty_size(size)).unwrap();
    let command = pty::shell_command(&settings.shell.program, &settings.shell.term);
    let mut child = pty::spawn(shell, command)
        .unwrap_or_else(|error| stop_with(&format!("{}: {error}", settings.shell.program)));

    let (redraw_sender, redraw) = async_channel::bounded(1);
    thread::spawn({
        let (pty, vt) = (pty.clone(), vt.clone());
        move || read_output(&pty, &vt, &redraw_sender)
    });
    thread::spawn({
        let pty = pty.clone();
        move || write_input(&pty, &input)
    });

    let (exit_sender, exit) = async_channel::bounded(1);
    let close_on_exit = settings.shell.close_on_exit;
    thread::spawn(move || {
        child.wait().unwrap();
        if close_on_exit {
            let _ = exit_sender.send_blocking(());
        }
    });

    let wait = Duration::from_millis(settings.drawing.wait_milliseconds);
    let mut keyboard = Keyboard::new().unwrap();
    let mut wheel_keyboard = Keyboard::new().unwrap();
    Session {
        capture: Box::new({
            let vt = vt.clone();
            move || vt::capture(vt.lock(), wait).unwrap()
        }),
        resize: Box::new({
            let vt = vt.clone();
            move |size| {
                vt.lock().resize(size.rows, size.columns).unwrap();
                pty.resize(pty_size(size)).unwrap();
            }
        }),
        press_key: Box::new({
            let (vt, input_sender) = (vt.clone(), input_sender.clone());
            move |press| {
                let bytes = keyboard.encode(vt.lock(), &press).unwrap();
                if !bytes.is_empty() {
                    vt.lock().typed();
                }
                let _ = input_sender.send(bytes);
            }
        }),
        scroll: Box::new(move |scroll| {
            let bytes = wheel_keyboard.scroll(vt.lock(), scroll).unwrap();
            let _ = input_sender.send(bytes);
        }),
        redraw,
        exit,
    }
}

fn read_output(pty: &Pty, vt: &SharedVt, redraw: &Sender<()>) {
    let mut buffer = [0; 64 * 1024];
    loop {
        let length = pty.read(&mut buffer).unwrap();
        if length == 0 {
            break;
        }
        vt.write(&buffer[..length]);
        let _ = redraw.try_send(());
    }
}

fn write_input(pty: &Pty, input: &Receiver<Vec<u8>>) {
    for bytes in input {
        if pty.write(&bytes).is_err() {
            break;
        }
    }
}

fn pty_size(size: GridSize) -> pty::Size {
    pty::Size {
        rows: size.rows,
        columns: size.columns,
    }
}

fn settings_path() -> PathBuf {
    env::var_os("TERMINAL_CONFIG").map_or_else(
        || {
            env::home_dir()
                .unwrap()
                .join(".config/terminal/config.toml")
        },
        PathBuf::from,
    )
}

fn stop_with(message: &str) -> ! {
    eprintln!("{message}");
    process::exit(1)
}
