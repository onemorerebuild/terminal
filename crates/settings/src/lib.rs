use std::{fs, path::Path};

use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Settings {
    pub font: Font,
}

#[derive(Debug, Deserialize, PartialEq)]
pub struct Font {
    pub family: String,
    pub size: f32,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_font() {
        let settings = parse("[font]\nfamily = \"SF Mono\"\nsize = 14").unwrap();

        let expected = Font {
            family: "SF Mono".into(),
            size: 14.0,
        };
        assert_eq!(settings.font, expected);
    }

    #[test]
    fn missing_value_is_named() {
        let error = parse("[font]\nfamily = \"SF Mono\"").unwrap_err();

        assert!(error.contains("missing field `size`"), "{error}");
    }

    #[test]
    fn missing_file_is_named() {
        let error = load(Path::new("/missing/config.toml")).unwrap_err();

        assert!(error.contains("/missing/config.toml"), "{error}");
    }
}
