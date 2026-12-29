use std::ops::Deref;

use libghostty_vt::{
    error::Result,
    key::Mods,
    mode::Mode,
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

    /// `None` when the program does not ask for the mouse. The bytes can be empty, for an event
    /// the program did not ask for.
    pub fn encode(
        &mut self,
        vt: impl Deref<Target = Vt>,
        event: &MouseEvent,
    ) -> Result<Option<Vec<u8>>> {
        let terminal = &vt.terminal;
        let asked = terminal.mode(Mode::X10_MOUSE)?
            || terminal.mode(Mode::NORMAL_MOUSE)?
            || terminal.mode(Mode::BUTTON_MOUSE)?
            || terminal.mode(Mode::ANY_MOUSE)?;
        if !asked {
            return Ok(None);
        }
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
        Ok(Some(bytes))
    }
}
