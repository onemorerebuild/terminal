use std::{env, path::PathBuf, process, sync::mpsc::channel};

use vt::{Camera, Colors, Vt};
use window::Style;

const TEST_DATA: &str = "\
┌──────────┬──────────┐\r
│iiiiiiiiii│MMMMMMMMMM│\r
├──────────┼──────────┤\r
│0123456789│éüñ → λ ✓ │\r
└──────────┴──────────┘\r
\x1b[8;5Hrow 8, column 5";

fn main() {
    let settings = settings::load(&settings_path()).unwrap_or_else(|error| {
        eprintln!("{error}");
        process::exit(1);
    });

    let colors = Colors {
        foreground: settings.colors.foreground,
        background: settings.colors.background,
    };
    let mut vt = Vt::new(24, 80, colors, channel().0).unwrap();
    vt.write(TEST_DATA.as_bytes());
    let frame = Camera::new().unwrap().capture(&vt).unwrap();

    let style = Style {
        font_family: settings.font.family,
        font_size: settings.font.size,
        background: settings.colors.background,
    };
    window::run(style, frame);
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
