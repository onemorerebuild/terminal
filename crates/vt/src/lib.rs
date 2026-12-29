mod frame;
mod keyboard;
mod shared;

use std::sync::mpsc::Sender;

use libghostty_vt::{Terminal, color::Rgb, effect::OnPtyWrite, error::Result};

pub use frame::{Camera, Cell, Frame, Position};
pub use keyboard::{KeyPress, Keyboard};
pub use shared::SharedVt;

pub struct Vt {
    terminal: Terminal<'static>,
}

pub struct Colors {
    pub foreground: u32,
    pub background: u32,
}

struct Replies(Sender<Vec<u8>>);

impl OnPtyWrite for Replies {
    fn on_pty_write<'t>(&mut self, _: &'t Terminal<'_>, reply: &'t [u8]) {
        let _ = self.0.send(reply.to_vec());
    }
}

impl Vt {
    pub fn new(rows: u16, columns: u16, colors: Colors, replies: Sender<Vec<u8>>) -> Result<Self> {
        let mut terminal = Terminal::new(columns, rows)?;
        terminal
            .register_effects(Replies(replies))?
            .with_on_pty_write()?;
        terminal
            .set_default_fg_color(Some(color_from_u32(colors.foreground)))?
            .set_default_bg_color(Some(color_from_u32(colors.background)))?;
        Ok(Self { terminal })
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
