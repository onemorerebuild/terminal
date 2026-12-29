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

    fn screen(vt: &Vt) -> String {
        let mut formatter = Formatter::new(&vt.terminal).unwrap();
        let mut buffer = vec![0; formatter.format_len().unwrap()];
        let length = formatter.format_buf(&mut buffer).unwrap();
        String::from_utf8(buffer[..length].to_vec()).unwrap()
    }
}
