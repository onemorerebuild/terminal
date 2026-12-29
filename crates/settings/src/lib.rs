use std::{fs, path::Path};

use serde::{Deserialize, Deserializer, de::Error};

#[derive(Debug, Deserialize)]
pub struct Settings {
    pub font: Font,
    pub colors: Colors,
    pub shell: Shell,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct Font {
    pub family: String,
    pub size: f32,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct Colors {
    #[serde(deserialize_with = "hex_color")]
    pub foreground: u32,
    #[serde(deserialize_with = "hex_color")]
    pub background: u32,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct Shell {
    pub program: String,
    pub term: String,
}

pub fn load(path: &Path) -> Result<Settings, String> {
    fs::read_to_string(path)
        .map_err(|error| error.to_string())
        .and_then(|text| parse(&text))
        .map_err(|error| format!("{}: {error}", path.display()))
}

fn parse(text: &str) -> Result<Settings, String> {
    toml::from_str(text).map_err(|error| error.to_string())
}

fn hex_color<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    let text = String::deserialize(deserializer)?;
    text.strip_prefix('#')
        .filter(|hex| hex.len() == 6)
        .and_then(|hex| u32::from_str_radix(hex, 16).ok())
        .ok_or_else(|| D::Error::custom(format!("`{text}` is not a color like `#1e222a`")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID: &str = r##"
        [font]
        family = "SF Mono"
        size = 14

        [colors]
        foreground = "#d8dee9"
        background = "#1e222a"

        [shell]
        program = "zsh"
        term = "xterm-256color"
    "##;

    #[test]
    fn reads_font() {
        let settings = parse(VALID).unwrap();

        let expected = Font {
            family: "SF Mono".into(),
            size: 14.0,
        };
        assert_eq!(settings.font, expected);
    }

    #[test]
    fn reads_colors() {
        let settings = parse(VALID).unwrap();

        let expected = Colors {
            foreground: 0xd8dee9,
            background: 0x1e222a,
        };
        assert_eq!(settings.colors, expected);
    }

    #[test]
    fn reads_shell() {
        let settings = parse(VALID).unwrap();

        let expected = Shell {
            program: "zsh".into(),
            term: "xterm-256color".into(),
        };
        assert_eq!(settings.shell, expected);
    }

    #[test]
    fn invalid_color_is_named() {
        let error = parse(&VALID.replace("#1e222a", "blue")).unwrap_err();

        assert!(error.contains("`blue` is not a color"), "{error}");
    }

    #[test]
    fn missing_value_is_named() {
        let error = parse(&VALID.replace("size = 14", "")).unwrap_err();

        assert!(error.contains("missing field `size`"), "{error}");
    }

    #[test]
    fn missing_file_is_named() {
        let error = load(Path::new("/missing/config.toml")).unwrap_err();

        assert!(error.contains("/missing/config.toml"), "{error}");
    }
}
