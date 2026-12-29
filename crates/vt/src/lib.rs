use std::sync::mpsc::Sender;

use libghostty_vt::{Terminal, effect::OnPtyWrite, error::Result};

pub struct Vt {
    terminal: Terminal<'static>,
}

struct Replies(Sender<Vec<u8>>);

impl OnPtyWrite for Replies {
    fn on_pty_write<'t>(&mut self, _: &'t Terminal<'_>, reply: &'t [u8]) {
        let _ = self.0.send(reply.to_vec());
    }
}

impl Vt {
    pub fn new(rows: u16, columns: u16, replies: Sender<Vec<u8>>) -> Result<Self> {
        let mut terminal = Terminal::new(columns, rows)?;
        terminal
            .register_effects(Replies(replies))?
            .with_on_pty_write()?;
        Ok(Self { terminal })
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.terminal.vt_write(bytes);
    }

    pub fn resize(&mut self, rows: u16, columns: u16) -> Result<()> {
        self.terminal.resize(columns, rows, 0, 0)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use libghostty_vt::fmt::Formatter;

    use super::*;

    #[test]
    fn escape_codes_are_applied() {
        let mut vt = Vt::new(3, 20, channel().0).unwrap();

        vt.write(b"\x1b[31mred\x1b[0m text\x1b[3;5Hmoved");

        assert_eq!(screen(&vt), "red text\n\n    moved");
    }

    #[test]
    fn lines_follow_the_width() {
        let mut vt = Vt::new(3, 10, channel().0).unwrap();
        vt.write(b"0123456789");

        vt.resize(3, 5).unwrap();
        assert_eq!(screen(&vt), "01234\n56789");

        vt.resize(3, 10).unwrap();
        assert_eq!(screen(&vt), "0123456789");
    }

    #[test]
    fn cursor_position_is_answered() {
        let (sender, replies) = channel();
        let mut vt = Vt::new(3, 20, sender).unwrap();

        vt.write(b"\x1b[2;5H\x1b[6n");

        assert_eq!(replies.try_recv().unwrap(), b"\x1b[2;5R");
    }

    fn screen(vt: &Vt) -> String {
        let mut formatter = Formatter::new(&vt.terminal).unwrap();
        let mut buffer = vec![0; formatter.format_len().unwrap()];
        let length = formatter.format_buf(&mut buffer).unwrap();
        String::from_utf8(buffer[..length].to_vec()).unwrap()
    }
}
