use libghostty_vt::{effect::ClipboardMime, error::Result, mode::Mode, paste::Options};

use crate::Vt;

/// When to ask before text with several lines is pasted.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PasteConfirm {
    Always,
    Never,
    /// Only when the program does not ask for pastes to be marked.
    Unsafe,
}

impl Vt {
    pub fn paste_needs_confirmation(&self, text: &str, confirm: PasteConfirm) -> Result<bool> {
        let several_lines = text.contains(['\n', '\r']);
        Ok(match confirm {
            PasteConfirm::Always => several_lines,
            PasteConfirm::Never => false,
            PasteConfirm::Unsafe => several_lines && !self.terminal.mode(Mode::BRACKETED_PASTE)?,
        })
    }

    /// The bytes for the shell go the same way as the replies.
    pub fn paste(&mut self, text: &str) -> Result<()> {
        // The question has been asked by now. Bytes that could end the paste are still replaced.
        let options = Options::new().with_allow_unsafe(true);
        let mimes = [ClipboardMime::new(b"text/plain")];
        self.terminal
            .paste(options, &mimes, |_, out| out.write_all(text.as_bytes()))?;
        Ok(())
    }
}
