use std::ops::{Deref, DerefMut};

use libghostty_vt::{
    error::Result,
    key::{Action, Encoder, Event, Key, Mods},
    screen::Screen,
};

use crate::{Scroll, Vt};

#[derive(Debug, Clone, Default)]
pub struct KeyPress {
    pub key: String,
    pub text: Option<String>,
    pub control: bool,
    pub alt: bool,
    pub shift: bool,
    pub platform: bool,
}

pub struct Keyboard {
    encoder: Encoder<'static>,
}

impl Keyboard {
    pub fn new() -> Result<Self> {
        Ok(Self {
            encoder: Encoder::new()?,
        })
    }

    /// The bytes are for a program without scrollback, which gets the wheel as arrow keys.
    pub fn scroll(
        &mut self,
        mut vt: impl DerefMut<Target = Vt>,
        scroll: Scroll,
    ) -> Result<Vec<u8>> {
        if let Scroll::Wheel(lines) = scroll
            && vt.scrollback.wheel_as_arrows
            && vt.terminal.active_screen()? == Screen::Alternate
        {
            let arrow = KeyPress {
                key: if lines < 0 { "up" } else { "down" }.into(),
                ..KeyPress::default()
            };
            return Ok(self.encode(vt, &arrow)?.repeat(lines.unsigned_abs()));
        }
        vt.scroll(scroll)?;
        Ok(Vec::new())
    }

    pub fn encode(&mut self, vt: impl Deref<Target = Vt>, press: &KeyPress) -> Result<Vec<u8>> {
        self.encoder.set_options_from_terminal(&vt.terminal);
        drop(vt);

        if self.program_takes_newer_codes()? {
            self.encode_as_pressed(press)
        } else {
            self.encode_as_pressed(&with_old_code(press))
        }
    }

    // Shift-tab has an old code, so any other code for it was asked for by the program.
    fn program_takes_newer_codes(&mut self) -> Result<bool> {
        let shift_tab = KeyPress {
            key: "tab".into(),
            shift: true,
            ..KeyPress::default()
        };
        Ok(self.encode_as_pressed(&shift_tab)? != b"\x1b[Z")
    }

    fn encode_as_pressed(&mut self, press: &KeyPress) -> Result<Vec<u8>> {
        let mut mods = Mods::empty();
        mods.set(Mods::CTRL, press.control);
        mods.set(Mods::ALT, press.alt);
        mods.set(Mods::SHIFT, press.shift);
        mods.set(Mods::SUPER, press.platform);

        let character = character(&press.key);
        let text = match &press.text {
            None if press.control => character.map(String::from),
            text => text.clone(),
        };

        let mut event = Event::new()?;
        event
            .set_action(Action::Press)
            .set_key(named_key(&press.key))
            .set_mods(mods)
            .set_utf8(text);
        if press.text.is_some() {
            event.set_consumed_mods(mods & Mods::SHIFT);
        }
        if let Some(character) = character {
            event.set_unshifted_codepoint(character);
        }

        let mut bytes = Vec::new();
        self.encoder.encode_to_vec(&event, &mut bytes)?;
        Ok(bytes)
    }
}

// Without the newer codes, ctrl-i is tab and ctrl-m is enter, also with shift or alt,
// and only the combinations with an old code keep shift or ctrl.
fn with_old_code(press: &KeyPress) -> KeyPress {
    let control_with_at_most_one = press.control && !(press.alt && press.shift) && !press.platform;
    let with_only_alt = |key: &str| KeyPress {
        key: key.into(),
        alt: press.alt,
        ..KeyPress::default()
    };
    let mut plain = press.clone();
    match press.key.as_str() {
        "i" if control_with_at_most_one => return with_only_alt("tab"),
        "m" if control_with_at_most_one => return with_only_alt("enter"),
        "enter" | "escape" => (plain.shift, plain.control) = (false, false),
        "tab" => (plain.shift, plain.control) = (press.shift && !press.alt, false),
        "backspace" => plain.shift = false,
        _ => {}
    }
    plain
}

fn character(key: &str) -> Option<char> {
    if key == "space" {
        return Some(' ');
    }
    let mut characters = key.chars();
    characters.next().filter(|_| characters.next().is_none())
}

fn named_key(key: &str) -> Key {
    match key {
        "enter" => Key::Enter,
        "backspace" => Key::Backspace,
        "tab" => Key::Tab,
        "escape" => Key::Escape,
        "space" => Key::Space,
        "up" => Key::ArrowUp,
        "down" => Key::ArrowDown,
        "left" => Key::ArrowLeft,
        "right" => Key::ArrowRight,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        "insert" => Key::Insert,
        "delete" => Key::Delete,
        "f1" => Key::F1,
        "f2" => Key::F2,
        "f3" => Key::F3,
        "f4" => Key::F4,
        "f5" => Key::F5,
        "f6" => Key::F6,
        "f7" => Key::F7,
        "f8" => Key::F8,
        "f9" => Key::F9,
        "f10" => Key::F10,
        "f11" => Key::F11,
        "f12" => Key::F12,
        _ => Key::Unidentified,
    }
}
