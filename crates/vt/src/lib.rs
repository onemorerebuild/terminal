use libghostty_vt::{Terminal, error::Result};

pub struct Vt {
    terminal: Terminal<'static>,
}

impl Vt {
    pub fn new(rows: u16, columns: u16) -> Result<Self> {
        Ok(Self {
            terminal: Terminal::new(columns, rows)?,
        })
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
    use libghostty_vt::fmt::Formatter;

    use super::*;

    #[test]
    fn escape_codes_are_applied() {
        let mut vt = Vt::new(3, 20).unwrap();

        vt.write(b"\x1b[31mred\x1b[0m text\x1b[3;5Hmoved");

        assert_eq!(screen(&vt), "red text\n\n    moved");
    }

    #[test]
    fn lines_follow_the_width() {
        let mut vt = Vt::new(3, 10).unwrap();
        vt.write(b"0123456789");

        vt.resize(3, 5).unwrap();
        assert_eq!(screen(&vt), "01234\n56789");

        vt.resize(3, 10).unwrap();
        assert_eq!(screen(&vt), "0123456789");
    }

    fn screen(vt: &Vt) -> String {
        let mut formatter = Formatter::new(&vt.terminal).unwrap();
        let mut buffer = vec![0; formatter.format_len().unwrap()];
        let length = formatter.format_buf(&mut buffer).unwrap();
        String::from_utf8(buffer[..length].to_vec()).unwrap()
    }
}
