mod frame;
mod keyboard;
mod shared;

use std::{
    sync::{Arc, mpsc::Sender},
    time::Instant,
};

use libghostty_vt::{
    Terminal,
    color::{PaletteIndex, Rgb},
    effect::{OnPtyWrite, OnRenderHold},
    error::Result,
    terminal::CursorStyle,
};
use parking_lot::Mutex;

pub use frame::{Camera, Capture, Cell, Cursor, CursorShape, Frame, Underline, UnderlineShape};
pub use keyboard::{KeyPress, Keyboard};
pub use shared::SharedVt;

pub struct Vt {
    terminal: Terminal<'static>,
    held_since: Arc<Mutex<Option<Instant>>>,
}

pub struct Theme {
    pub foreground: u32,
    pub background: u32,
    pub palette: [u32; 16],
    pub cursor_color: u32,
    pub cursor_shape: CursorShape,
}

const USE_DEFAULT_CURSOR: &[u8] = b"\x1b[0 q";

struct Effects {
    replies: Sender<Vec<u8>>,
    held_since: Arc<Mutex<Option<Instant>>>,
}

impl OnPtyWrite for Effects {
    fn on_pty_write<'t>(&mut self, _: &'t Terminal<'_>, reply: &'t [u8]) {
        let _ = self.replies.send(reply.to_vec());
    }
}

impl OnRenderHold for Effects {
    fn on_render_hold(&mut self, _: &Terminal<'_>, held: bool) {
        *self.held_since.lock() = held.then(Instant::now);
    }
}

impl Vt {
    pub fn new(rows: u16, columns: u16, theme: Theme, replies: Sender<Vec<u8>>) -> Result<Self> {
        let mut terminal = Terminal::new(columns, rows)?;
        let held_since = Arc::default();
        terminal
            .register_effects(Effects {
                replies,
                held_since: Arc::clone(&held_since),
            })?
            .with_on_pty_write()?
            .with_on_render_hold()?;
        let mut palette = terminal.color_palette()?;
        for (index, color) in (0..).zip(theme.palette) {
            palette.set(PaletteIndex(index), color_from_u32(color));
        }
        terminal
            .set_default_color_palette(Some(palette))?
            .set_default_fg_color(Some(color_from_u32(theme.foreground)))?
            .set_default_bg_color(Some(color_from_u32(theme.background)))?
            .set_default_cursor_color(Some(color_from_u32(theme.cursor_color)))?
            .set_default_cursor_style(CursorStyle::from(theme.cursor_shape))?;
        terminal.vt_write(USE_DEFAULT_CURSOR);
        Ok(Self {
            terminal,
            held_since,
        })
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.terminal.vt_write(bytes);
    }

    pub fn resize(&mut self, rows: u16, columns: u16) -> Result<()> {
        self.terminal.resize(columns, rows, 0, 0)
    }
}

fn color_from_u32(color: u32) -> Rgb {
    let [_, r, g, b] = color.to_be_bytes();
    Rgb { r, g, b }
}

fn color_to_u32(color: Rgb) -> u32 {
    u32::from_be_bytes([0, color.r, color.g, color.b])
}

#[cfg(test)]
mod tests;
