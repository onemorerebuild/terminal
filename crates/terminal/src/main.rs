use std::{
    env,
    path::PathBuf,
    process::{self, Command},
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
use vt::{
    Clipboard, CursorShape, Keyboard, Mouse, PasteConfirm, Scrollback, Selector, SharedVt, Theme,
    Vt,
};
use window::{Bell, GridSize, InactiveCursor, Modifier, Session, Shortcut, Shortcuts, Style};

#[expect(clippy::too_many_lines, reason = "#162")]
fn main() {
    let named = env::var_os("TERMINAL_CONFIG").map(PathBuf::from);
    #[expect(clippy::unwrap_used, reason = "#134")]
    let usual = env::home_dir()
        .unwrap()
        .join(".config/terminal/config.toml");
    let settings =
        settings::load(named.as_deref(), &usual).unwrap_or_else(|error| stop_with(&error));
    let font_family =
        settings::installed_font(&settings.font.family).unwrap_or_else(|error| stop_with(&error));

    let style = Style {
        title: settings.window.title.clone(),
        font_family,
        font_size: settings.font.size,
        underline_thickness: settings.font.underline_thickness,
        faint: settings.font.faint,
        draw_boxes: settings.font.draw_boxes,
        ligatures: settings.font.ligatures,
        ligature_under_cursor: settings.font.ligature_under_cursor,
        foreground: settings.colors.foreground,
        background: settings.colors.background,
        selection: settings.colors.selection,
        inactive_cursor: match settings.cursor.inactive {
            settings::InactiveCursor::Hollow => InactiveCursor::Hollow,
            settings::InactiveCursor::Same => InactiveCursor::Same,
            settings::InactiveCursor::Hidden => InactiveCursor::Hidden,
        },
        cursor_thickness: settings.cursor.thickness,
        blink_interval: Duration::from_millis(settings.cursor.blink_milliseconds.get()),
        font_step: settings.font.step,
        wheel_lines: f32::from(settings.scrollback.wheel_lines),
        copy_on_select: settings.selection.copy_on_select,
        autoscroll_interval: Duration::from_millis(settings.selection.scroll_milliseconds.get()),
        middle_click_paste: settings.paste.middle_click,
        ctrl_bracket_is_escape: settings.keyboard.ctrl_bracket_is_escape,
        select_modifier: match settings.mouse.select_modifier {
            settings::Modifier::Ctrl => Modifier::Control,
            settings::Modifier::Alt => Modifier::Alt,
            settings::Modifier::Shift => Modifier::Shift,
            settings::Modifier::Super => Modifier::Platform,
        },
        hide_pointer_while_typing: settings.mouse.hide_while_typing,
        link_modifier: match settings.links.modifier {
            settings::LinkModifier::Ctrl => Some(Modifier::Control),
            settings::LinkModifier::Alt => Some(Modifier::Alt),
            settings::LinkModifier::Shift => Some(Modifier::Shift),
            settings::LinkModifier::Super => Some(Modifier::Platform),
            settings::LinkModifier::None => None,
        },
        bell: match settings.notifications.bell {
            settings::Bell::Attention => Bell::Attention,
            settings::Bell::Command => Bell::Command,
            settings::Bell::Nothing => Bell::Nothing,
        },
        program_notifications: settings.notifications.programs,
        alert_when_active: settings.notifications.when_active,
        shortcuts: Shortcuts {
            font_larger: shortcuts(&settings.shortcuts.font_larger),
            font_smaller: shortcuts(&settings.shortcuts.font_smaller),
            font_reset: shortcuts(&settings.shortcuts.font_reset),
            page_up: shortcuts(&settings.shortcuts.page_up),
            page_down: shortcuts(&settings.shortcuts.page_down),
            top: shortcuts(&settings.shortcuts.top),
            bottom: shortcuts(&settings.shortcuts.bottom),
            copy: shortcuts(&settings.shortcuts.copy),
            paste: shortcuts(&settings.shortcuts.paste),
            search: shortcuts(&settings.shortcuts.search),
            search_previous: shortcuts(&settings.shortcuts.search_previous),
            search_next: shortcuts(&settings.shortcuts.search_next),
        },
    };
    window::run(style, move |size| start_session(&settings, size));
}

fn shortcuts(shortcuts: &[settings::Shortcut]) -> Vec<Shortcut> {
    shortcuts
        .iter()
        .map(|shortcut| Shortcut {
            key: shortcut.key.clone(),
            control: shortcut.control,
            alt: shortcut.alt,
            shift: shortcut.shift,
            platform: shortcut.platform,
        })
        .collect()
}

#[expect(clippy::too_many_lines, reason = "#134")]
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
        cursor_blink: settings.cursor.blink,
        selection: settings.colors.selection,
        selection_text: settings.colors.selection_text,
        search_match: settings.colors.search_match,
        current_match: settings.colors.current_match,
    };
    let (input_sender, input) = channel();
    let scrollback = Scrollback {
        lines: settings.scrollback.lines,
        bottom_on_typing: settings.scrollback.bottom_on_typing,
        bottom_on_output: settings.scrollback.bottom_on_output,
        wheel_as_arrows: settings.scrollback.wheel_as_arrows,
    };
    let (clipboard_sender, clipboard) = async_channel::unbounded();
    let (alert_sender, alerts) = async_channel::unbounded();
    #[expect(clippy::unwrap_used, reason = "#134")]
    let vt = Vt::new(
        size.rows,
        size.columns,
        theme,
        scrollback,
        input_sender.clone(),
        Clipboard {
            programs_write: settings.clipboard.programs_write,
            programs_read: settings.clipboard.programs_read,
            requests: clipboard_sender,
        },
        alert_sender,
    )
    .unwrap();
    let vt = SharedVt::new(vt);

    #[expect(clippy::unwrap_used, reason = "#134")]
    let (pty, shell) = pty::open().unwrap();
    let pty = Arc::new(pty);
    #[expect(clippy::unwrap_used, reason = "#134")]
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
        #[expect(clippy::unwrap_used, reason = "#134")]
        child.wait().unwrap();
        if close_on_exit {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = exit_sender.send_blocking(());
        }
    });

    let wait = Duration::from_millis(settings.drawing.wait_milliseconds);
    #[expect(clippy::unwrap_used, reason = "#134")]
    let mut keyboard = Keyboard::new().unwrap();
    #[expect(clippy::unwrap_used, reason = "#134")]
    let mut wheel_keyboard = Keyboard::new().unwrap();
    #[expect(clippy::unwrap_used, reason = "#134")]
    let mut mouse = Mouse::new().unwrap();
    let programs = settings.mouse.programs;
    #[expect(clippy::unwrap_used, reason = "#134")]
    let mut selector = Selector::new(&settings.selection.word_separators).unwrap();
    let clear_on_typing = settings.selection.clear_on_typing;
    let confirm = match settings.paste.confirm {
        settings::PasteConfirm::Always => PasteConfirm::Always,
        settings::PasteConfirm::Never => PasteConfirm::Never,
        settings::PasteConfirm::Unsafe => PasteConfirm::Unsafe,
    };
    let title_from_programs = settings.window.title_from_programs;
    let open_with = settings.links.open_with.clone();
    let bell_command = settings.notifications.bell_command.clone();
    let ignore_case = settings.search.ignore_case;
    let bottom_on_close = settings.search.bottom_on_close;
    Session {
        #[expect(clippy::unwrap_used, reason = "#134")]
        capture: Box::new({
            let vt = vt.clone();
            move || vt::capture(vt.lock(), wait).unwrap()
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        title: Box::new({
            let vt = vt.clone();
            move || vt.lock().title().unwrap().filter(|_| title_from_programs)
        }),
        resize: Box::new({
            let vt = vt.clone();
            move |size| {
                #[expect(clippy::unwrap_used, reason = "#134")]
                vt.lock().resize(size.rows, size.columns).unwrap();
                #[expect(clippy::unwrap_used, reason = "#134")]
                pty.resize(pty_size(size)).unwrap();
            }
        }),
        press_key: Box::new({
            let (vt, input_sender) = (vt.clone(), input_sender.clone());
            move |press| {
                #[expect(clippy::unwrap_used, reason = "#134")]
                let bytes = keyboard.encode(vt.lock(), &press).unwrap();
                if !bytes.is_empty() {
                    let mut vt = vt.lock();
                    vt.typed();
                    if clear_on_typing {
                        #[expect(clippy::unwrap_used, reason = "#134")]
                        vt.clear_selection().unwrap();
                    }
                }
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = input_sender.send(bytes);
            }
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        program_takes_mouse: Box::new({
            let vt = vt.clone();
            move || programs && vt.lock().program_takes_mouse().unwrap()
        }),
        mouse: Box::new({
            let (vt, input_sender) = (vt.clone(), input_sender.clone());
            move |event| {
                #[expect(clippy::unwrap_used, reason = "#134")]
                let bytes = mouse.encode(vt.lock(), &event).unwrap();
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = input_sender.send(bytes);
            }
        }),
        focus: Box::new({
            let (vt, input_sender) = (vt.clone(), input_sender.clone());
            move |active| {
                #[expect(clippy::unwrap_used, reason = "#134")]
                let bytes = vt.lock().focus(active).unwrap();
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = input_sender.send(bytes);
            }
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        link: Box::new({
            let vt = vt.clone();
            move |row, column| vt.lock().link_at(row, column).unwrap()
        }),
        open_link: Box::new(move |address| start(&open_with, &[address])),
        run_bell_command: Box::new(move || start("sh", &["-c", &bell_command])),
        answer_clipboard: Box::new({
            let input_sender = input_sender.clone();
            move |bytes| {
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = input_sender.send(bytes);
            }
        }),
        scroll: Box::new({
            let vt = vt.clone();
            move |scroll| {
                #[expect(clippy::unwrap_used, reason = "#134")]
                let bytes = wheel_keyboard.scroll(vt.lock(), scroll).unwrap();
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = input_sender.send(bytes);
            }
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        find: Box::new({
            let vt = vt.clone();
            move |find| vt.lock().find(find, ignore_case, bottom_on_close).unwrap()
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        select: Box::new({
            let vt = vt.clone();
            move |select| selector.select(vt.lock(), select).unwrap()
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        selected_text: Box::new({
            let vt = vt.clone();
            move || vt.lock().selected_text().unwrap()
        }),
        #[expect(clippy::unwrap_used, reason = "#134")]
        paste_needs_confirmation: Box::new({
            let vt = vt.clone();
            move |text| vt.lock().paste_needs_confirmation(text, confirm).unwrap()
        }),
        paste: Box::new(move |text| {
            let mut vt = vt.lock();
            vt.typed();
            if clear_on_typing {
                #[expect(clippy::unwrap_used, reason = "#134")]
                vt.clear_selection().unwrap();
            }
            #[expect(clippy::unwrap_used, reason = "#134")]
            vt.paste(text).unwrap();
        }),
        clipboard,
        alerts,
        redraw,
        exit,
    }
}

fn start(program: &str, arguments: &[&str]) {
    match Command::new(program).args(arguments).spawn() {
        Ok(mut child) => {
            thread::spawn(move || child.wait());
        }
        Err(error) => eprintln!("{program}: {error}"),
    }
}

fn read_output(pty: &Pty, vt: &SharedVt, redraw: &Sender<()>) {
    let mut buffer = [0; 64 * 1024];
    loop {
        #[expect(clippy::unwrap_used, reason = "#134")]
        let length = pty.read(&mut buffer).unwrap();
        if length == 0 {
            break;
        }
        vt.write(&buffer[..length]);
        #[expect(clippy::let_underscore_must_use, reason = "#134")]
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

fn stop_with(message: &str) -> ! {
    eprintln!("{message}");
    process::exit(1)
}
