use std::{env, path::PathBuf, process};

use window::Style;

fn main() {
    let settings = settings::load(&settings_path()).unwrap_or_else(|error| {
        eprintln!("{error}");
        process::exit(1);
    });

    window::run(Style {
        font_family: settings.font.family,
        font_size: settings.font.size,
        foreground: settings.colors.foreground,
        background: settings.colors.background,
    });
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
