use std::{env, path::PathBuf, process, sync::mpsc::channel, thread};

use async_channel::Sender;
use pty::{Pty, Size};
use vt::{Camera, Colors, SharedVt, Vt};
use window::Style;

const SIZE: Size = Size {
    rows: 24,
    columns: 80,
};

fn main() {
    let settings = settings::load(&settings_path()).unwrap_or_else(|error| {
        eprintln!("{error}");
        process::exit(1);
    });

    let colors = Colors {
        foreground: settings.colors.foreground,
        background: settings.colors.background,
    };
    let vt = Vt::new(SIZE.rows, SIZE.columns, colors, channel().0).unwrap();
    let vt = SharedVt::new(vt);

    let (pty, shell) = pty::open().unwrap();
    pty.resize(SIZE).unwrap();
    let command = pty::shell_command(&settings.shell.program, &settings.shell.term);
    pty::spawn(shell, command).unwrap_or_else(|error| {
        eprintln!("{}: {error}", settings.shell.program);
        process::exit(1);
    });

    let (redraw_sender, redraw) = async_channel::bounded(1);
    let reader_vt = vt.clone();
    thread::spawn(move || read_output(&pty, &reader_vt, &redraw_sender));

    let style = Style {
        font_family: settings.font.family,
        font_size: settings.font.size,
        background: settings.colors.background,
    };
    let mut camera = Camera::new().unwrap();
    window::run(style, move || camera.capture(vt.lock()).unwrap(), redraw);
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
