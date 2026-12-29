mod frame;
mod shared;

use std::sync::mpsc::Sender;

use libghostty_vt::{Terminal, color::Rgb, effect::OnPtyWrite, error::Result};

pub use frame::{Camera, Cell, Frame, Position};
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
mod tests {
    use std::sync::mpsc::channel;

    use libghostty_vt::fmt::Formatter;

    use super::*;

    const COLORS: Colors = Colors {
        foreground: 0xd8dee9,
        background: 0x1e222a,
    };

    #[test]
    fn escape_codes_are_applied() {
        let mut vt = Vt::new(3, 20, COLORS, channel().0).unwrap();

        vt.write(b"\x1b[31mred\x1b[0m text\x1b[3;5Hmoved");

        assert_eq!(screen(&vt), "red text\n\n    moved");
    }

    #[test]
    fn lines_follow_the_width() {
        let mut vt = Vt::new(3, 10, COLORS, channel().0).unwrap();
        vt.write(b"0123456789");

        vt.resize(3, 5).unwrap();
        assert_eq!(screen(&vt), "01234\n56789");

        vt.resize(3, 10).unwrap();
        assert_eq!(screen(&vt), "0123456789");
    }

    #[test]
    fn cursor_position_is_answered() {
        let (sender, replies) = channel();
        let mut vt = Vt::new(3, 20, COLORS, sender).unwrap();

        vt.write(b"\x1b[2;5H\x1b[6n");

        assert_eq!(replies.try_recv().unwrap(), b"\x1b[2;5R");
    }

    #[test]
    fn frame_keeps_what_was_captured() {
        let mut vt = Vt::new(3, 20, COLORS, channel().0).unwrap();
        vt.write(b"\x1b[1;38;2;255;0;0mR\x1b[0mn");

        let frame = Camera::new().unwrap().capture(&vt).unwrap();
        vt.write(b"\x1b[Hnew text");

        let red = Cell {
            text: "R".into(),
            foreground: 0xff0000,
            background: COLORS.background,
            bold: true,
            italic: false,
            underline: false,
        };
        let normal = Cell {
            text: "n".into(),
            foreground: COLORS.foreground,
            bold: false,
            ..red.clone()
        };
        assert_eq!(frame.rows[0][..2], [red, normal]);
        assert_eq!((frame.rows.len(), frame.rows[0].len()), (3, 20));
        assert_eq!(frame.cursor, Some(Position { row: 0, column: 2 }));
    }

    #[test]
    fn inverse_swaps_colors() {
        let mut vt = Vt::new(3, 20, COLORS, channel().0).unwrap();
        vt.write(b"\x1b[7mx");

        let frame = Camera::new().unwrap().capture(&vt).unwrap();

        let cell = &frame.rows[0][0];
        assert_eq!(cell.foreground, COLORS.background);
        assert_eq!(cell.background, COLORS.foreground);
    }

    fn screen(vt: &Vt) -> String {
        let mut formatter = Formatter::new(&vt.terminal).unwrap();
        let mut buffer = vec![0; formatter.format_len().unwrap()];
        let length = formatter.format_buf(&mut buffer).unwrap();
        String::from_utf8(buffer[..length].to_vec()).unwrap()
    }
}
