mod alert;
mod clipboard;
mod focus;
mod frame;
mod keyboard;
mod link;
mod mouse;
mod paste;
mod search;
mod selection;
mod shared;

use std::sync::{Arc, mpsc::Sender};

use libghostty_vt::{
    Terminal,
    color::{PaletteIndex, Rgb},
    effect::{OnPtyWrite, OnRenderHold},
    error::Result,
    terminal::{CursorStyle, ScrollViewport},
};
use parking_lot::Mutex;

pub use alert::Alert;
pub use clipboard::{Clipboard, ClipboardQuestion, ClipboardRequest};
use frame::{Camera, Highlight, MatchColors};
pub use frame::{Capture, Cell, Cursor, CursorShape, Frame, Underline, UnderlineShape, capture};
pub use keyboard::{KeyPress, Keyboard};
pub use link::Link;
pub use mouse::{Mouse, MouseAction, MouseButton, MouseEvent};
pub use paste::PasteConfirm;
pub use search::Find;
pub use selection::{Pointer, Select, Selector};
pub use shared::SharedVt;

pub struct Vt {
    terminal: Terminal<'static>,
    camera: Arc<Mutex<Camera>>,
    scrollback: Scrollback,
}

pub struct Scrollback {
    pub lines: usize,
    pub bottom_on_typing: bool,
    pub bottom_on_output: bool,
    pub wheel_as_arrows: bool,
}

/// Negative lines go up, into the history.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Scroll {
    Wheel(isize),
    PageUp,
    PageDown,
    Top,
    Bottom,
}

pub struct Theme {
    pub foreground: u32,
    pub background: u32,
    pub palette: [u32; 16],
    pub cursor_color: u32,
    pub cursor_shape: CursorShape,
    pub cursor_blink: bool,
    pub selection: u32,
    pub selection_text: u32,
    pub search_match: u32,
    pub current_match: u32,
}

const USE_DEFAULT_CURSOR: &[u8] = b"\x1b[0 q";

/// No page of history in libghostty is larger than this.
const PAGE_BYTES: usize = 512 * 1024;

/// libghostty removes history in whole pages, until it is within the limit.
/// A page more than asked keeps at least the asked lines.
fn line_limit(lines: usize, columns: u16) -> usize {
    // A line takes 8 bytes, and 8 for each cell.
    let page_lines = PAGE_BYTES / (8 * (usize::from(columns) + 1));
    lines.saturating_add(page_lines)
}

struct Effects {
    replies: Sender<Vec<u8>>,
    clipboard: async_channel::Sender<ClipboardRequest>,
    camera: Arc<Mutex<Camera>>,
    alerts: async_channel::Sender<Alert>,
}

impl OnPtyWrite for Effects {
    fn on_pty_write<'t>(&mut self, _: &'t Terminal<'_>, reply: &'t [u8]) {
        // Only a question about the clipboard is answered like this.
        if let Some(question) = ClipboardQuestion::from_empty_answer(reply) {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = self.clipboard.try_send(ClipboardRequest::Read(question));
        } else {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = self.replies.send(reply.to_vec());
        }
    }
}

impl OnRenderHold for Effects {
    fn on_render_hold(&mut self, terminal: &Terminal<'_>, held: bool) {
        let mut camera = self.camera.lock();
        camera.release();
        if held {
            // A panic here stops the whole program. Without a hold we draw as usual.
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = camera.hold(terminal);
        }
    }
}

impl Vt {
    pub fn new(
        rows: u16,
        columns: u16,
        theme: Theme,
        scrollback: Scrollback,
        replies: Sender<Vec<u8>>,
        clipboard: Clipboard,
        alerts: async_channel::Sender<Alert>,
    ) -> Result<Self> {
        let mut terminal = Terminal::new(columns, rows)?;
        let selection = Highlight {
            background: color_from_u32(theme.selection),
            text: color_from_u32(theme.selection_text),
        };
        let match_colors = MatchColors {
            other: color_from_u32(theme.search_match),
            current: color_from_u32(theme.current_match),
        };
        let camera = Arc::new(Mutex::new(Camera::new(selection, match_colors)?));
        let mut effects = terminal
            .register_effects(Effects {
                replies,
                clipboard: clipboard.requests,
                camera: Arc::clone(&camera),
                alerts,
            })?
            .with_on_pty_write()?
            .with_on_render_hold()?
            .with_on_bell()?
            .with_on_desktop_notification()?;
        if clipboard.programs_write {
            effects = effects.with_on_clipboard_write()?;
        }
        if clipboard.programs_read {
            effects.with_on_clipboard_read()?;
        }
        let mut palette = terminal.color_palette()?;
        for (index, color) in (0..).zip(theme.palette) {
            palette.set(PaletteIndex(index), color_from_u32(color));
        }
        // Without this only 10,000 bytes are kept, however many lines are asked for.
        // A line limit of 0 still keeps a page, only 0 bytes keep nothing.
        let max_bytes = if scrollback.lines == 0 { 0 } else { usize::MAX };
        terminal
            .set_scrollback_max_bytes(Some(max_bytes))?
            .set_scrollback_max_lines(Some(line_limit(scrollback.lines, columns)))?;
        terminal
            .set_default_color_palette(Some(palette))?
            .set_default_fg_color(Some(color_from_u32(theme.foreground)))?
            .set_default_bg_color(Some(color_from_u32(theme.background)))?
            .set_default_cursor_color(Some(color_from_u32(theme.cursor_color)))?
            .set_default_cursor_style(CursorStyle::from(theme.cursor_shape))?
            .enable_default_cursor_blink(theme.cursor_blink)?;
        terminal.vt_write(USE_DEFAULT_CURSOR);
        Ok(Self {
            terminal,
            camera,
            scrollback,
        })
    }

    pub fn write(&mut self, bytes: &[u8]) {
        self.terminal.vt_write(bytes);
        if self.scrollback.bottom_on_output {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = self.terminal.scroll_viewport(ScrollViewport::Bottom);
        }
    }

    /// `None` when the program has not set one.
    pub fn title(&self) -> Result<Option<String>> {
        let title = self.terminal.title()?;
        Ok((!title.is_empty()).then(|| String::from_utf8_lossy(title).into_owned()))
    }

    pub fn typed(&mut self) {
        if self.scrollback.bottom_on_typing {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = self.terminal.scroll_viewport(ScrollViewport::Bottom);
        }
    }

    fn scroll(&mut self, scroll: Scroll) -> Result<()> {
        let page = self.terminal.rows()? as isize;
        self.terminal.scroll_viewport(match scroll {
            Scroll::Wheel(lines) => ScrollViewport::Delta(lines),
            Scroll::PageUp => ScrollViewport::Delta(-page),
            Scroll::PageDown => ScrollViewport::Delta(page),
            // `ScrollViewport::Top` stays at the top, also when there is no history yet.
            Scroll::Top => ScrollViewport::Delta(-(self.terminal.scrollback_rows()? as isize)),
            Scroll::Bottom => ScrollViewport::Bottom,
        })
    }

    pub fn resize(&mut self, rows: u16, columns: u16) -> Result<()> {
        // Narrower pages hold more lines: the limit has to fit both widths while resizing.
        let narrowest = columns.min(self.terminal.cols()?);
        self.limit_lines(narrowest)?;
        self.terminal.resize(columns, rows, 0, 0)?;
        self.limit_lines(columns)
    }

    fn limit_lines(&mut self, columns: u16) -> Result<()> {
        let limit = line_limit(self.scrollback.lines, columns);
        self.terminal.set_scrollback_max_lines(Some(limit))?;
        Ok(())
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
