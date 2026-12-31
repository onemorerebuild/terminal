use async_channel::Sender;
use base64::{Engine, engine::general_purpose::STANDARD};
use libghostty_vt::effect::{
    ClipboardLocation, ClipboardRead, ClipboardReadError, ClipboardWrite, ClipboardWriteError,
    OnClipboardRead, OnClipboardWrite, Replied,
};

use crate::Effects;

/// What programs may do with the clipboard, and where their requests go.
pub struct Clipboard {
    pub programs_write: bool,
    pub programs_read: bool,
    pub requests: Sender<ClipboardRequest>,
}

#[derive(Debug)]
pub enum ClipboardRequest {
    /// `primary` is the selected text, the other one is the normal clipboard.
    Write {
        primary: bool,
        text: String,
    },
    Read(ClipboardQuestion),
}

/// A program waits for the text of the clipboard.
#[derive(Debug)]
pub struct ClipboardQuestion {
    pub primary: bool,
    empty_answer: Vec<u8>,
}

const ANSWER: &[u8] = b"\x1b]52;";

impl ClipboardQuestion {
    /// libghostty's empty answer, like `ESC ] 52 ; c ; ESC \`, holds everything but the text.
    pub(crate) fn from_empty_answer(reply: &[u8]) -> Option<Self> {
        let kind = *reply.strip_prefix(ANSWER)?.first()?;
        Some(Self {
            primary: kind != b'c',
            empty_answer: reply.to_vec(),
        })
    }

    /// The bytes for the shell.
    pub fn answer(&self, text: &str) -> Vec<u8> {
        let (start, end) = self.empty_answer.split_at(ANSWER.len() + "c;".len());
        [start, STANDARD.encode(text).as_bytes(), end].concat()
    }
}

impl OnClipboardWrite for Effects {
    fn on_clipboard_write<'t>(
        &mut self,
        _: &'t libghostty_vt::Terminal<'_>,
        write: ClipboardWrite<'t>,
    ) -> Replied {
        let primary = write.location() != ClipboardLocation::Standard;
        let mut contents = write.contents();
        // Nothing at all empties the clipboard.
        let text = if contents.len() == 0 {
            Some(String::new())
        } else {
            contents
                .find(|content| content.mime.starts_with(b"text/plain"))
                .map(|content| String::from_utf8_lossy(content.data).into_owned())
        };
        let result = match text {
            Some(text) => {
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = self
                    .clipboard
                    .try_send(ClipboardRequest::Write { primary, text });
                Ok(())
            }
            None => Err(ClipboardWriteError::Unsupported),
        };
        write.reply(result).finish()
    }
}

impl OnClipboardRead for Effects {
    fn on_clipboard_read<'t>(
        &mut self,
        _: &'t libghostty_vt::Terminal<'_>,
        read: ClipboardRead<'t>,
    ) -> Replied {
        // Only the window can read the clipboard, and it may be waiting for us. So the empty
        // answer is held back in `on_pty_write`, and filled in later. That only works for OSC 52: a
        // read with the clipboard protocol of kitty hears that we do not support it.
        read.reply(Err(ClipboardReadError::Unsupported)).finish()
    }
}
