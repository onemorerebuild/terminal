use std::{fs, io, num::NonZeroU64, path::Path, process::Command};

use serde::{Deserialize, Deserializer, de::Error};
use toml::de::{DeTable, DeValue, Deserializer as TomlDeserializer};

const DEFAULTS: &str = include_str!("../../../config.toml");

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub window: Window,
    pub font: Font,
    pub colors: Colors,
    pub cursor: Cursor,
    pub shell: Shell,
    pub drawing: Drawing,
    pub scrollback: Scrollback,
    pub selection: Selection,
    pub paste: Paste,
    pub clipboard: Clipboard,
    pub keyboard: Keyboard,
    pub mouse: Mouse,
    pub links: Links,
    pub search: Search,
    pub notifications: Notifications,
    pub shortcuts: Shortcuts,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Window {
    pub title: String,
    pub title_from_programs: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Font {
    pub family: String,
    #[serde(deserialize_with = "positive")]
    pub size: f32,
    #[serde(deserialize_with = "positive")]
    pub underline_thickness: f32,
    pub faint: f32,
    pub step: f32,
    pub draw_boxes: bool,
    pub ligatures: bool,
    pub ligature_under_cursor: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Colors {
    #[serde(deserialize_with = "hex_color")]
    pub foreground: u32,
    #[serde(deserialize_with = "hex_color")]
    pub background: u32,
    #[serde(deserialize_with = "hex_colors")]
    pub normal: [u32; 8],
    #[serde(deserialize_with = "hex_colors")]
    pub bright: [u32; 8],
    #[serde(deserialize_with = "hex_color")]
    pub selection: u32,
    #[serde(deserialize_with = "hex_color")]
    pub selection_text: u32,
    #[serde(rename = "match", deserialize_with = "hex_color")]
    pub search_match: u32,
    #[serde(rename = "match_current", deserialize_with = "hex_color")]
    pub current_match: u32,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Cursor {
    pub shape: CursorShape,
    #[serde(deserialize_with = "hex_color")]
    pub color: u32,
    pub inactive: InactiveCursor,
    pub blink: bool,
    pub blink_milliseconds: NonZeroU64,
    #[serde(deserialize_with = "positive")]
    pub thickness: f32,
}

/// The cursor in a window that is not active.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum InactiveCursor {
    Hollow,
    Same,
    Hidden,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum CursorShape {
    Block,
    Bar,
    Underline,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Shell {
    pub program: String,
    pub term: String,
    pub close_on_exit: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Drawing {
    pub wait_milliseconds: u64,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Scrollback {
    pub lines: usize,
    pub wheel_lines: u16,
    pub bottom_on_typing: bool,
    pub bottom_on_output: bool,
    pub wheel_as_arrows: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Selection {
    pub copy_on_select: bool,
    pub clear_on_typing: bool,
    pub word_separators: String,
    pub scroll_milliseconds: NonZeroU64,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Paste {
    pub confirm: PasteConfirm,
    pub middle_click: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PasteConfirm {
    Always,
    Never,
    Unsafe,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Clipboard {
    pub programs_write: bool,
    pub programs_read: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Keyboard {
    pub ctrl_bracket_is_escape: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Mouse {
    pub programs: bool,
    pub select_modifier: Modifier,
    pub hide_while_typing: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Modifier {
    Ctrl,
    Alt,
    Shift,
    Super,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Links {
    pub modifier: LinkModifier,
    pub open_with: String,
}

/// Held down, the mouse points at links. `None` needs no key.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum LinkModifier {
    Ctrl,
    Alt,
    Shift,
    Super,
    None,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Search {
    pub ignore_case: bool,
    pub bottom_on_close: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Notifications {
    pub bell: Bell,
    pub bell_command: String,
    pub programs: bool,
    pub when_active: bool,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Bell {
    Attention,
    Command,
    Nothing,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Shortcuts {
    #[serde(deserialize_with = "shortcuts")]
    pub font_larger: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub font_smaller: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub font_reset: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub page_up: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub page_down: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub top: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub bottom: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub copy: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub paste: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub search: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub search_previous: Vec<Shortcut>,
    #[serde(deserialize_with = "shortcuts")]
    pub search_next: Vec<Shortcut>,
}

#[derive(Debug, Default)]
pub struct Shortcut {
    pub key: String,
    pub control: bool,
    pub alt: bool,
    pub shift: bool,
    pub platform: bool,
}

/// A `named` file must exist, the `usual` one need not.
pub fn load(named: Option<&Path>, usual: &Path) -> Result<Settings, String> {
    let path = named.unwrap_or(usual);
    let text = match fs::read_to_string(path) {
        Err(error) if named.is_none() && error.kind() == io::ErrorKind::NotFound => {
            Ok(String::new())
        }
        text => text,
    };
    text.map_err(|error| error.to_string())
        .and_then(|text| parse(&text))
        .map_err(|error| format!("{}: {error}", path.display()))
}

/// `monospace` is the font that the system has chosen for it.
pub fn installed_font(family: &str) -> Result<String, String> {
    if family == "monospace" {
        return fontconfig("fc-match", &[family, "--format=%{family[0]}"]);
    }
    let installed = fontconfig("fc-list", &["--format=%{family}\n"])?;
    family_with_name(&installed, family)
        .map(Into::into)
        .ok_or_else(|| format!("font `{family}` is not installed"))
}

fn family_with_name<'a>(installed: &'a str, name: &str) -> Option<&'a str> {
    installed
        .lines()
        .find(|names| names.split(',').any(|other| other == name))?
        .split(',')
        .next()
}

fn fontconfig(program: &str, arguments: &[&str]) -> Result<String, String> {
    let output = Command::new(program)
        .args(arguments)
        .output()
        .map_err(|error| format!("{program}: {error}"))?;
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn parse(text: &str) -> Result<Settings, String> {
    let mut settings = DeTable::parse(DEFAULTS).map_err(|error| error.to_string())?;
    let user = DeTable::parse(text).map_err(|error| error.to_string())?;
    overlay(settings.get_mut(), user.into_inner());
    Settings::deserialize(TomlDeserializer::from(settings)).map_err(|mut error| {
        error.set_input(Some(text));
        error.to_string()
    })
}

fn overlay<'a>(defaults: &mut DeTable<'a>, user: DeTable<'a>) {
    for (key, mut value) in user {
        match (
            defaults.get_mut(&key).map(|default| default.get_mut()),
            value.get_mut(),
        ) {
            (Some(DeValue::Table(defaults)), DeValue::Table(user)) => {
                overlay(defaults, std::mem::take(user));
            }
            _ => {
                defaults.insert(key, value);
            }
        }
    }
}

fn positive<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f32, D::Error> {
    let number = f32::deserialize(deserializer)?;
    if number > 0. {
        Ok(number)
    } else {
        Err(D::Error::custom(format!("`{number}` is not larger than 0")))
    }
}

fn shortcuts<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Shortcut>, D::Error> {
    Vec::<String>::deserialize(deserializer)?
        .iter()
        .map(|text| parse_shortcut(text).map_err(D::Error::custom))
        .collect()
}

fn parse_shortcut(text: &str) -> Result<Shortcut, String> {
    let mut modifiers: Vec<&str> = text.split('-').collect();
    let key = modifiers.pop().unwrap_or_default();
    let mut shortcut = Shortcut {
        key: key_name(key)?,
        ..Default::default()
    };
    for modifier in modifiers {
        match modifier {
            "ctrl" => shortcut.control = true,
            "alt" => shortcut.alt = true,
            "shift" => shortcut.shift = true,
            "super" => shortcut.platform = true,
            _ => return Err(format!("unknown modifier `{modifier}` in `{text}`")),
        }
    }
    // The window reports `+`, not shift and `=`.
    if shortcut.shift && matches!(shortcut.key.as_bytes(), [key] if !key.is_ascii_lowercase()) {
        return Err(format!(
            "`shift` only works with a letter or a named key, not in `{text}`"
        ));
    }
    Ok(shortcut)
}

fn key_name(name: &str) -> Result<String, String> {
    match name {
        "plus" => Ok("+".into()),
        "minus" => Ok("-".into()),
        "equal" => Ok("=".into()),
        // The names the window reports for the number pad.
        "numpad_plus" => Ok("add".into()),
        "numpad_minus" => Ok("subtract".into()),
        "space" | "enter" | "backspace" | "tab" | "escape" | "up" | "down" | "left" | "right"
        | "home" | "end" | "pageup" | "pagedown" | "insert" | "delete" | "f1" | "f2" | "f3"
        | "f4" | "f5" | "f6" | "f7" | "f8" | "f9" | "f10" | "f11" | "f12" => Ok(name.into()),
        _ if matches!(name.as_bytes(), [b'!'..=b'@' | b'['..=b'~']) => Ok(name.into()),
        _ => Err(format!("unknown key name `{name}`")),
    }
}

fn hex_color<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    parse_color(&String::deserialize(deserializer)?).map_err(D::Error::custom)
}

fn hex_colors<'de, D: Deserializer<'de>>(deserializer: D) -> Result<[u32; 8], D::Error> {
    let colors = <[String; 8]>::deserialize(deserializer)?;
    let mut parsed = [0; 8];
    for (parsed, text) in parsed.iter_mut().zip(&colors) {
        *parsed = parse_color(text).map_err(D::Error::custom)?;
    }
    Ok(parsed)
}

fn parse_color(text: &str) -> Result<u32, String> {
    text.strip_prefix('#')
        .filter(|hex| hex.len() == 6 && hex.chars().all(|digit| digit.is_ascii_hexdigit()))
        .and_then(|hex| u32::from_str_radix(hex, 16).ok())
        .ok_or_else(|| format!("`{text}` is not a color like `#1e222a`"))
}

#[cfg(test)]
mod tests;
