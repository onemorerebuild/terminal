use std::{fs, path::Path};

use serde::{Deserialize, Deserializer, de::Error};

#[derive(Debug, Deserialize)]
pub struct Settings {
    pub font: Font,
    pub colors: Colors,
    pub cursor: Cursor,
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
pub struct Cursor {
    pub shape: CursorShape,
    #[serde(deserialize_with = "hex_color")]
    pub color: u32,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CursorShape {
    Block,
    Bar,
    Underline,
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
mod tests;
