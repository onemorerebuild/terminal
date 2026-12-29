use libghostty_vt::{error::Result, focus::Event, mode::Mode};

use crate::Vt;

impl Vt {
    /// The bytes are empty when the program does not ask for them.
    pub fn focus(&self, active: bool) -> Result<Vec<u8>> {
        if !self.terminal.mode(Mode::FOCUS_EVENT)? {
            return Ok(Vec::new());
        }
        let event = if active { Event::Gained } else { Event::Lost };
        let mut bytes = [0; 8];
        let length = event.encode(&mut bytes)?;
        Ok(bytes[..length].to_vec())
    }
}
