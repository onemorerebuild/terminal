use std::ops::Deref;

use libghostty_vt::{
    error::Result,
    key::Mods,
    mouse::{Action, Button, Encoder, EncoderSize, Event, Position},
};

use crate::Vt;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MouseButton {
    Left,
    Middle,
    Right,
    WheelUp,
    WheelDown,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MouseAction {
    Press,
    Release,
    Drag,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MouseEvent {
    pub action: MouseAction,
    pub button: MouseButton,
    pub row: u16,
    pub column: u16,
    pub control: bool,
    pub alt: bool,
    pub shift: bool,
}

pub struct Mouse {
    encoder: Encoder<'static>,
}

impl Mouse {
    pub fn new() -> Result<Self> {
        let mut encoder = Encoder::new()?;
        encoder.set_track_last_cell(true);
        Ok(Self { encoder })
    }

    /// The bytes are empty for an event the program does not ask for.
    pub fn encode(&mut self, vt: impl Deref<Target = Vt>, event: &MouseEvent) -> Result<Vec<u8>> {
        let terminal = &vt.terminal;
        // The position is in cells, so a cell is one pixel.
        let size = EncoderSize {
            screen_width: terminal.cols()?.into(),
            screen_height: terminal.rows()?.into(),
            cell_width: 1,
            cell_height: 1,
            ..EncoderSize::default()
        };
        self.encoder.set_options_from_terminal(terminal);
        drop(vt);
        self.encoder.set_size(size)?;

        let mut mods = Mods::empty();
        mods.set(Mods::CTRL, event.control);
        mods.set(Mods::ALT, event.alt);
        mods.set(Mods::SHIFT, event.shift);

        let mut encoded = Event::new()?;
        encoded
            .set_action(match event.action {
                MouseAction::Press => Action::Press,
                MouseAction::Release => Action::Release,
                MouseAction::Drag => Action::Motion,
            })
            .set_button(Some(match event.button {
                MouseButton::Left => Button::Left,
                MouseButton::Middle => Button::Middle,
                MouseButton::Right => Button::Right,
                MouseButton::WheelUp => Button::Four,
                MouseButton::WheelDown => Button::Five,
            }))
            .set_mods(mods)
            .set_position(Position {
                x: event.column.into(),
                y: event.row.into(),
            });

        let mut bytes = Vec::new();
        self.encoder.encode_to_vec(&encoded, &mut bytes)?;
        Ok(bytes)
    }
}

impl Vt {
    // The modes can still say yes after a program stopped asking. The encoder knows better, and
    // every program that asks gets a left click.
    pub fn program_takes_mouse(&self) -> Result<bool> {
        let mut click = Event::new()?;
        click
            .set_action(Action::Press)
            .set_button(Some(Button::Left));
        let mut bytes = Vec::new();
        Encoder::new()?
            .set_options_from_terminal(&self.terminal)
            .encode_to_vec(&click, &mut bytes)?;
        Ok(!bytes.is_empty())
    }
}
