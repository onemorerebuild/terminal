use std::{borrow::Cow, iter, ops::Range, slice, time::Duration};

mod boxes;
mod question;

use async_channel::Receiver;
use gpui::{
    App, BorderStyle, Bounds, ClipboardItem, ContentMask, Context, CursorHideMode, DispatchPhase,
    Entity, FocusHandle, Font, Hsla, KeyDownEvent, Keystroke, Modifiers, MouseButton,
    MouseDownEvent, MouseExitEvent, MouseMoveEvent, MouseUpEvent, PathBuilder, Pixels, Point,
    PromptLevel, ScrollDelta, ScrollEvent, ShapedLine, Size, SystemNotification, Task, TextAlign,
    TextRun, TitlebarOptions, UnderlineStyle, Window, WindowOptions, canvas, div, fill, font,
    outline, point, prelude::*, px, rgb, size,
};
use vt::{
    Alert, Capture, Cell, ClipboardRequest, Cursor, CursorShape, Find, Frame, KeyPress, Link,
    MouseAction, MouseEvent, Pointer, Scroll, Select, Underline, UnderlineShape,
};

// The desktop knows the window and its notifications by this name.
const APP_ID: &str = "terminal";

// GPUI reports one notch of a wheel as this many lines.
const LINES_PER_NOTCH: f32 = 3.;

pub struct Style {
    /// Shown as long as the program gives none.
    pub title: String,
    pub font_family: String,
    pub font_size: f32,
    pub underline_thickness: f32,
    pub faint: f32,
    /// Draw lines, blocks and arrows ourselves instead of with the font.
    pub draw_boxes: bool,
    /// Draw characters such as `->` as one shape, if the font can.
    pub ligatures: bool,
    pub ligature_under_cursor: bool,
    pub foreground: u32,
    pub background: u32,
    pub selection: u32,
    pub inactive_cursor: InactiveCursor,
    /// Of the bar and the underline.
    pub cursor_thickness: f32,
    /// The time the cursor is shown, and then hidden.
    pub blink_interval: Duration,
    pub font_step: f32,
    pub wheel_lines: f32,
    pub copy_on_select: bool,
    /// The time between two lines while dragging past the edge.
    pub autoscroll_interval: Duration,
    pub middle_click_paste: bool,
    pub ctrl_bracket_is_escape: bool,
    pub select_modifier: Modifier,
    pub hide_pointer_while_typing: bool,
    /// Held down, the mouse points at links. `None` needs no key.
    pub link_modifier: Option<Modifier>,
    pub bell: Bell,
    /// Show the notifications of programs.
    pub program_notifications: bool,
    /// Also ring and notify when the window is active.
    pub alert_when_active: bool,
    pub shortcuts: Shortcuts,
}

#[derive(Clone, Copy)]
pub enum Bell {
    Attention,
    Command,
    Nothing,
}

/// The cursor in a window that is not active.
#[derive(Clone, Copy)]
pub enum InactiveCursor {
    Hollow,
    Same,
    Hidden,
}

impl InactiveCursor {
    fn apply(self, cursor: Option<Cursor>) -> Option<Cursor> {
        match self {
            Self::Hollow => cursor.map(|cursor| Cursor {
                shape: CursorShape::Hollow,
                ..cursor
            }),
            Self::Same => cursor,
            Self::Hidden => None,
        }
    }
}

/// Held down, the mouse selects, also in a program that asks for the mouse.
#[derive(Clone, Copy)]
pub enum Modifier {
    Control,
    Alt,
    Shift,
    Platform,
}

impl Modifier {
    fn held(self, modifiers: Modifiers) -> bool {
        match self {
            Self::Control => modifiers.control,
            Self::Alt => modifiers.alt,
            Self::Shift => modifiers.shift,
            Self::Platform => modifiers.platform,
        }
    }
}

pub struct Shortcuts {
    pub font_larger: Vec<Shortcut>,
    pub font_smaller: Vec<Shortcut>,
    pub font_reset: Vec<Shortcut>,
    pub page_up: Vec<Shortcut>,
    pub page_down: Vec<Shortcut>,
    pub top: Vec<Shortcut>,
    pub bottom: Vec<Shortcut>,
    pub copy: Vec<Shortcut>,
    pub paste: Vec<Shortcut>,
    pub search: Vec<Shortcut>,
    pub search_previous: Vec<Shortcut>,
    pub search_next: Vec<Shortcut>,
}

pub struct Shortcut {
    pub key: String,
    pub control: bool,
    pub alt: bool,
    pub shift: bool,
    pub platform: bool,
}

impl Shortcut {
    fn matches(&self, keystroke: &Keystroke) -> bool {
        let modifiers = keystroke.modifiers;
        self.key == keystroke.key
            && self.control == modifiers.control
            && self.alt == modifiers.alt
            && self.shift == modifiers.shift
            && self.platform == modifiers.platform
    }
}

fn pressed(shortcuts: &[Shortcut], keystroke: &Keystroke) -> bool {
    shortcuts.iter().any(|shortcut| shortcut.matches(keystroke))
}

// In older terminals ctrl-[ and escape are one key.
fn as_typed(keystroke: &Keystroke, ctrl_bracket_is_escape: bool) -> Cow<'_, Keystroke> {
    if ctrl_bracket_is_escape && keystroke.key == "[" && keystroke.modifiers == Modifiers::control()
    {
        Cow::Owned(Keystroke {
            key: "escape".into(),
            ..Keystroke::default()
        })
    } else {
        Cow::Borrowed(keystroke)
    }
}

#[derive(Clone, Copy, PartialEq)]
pub struct GridSize {
    pub rows: u16,
    pub columns: u16,
}

pub struct Session {
    pub capture: Box<dyn FnMut() -> Capture>,
    /// The title the program asks for.
    pub title: Box<dyn FnMut() -> Option<String>>,
    pub resize: Box<dyn FnMut(GridSize)>,
    pub press_key: Box<dyn FnMut(KeyPress)>,
    pub scroll: Box<dyn FnMut(Scroll)>,
    pub find: Box<dyn FnMut(Find)>,
    pub program_takes_mouse: Box<dyn FnMut() -> bool>,
    pub mouse: Box<dyn FnMut(MouseEvent)>,
    /// Told when the window becomes active or inactive.
    pub focus: Box<dyn FnMut(bool)>,
    /// Returns whether ticks are needed to scroll along.
    pub select: Box<dyn FnMut(Select) -> bool>,
    pub selected_text: Box<dyn FnMut() -> Option<String>>,
    pub paste_needs_confirmation: Box<dyn FnMut(&str) -> bool>,
    pub paste: Box<dyn FnMut(&str)>,
    /// The link at a row and column.
    pub link: Box<dyn FnMut(u16, u16) -> Option<Link>>,
    pub open_link: Box<dyn FnMut(&str)>,
    /// What programs want from the clipboard.
    pub clipboard: Receiver<ClipboardRequest>,
    pub answer_clipboard: Box<dyn FnMut(Vec<u8>)>,
    /// What programs want the user to notice.
    pub alerts: Receiver<Alert>,
    pub run_bell_command: Box<dyn FnMut()>,
    pub redraw: Receiver<()>,
    pub exit: Receiver<()>,
}

#[derive(Clone)]
struct TextStyle {
    font: Font,
    font_size: Pixels,
    underline_thickness: Pixels,
    faint: f32,
    draw_boxes: bool,
    ligatures: bool,
    ligature_under_cursor: bool,
}

struct TerminalView {
    configured_title: String,
    /// The title the window has now.
    title: String,
    text: TextStyle,
    foreground: u32,
    background: u32,
    /// What the search field holds, while it is open.
    search: Option<String>,
    inactive_cursor: InactiveCursor,
    cursor_thickness: Pixels,
    blink_interval: Duration,
    /// Runs while the cursor blinks.
    blink: Option<Task<()>>,
    blinked_off: bool,
    size: Option<GridSize>,
    configured_font_size: Pixels,
    font_step: Pixels,
    wheel_lines: f32,
    /// The part of a step the wheel has turned, but not scrolled yet.
    wheel_rest: f32,
    copy_on_select: bool,
    middle_click_paste: bool,
    ctrl_bracket_is_escape: bool,
    select_modifier: Modifier,
    link_modifier: Option<Modifier>,
    bell: Bell,
    program_notifications: bool,
    alert_when_active: bool,
    /// The cell the mouse was in when it last moved.
    mouse_cell: Option<(u16, u16)>,
    /// The cell and link the left button went down on.
    pressed_link: Option<((u16, u16), String)>,
    /// The buttons the program has seen go down.
    held: Vec<vt::MouseButton>,
    /// A key held since the paste question must not reach the program.
    ignore_repeats: bool,
    /// Where the mouse was last, while its button selects.
    selecting: Option<Pointer>,
    autoscroll: Option<Task<()>>,
    autoscroll_interval: Duration,
    shortcuts: Shortcuts,
    session: Option<Session>,
    wake: Option<Task<()>>,
    focus: FocusHandle,
}

impl TerminalView {
    fn start(
        &mut self,
        start: impl FnOnce(GridSize) -> Session,
        size: GridSize,
        window: &Window,
        cx: &mut Context<Self>,
    ) {
        let session = start(size);
        redraw_when_told(session.redraw.clone(), window, cx);
        close_when_told(session.exit.clone(), window, cx);
        serve_clipboard(session.clipboard.clone(), cx);
        alert_when_told(session.alerts.clone(), window, cx);
        self.size = Some(size);
        self.session = Some(session);
        cx.notify();
    }

    fn capture(&mut self, cx: &mut Context<Self>) -> Option<Frame> {
        let capture = (self.session.as_mut()?.capture)();
        self.wake = capture.busy.map(|left| redraw_after(left, cx));
        Some(capture.frame)
    }

    fn blink(&mut self, frame: &mut Frame, window: &Window, cx: &mut Context<Self>) {
        let blinking = window.is_window_active() && frame.cursor.is_some_and(|c| c.blinking);
        if !blinking {
            self.show_cursor();
            return;
        }
        if self.blink.is_none() {
            self.blink = Some(toggle_cursor(self.blink_interval, cx));
        }
        if self.blinked_off {
            frame.cursor = None;
        }
    }

    // The next frame starts a new blink, so typing keeps the cursor in view.
    fn show_cursor(&mut self) {
        self.blink = None;
        self.blinked_off = false;
    }

    fn follow_title(&mut self, window: &mut Window) {
        let Some(session) = &mut self.session else {
            return;
        };
        let title = (session.title)().unwrap_or_else(|| self.configured_title.clone());
        if title != self.title {
            window.set_window_title(&title);
            self.title = title;
        }
    }

    fn activation_changed(&mut self, window: &Window, cx: &mut Context<Self>) {
        if let Some(session) = &mut self.session {
            (session.focus)(window.is_window_active());
        }
        cx.notify();
    }

    fn resize(&mut self, size: GridSize) {
        if let Some(session) = &mut self.session
            && self.size != Some(size)
        {
            (session.resize)(size);
            self.size = Some(size);
        }
    }

    fn key_down(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if event.is_held && self.ignore_repeats {
            return;
        }
        self.ignore_repeats = false;
        let keystroke = as_typed(&event.keystroke, self.ctrl_bracket_is_escape);
        if self.search_key(&keystroke, cx) {
        } else if let Some(font_size) = self.shortcut_font_size(&keystroke) {
            // A font without a size has no cells to count.
            if font_size > px(0.) {
                self.text.font_size = font_size;
                self.resize(self.grid_size(window));
                cx.notify();
            }
        } else if pressed(&self.shortcuts.copy, &keystroke) {
            self.copy(cx);
        } else if pressed(&self.shortcuts.paste, &keystroke) {
            self.paste(cx.read_from_clipboard(), window, cx);
        } else if let Some(scroll) = self.shortcut_scroll(&keystroke) {
            self.scroll(scroll, cx);
        } else if self.search.is_some() {
            self.type_in_search(&keystroke, cx);
        } else if let Some(session) = &mut self.session {
            let modifiers = keystroke.modifiers;
            (session.press_key)(KeyPress {
                key: keystroke.key.clone(),
                text: keystroke.key_char.clone(),
                control: modifiers.control,
                alt: modifiers.alt,
                shift: modifiers.shift,
                platform: modifiers.platform,
            });
            self.show_cursor();
            // Typing can scroll to the bottom, also when the program shows nothing.
            cx.notify();
        }
    }

    // Returns whether the key opens, steers or closes the search.
    fn search_key(&mut self, keystroke: &Keystroke, cx: &mut Context<Self>) -> bool {
        if pressed(&self.shortcuts.search, keystroke) {
            self.search.get_or_insert_default();
        } else if self.search.is_none() {
            return false;
        } else if keystroke.key == "escape" {
            self.search = None;
            self.find(Find::Close);
        } else if pressed(&self.shortcuts.search_previous, keystroke) {
            self.find(Find::Previous);
        } else if pressed(&self.shortcuts.search_next, keystroke) {
            self.find(Find::Next);
        } else {
            return false;
        }
        cx.notify();
        true
    }

    // While searching no key goes to the shell.
    fn type_in_search(&mut self, keystroke: &Keystroke, cx: &mut Context<Self>) {
        let modifiers = keystroke.modifiers;
        let Some(text) = &mut self.search else {
            return;
        };
        if keystroke.key == "backspace" {
            text.pop();
        } else if let Some(typed) = &keystroke.key_char
            && !(modifiers.control || modifiers.platform)
            && !typed.chars().any(char::is_control)
        {
            text.push_str(typed);
        } else {
            return;
        }
        self.find_text(cx);
    }

    fn find_text(&mut self, cx: &mut Context<Self>) {
        if let Some(text) = self.search.clone() {
            self.find(Find::Text(text));
            cx.notify();
        }
    }

    fn find(&mut self, find: Find) {
        if let Some(session) = &mut self.session {
            (session.find)(find);
        }
    }

    // Over the last row, at the right, so the grid does not change.
    fn search_field(&self, text: &str) -> impl IntoElement {
        let space = self.text.font_size / 2.;
        div()
            .absolute()
            .bottom_0()
            .right_0()
            .min_w(self.text.font_size * 12.)
            .px(space)
            .bg(rgb(self.background))
            .border_1()
            .border_color(rgb(self.foreground))
            .text_color(rgb(self.foreground))
            .font_family(self.text.font.family.clone())
            .text_size(self.text.font_size)
            .occlude()
            .child(format!("{text}▏"))
    }

    fn wheel(&mut self, event: &ScrollEvent, window: &Window, cx: &mut Context<Self>) {
        let for_program = self.is_for_program(event.modifiers);
        // A program chooses itself how far one notch scrolls.
        let steps_per_notch = if for_program { 1. } else { self.wheel_lines };
        let steps = match event.delta {
            ScrollDelta::Lines(delta) => delta.y / LINES_PER_NOTCH * steps_per_notch,
            ScrollDelta::Pixels(delta) => delta.y / cell_size(&self.text, window).height,
        };
        let turned = self.wheel_rest + steps;
        self.wheel_rest = turned.fract();
        // The wheel counts up as positive, scrolling counts it as negative.
        let whole = -turned.trunc() as isize;
        if for_program {
            self.wheel_to_program(whole, event, window);
        } else if whole != 0 {
            self.scroll(Scroll::Wheel(whole), cx);
        }
    }

    fn is_for_program(&mut self, modifiers: Modifiers) -> bool {
        !self.select_modifier.held(modifiers)
            && self
                .session
                .as_mut()
                .is_some_and(|session| (session.program_takes_mouse)())
    }

    fn wheel_to_program(&mut self, steps: isize, event: &ScrollEvent, window: &Window) {
        let button = if steps < 0 {
            vt::MouseButton::WheelUp
        } else {
            vt::MouseButton::WheelDown
        };
        let (position, modifiers) = (event.position, event.modifiers);
        for _ in 0..steps.unsigned_abs() {
            self.report(MouseAction::Press, button, position, modifiers, window);
        }
    }

    fn report(
        &mut self,
        action: MouseAction,
        button: vt::MouseButton,
        position: Point<Pixels>,
        modifiers: Modifiers,
        window: &Window,
    ) {
        let Some(at) = self.pointer(position, window) else {
            return;
        };
        let Some(session) = &mut self.session else {
            return;
        };
        (session.mouse)(MouseEvent {
            action,
            button,
            row: at.row,
            column: at.column,
            control: modifiers.control,
            alt: modifiers.alt,
            shift: modifiers.shift,
        });
    }

    fn scroll(&mut self, scroll: Scroll, cx: &mut Context<Self>) {
        if let Some(session) = &mut self.session {
            (session.scroll)(scroll);
            cx.notify();
        }
    }

    fn mouse_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let Some(button) = program_button(event.button) else {
            return;
        };
        let for_program = self.is_for_program(event.modifiers);
        if event.button == MouseButton::Left {
            self.pressed_link = self.link_under(event.position, event.modifiers, window);
            if for_program && self.pressed_link.is_some() {
                return;
            }
        }
        if for_program {
            let (position, modifiers) = (event.position, event.modifiers);
            self.report(MouseAction::Press, button, position, modifiers, window);
            self.held.push(button);
        } else if event.button == MouseButton::Left {
            self.start_selecting(event, window, cx);
        } else if event.button == MouseButton::Middle && self.middle_click_paste {
            self.paste(cx.read_from_primary(), window, cx);
        }
    }

    fn cell_under(&self, position: Point<Pixels>, window: &Window) -> Option<(u16, u16)> {
        let grid = self.size?;
        let cell = cell_size(&self.text, window);
        let (column, row) = (position.x / cell.width, position.y / cell.height);
        let inside = column >= 0. && row >= 0.;
        let (column, row) = (column as u16, row as u16);
        (inside && row < grid.rows && column < grid.columns).then_some((row, column))
    }

    fn link_key_held(&self, modifiers: Modifiers) -> bool {
        self.link_modifier.is_none_or(|key| key.held(modifiers))
    }

    fn link_at(&mut self, (row, column): (u16, u16)) -> Option<Link> {
        (self.session.as_mut()?.link)(row, column)
    }

    fn link_under(
        &mut self,
        position: Point<Pixels>,
        modifiers: Modifiers,
        window: &Window,
    ) -> Option<((u16, u16), String)> {
        if !self.link_key_held(modifiers) {
            return None;
        }
        let cell = self.cell_under(position, window)?;
        Some((cell, self.link_at(cell)?.address))
    }

    fn underline_link(&mut self, frame: &mut Frame, window: &Window) {
        if !window.is_window_hovered()
            || window.has_active_prompt()
            || !self.link_key_held(window.modifiers())
        {
            return;
        }
        let Some(cell) = self.cell_under(window.mouse_position(), window) else {
            return;
        };
        for (row, column) in self.link_at(cell).map_or_else(Vec::new, |link| link.cells) {
            let cell = frame
                .rows
                .get_mut(usize::from(row))
                .and_then(|cells| cells.get_mut(usize::from(column)));
            if let Some(cell) = cell {
                cell.underline.get_or_insert(Underline {
                    shape: UnderlineShape::Straight,
                    color: None,
                });
            }
        }
    }

    fn start_selecting(&mut self, event: &MouseDownEvent, window: &Window, cx: &mut Context<Self>) {
        let at = self.pointer(event.position, window);
        self.selecting = at;
        if let Some(at) = at {
            let clicks = event.click_count;
            self.select(Select::Press { at, clicks }, cx);
        }
    }

    fn mouse_move(&mut self, event: &MouseMoveEvent, window: &Window, cx: &mut Context<Self>) {
        let cell = self.cell_under(event.position, window);
        if cell != self.mouse_cell {
            self.mouse_cell = cell;
            // Also without the key: an underline can need removing.
            cx.notify();
        }
        if let Some(button) = event.pressed_button.and_then(program_button)
            && self.held.contains(&button)
        {
            let (position, modifiers) = (event.position, event.modifiers);
            self.report(MouseAction::Drag, button, position, modifiers, window);
            return;
        }
        if self.selecting.is_none() || event.pressed_button != Some(MouseButton::Left) {
            return;
        }
        let at = self.pointer(event.position, window);
        self.selecting = at;
        if let Some(at) = at {
            if !self.select(Select::Drag(at), cx) {
                self.autoscroll = None;
            } else if self.autoscroll.is_none() {
                self.autoscroll = Some(scroll_along(self.autoscroll_interval, cx));
            }
        }
    }

    fn mouse_up(&mut self, event: &MouseUpEvent, window: &Window, cx: &mut Context<Self>) {
        if event.button == MouseButton::Left
            && let Some(pressed) = self.pressed_link.take()
            && event.click_count == 1
            && self
                .link_under(event.position, event.modifiers, window)
                .as_ref()
                == Some(&pressed)
            && let Some(session) = &mut self.session
        {
            (session.open_link)(&pressed.1);
        }
        if let Some(button) = program_button(event.button)
            && let Some(index) = self.held.iter().position(|held| *held == button)
        {
            self.held.remove(index);
            let (position, modifiers) = (event.position, event.modifiers);
            self.report(MouseAction::Release, button, position, modifiers, window);
        } else if event.button == MouseButton::Left && self.selecting.take().is_some() {
            self.autoscroll = None;
            if self.copy_on_select {
                self.copy(cx);
            }
            // The selected text is what the middle mouse button pastes.
            if let Some(text) = self.selected_text() {
                cx.write_to_primary(ClipboardItem::new_string(text));
            }
        }
    }

    fn paste(&mut self, item: Option<ClipboardItem>, window: &mut Window, cx: &mut Context<Self>) {
        let Some(text) = item.and_then(|item| item.text()) else {
            return;
        };
        if let Some(search) = &mut self.search {
            search.extend(text.chars().filter(|character| !character.is_control()));
            self.find_text(cx);
            return;
        }
        let Some(session) = &mut self.session else {
            return;
        };
        if !(session.paste_needs_confirmation)(&text) {
            self.send_paste(&text, cx);
            return;
        }
        self.ignore_repeats = true;
        let answers = ["Paste", "Cancel"];
        let message = "Paste several lines?";
        let answer = window.prompt(PromptLevel::Warning, message, None, &answers, cx);
        cx.spawn(async move |view, cx| {
            if answer.await == Ok(0) {
                #[expect(clippy::let_underscore_must_use, reason = "#134")]
                let _ = view.update(cx, |view, cx| view.send_paste(&text, cx));
            }
        })
        .detach();
    }

    fn send_paste(&mut self, text: &str, cx: &mut Context<Self>) {
        if let Some(session) = &mut self.session {
            (session.paste)(text);
            self.show_cursor();
            cx.notify();
        }
    }

    fn select(&mut self, select: Select, cx: &mut Context<Self>) -> bool {
        let Some(session) = &mut self.session else {
            return false;
        };
        cx.notify();
        (session.select)(select)
    }

    fn selected_text(&mut self) -> Option<String> {
        (self.session.as_mut()?.selected_text)()
    }

    fn copy(&mut self, cx: &mut Context<Self>) {
        if let Some(text) = self.selected_text() {
            cx.write_to_clipboard(ClipboardItem::new_string(text));
        }
    }

    fn clipboard_request(&mut self, request: ClipboardRequest, cx: &mut Context<Self>) {
        match request {
            ClipboardRequest::Write { primary, text } => {
                let item = ClipboardItem::new_string(text);
                if primary {
                    cx.write_to_primary(item);
                } else {
                    cx.write_to_clipboard(item);
                }
            }
            ClipboardRequest::Read(question) => {
                let item = if question.primary {
                    cx.read_from_primary()
                } else {
                    cx.read_from_clipboard()
                };
                let text = item.and_then(|item| item.text()).unwrap_or_default();
                if let Some(session) = &mut self.session {
                    (session.answer_clipboard)(question.answer(&text));
                }
            }
        }
    }

    fn alert(&mut self, alert: Alert, window: &Window, cx: &mut Context<Self>) {
        if window.is_window_active() && !self.alert_when_active {
            return;
        }
        match alert {
            Alert::Bell => match self.bell {
                // On Wayland `request_attention` does nothing. Asking to be activated without a
                // recent key press is how a window asks for attention there.
                Bell::Attention => window.activate_window(),
                Bell::Command => {
                    if let Some(session) = &mut self.session {
                        (session.run_bell_command)();
                    }
                }
                Bell::Nothing => {}
            },
            Alert::Notification { title, body } => {
                if self.program_notifications {
                    let title = if title.is_empty() {
                        self.title.clone()
                    } else {
                        title
                    };
                    cx.show_system_notification(SystemNotification {
                        tag: APP_ID.into(),
                        title: title.into(),
                        body: without_markup(&body).into(),
                        actions: Vec::new(),
                    });
                }
            }
        }
    }

    fn pointer(&self, position: Point<Pixels>, window: &Window) -> Option<Pointer> {
        let grid = self.size?;
        let cell = cell_size(&self.text, window);
        let columns = position.x / cell.width;
        let column = (columns.max(0.) as u16).min(grid.columns - 1);
        let row = ((position.y / cell.height).max(0.) as u16).min(grid.rows - 1);

        Some(Pointer {
            row,
            column,
            across: (columns - f32::from(column)).clamp(0., 1.),
            y: f32::from(position.y),
            window_height: f32::from(window.viewport_size().height),
        })
    }

    fn shortcut_scroll(&self, keystroke: &Keystroke) -> Option<Scroll> {
        let shortcuts = &self.shortcuts;
        if pressed(&shortcuts.page_up, keystroke) {
            Some(Scroll::PageUp)
        } else if pressed(&shortcuts.page_down, keystroke) {
            Some(Scroll::PageDown)
        } else if pressed(&shortcuts.top, keystroke) {
            Some(Scroll::Top)
        } else if pressed(&shortcuts.bottom, keystroke) {
            Some(Scroll::Bottom)
        } else {
            None
        }
    }

    fn shortcut_font_size(&self, keystroke: &Keystroke) -> Option<Pixels> {
        let shortcuts = &self.shortcuts;
        if pressed(&shortcuts.font_larger, keystroke) {
            Some(self.text.font_size + self.font_step)
        } else if pressed(&shortcuts.font_smaller, keystroke) {
            Some(self.text.font_size - self.font_step)
        } else if pressed(&shortcuts.font_reset, keystroke) {
            Some(self.configured_font_size)
        } else {
            None
        }
    }

    fn grid_size(&self, window: &Window) -> GridSize {
        let cell = cell_size(&self.text, window);
        let viewport = window.viewport_size();

        GridSize {
            rows: ((viewport.height / cell.height) as u16).max(1),
            columns: ((viewport.width / cell.width) as u16).max(1),
        }
    }
}

impl Render for TerminalView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let mut frame = self.capture(cx);
        let mut apart = None;
        if let Some(frame) = &mut frame {
            self.underline_link(frame, window);
            if !window.is_window_active() {
                frame.cursor = self.inactive_cursor.apply(frame.cursor);
            }
            // Before blinking, so the characters stay apart while the cursor is off.
            apart = frame.cursor.filter(|_| !self.text.ligature_under_cursor);
            self.blink(frame, window, cx);
        }
        let text = self.text.clone();
        let thickness = self.cursor_thickness;
        let view = cx.entity();

        div()
            .size_full()
            .bg(rgb(self.background))
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|view, event, window, cx| view.key_down(event, window, cx)))
            .on_scroll(cx.listener(|view, event, window, cx| view.wheel(event, window, cx)))
            .on_modifiers_changed(cx.listener(|_, _, _, cx| cx.notify()))
            .on_any_mouse_down(
                cx.listener(|view, event, window, cx| view.mouse_down(event, window, cx)),
            )
            .child(
                canvas(
                    |_, _, _| {},
                    move |bounds, _, window, cx| {
                        follow_mouse(view, window);
                        if let Some(frame) = frame {
                            draw_frame(&frame, &text, apart, thickness, bounds, window, cx);
                        }
                    },
                )
                .size_full(),
            )
            .children(self.search.as_deref().map(|text| self.search_field(text)))
            // The question does not stop the mouse itself.
            .when(window.has_active_prompt(), |terminal| {
                terminal.child(div().absolute().inset_0().occlude())
            })
    }
}

// An element only hears the mouse above itself, and a drag goes on outside the window.
fn follow_mouse(view: Entity<TerminalView>, window: &mut Window) {
    window.on_mouse_event({
        let view = view.clone();
        move |event: &MouseMoveEvent, phase, window, cx| {
            if phase == DispatchPhase::Bubble {
                view.update(cx, |view, cx| view.mouse_move(event, window, cx));
            }
        }
    });
    window.on_mouse_event({
        let view = view.clone();
        move |_: &MouseExitEvent, _, _, cx| view.update(cx, |_, cx| cx.notify())
    });
    window.on_mouse_event(move |event: &MouseUpEvent, phase, window, cx| {
        if phase == DispatchPhase::Bubble {
            view.update(cx, |view, cx| view.mouse_up(event, window, cx));
        }
    });
}

fn program_button(button: MouseButton) -> Option<vt::MouseButton> {
    match button {
        MouseButton::Left => Some(vt::MouseButton::Left),
        MouseButton::Middle => Some(vt::MouseButton::Middle),
        MouseButton::Right => Some(vt::MouseButton::Right),
        MouseButton::Navigate(_) => None,
    }
}

fn draw_frame(
    frame: &Frame,
    text: &TextStyle,
    apart: Option<Cursor>,
    cursor_thickness: Pixels,
    bounds: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let size = cell_size(text, window);
    draw_backgrounds(frame, size, bounds, window);
    if let Some(cursor) = &frame.cursor {
        draw_cursor(cursor, cursor_thickness, size, bounds, window);
    }

    for (row, cells) in frame.rows.iter().enumerate() {
        let apart = apart
            .filter(|cursor| usize::from(cursor.row) == row)
            .map(|cursor| usize::from(cursor.column));
        for columns in text_runs(cells, text.ligatures, apart, |columns| {
            in_shape(&cells[columns], text, window)
        }) {
            let cell = &cells[columns.start];
            if cell.text.is_empty() || cell.hidden {
                continue;
            }
            if text.draw_boxes {
                let color = text_color(frame, row, columns.start, text.faint);
                let area = grid_area(row, columns.clone(), size, bounds, window);
                if draw_box(&cell.text, color, size, area, window) {
                    continue;
                }
            }
            let origin =
                bounds.origin + point(size.width * columns.start as f32, size.height * row as f32);
            let colors: Vec<Hsla> = columns
                .clone()
                .map(|column| text_color(frame, row, column, text.faint))
                .collect();
            let one_color = colors.iter().all(|color| *color == colors[0]);
            let mut column = columns.start;
            // A block cursor gives one cell of a shape another color: each color paints its part.
            for part in colors.chunk_by(|left, right| left == right) {
                let area = grid_area(row, column..column + part.len(), size, bounds, window);
                column += part.len();
                let line = shape(&cells[columns.clone()], part[0], text, window);
                let mask = (!one_color).then_some(ContentMask { bounds: area });
                window.with_content_mask(mask, |window| {
                    #[expect(clippy::unwrap_used, reason = "#134")]
                    line.paint(origin, size.height, TextAlign::Left, None, window, cx)
                        .unwrap();
                });
            }
        }
    }
    draw_lines(frame, text, size, bounds, window);
}

// Returns whether the character is one we draw ourselves.
fn draw_box(
    text: &str,
    color: Hsla,
    cell: Size<Pixels>,
    area: Bounds<Pixels>,
    window: &mut Window,
) -> bool {
    let scale = window.scale_factor();
    // From the cell before rounding, so all lines are equally thick.
    let light = (f32::from(cell.width) * scale / 8.).round().max(1.);
    let width = (f32::from(area.size.width) * scale).round();
    let height = (f32::from(area.size.height) * scale).round();
    let Some(shapes) = boxes::shapes(text, width, height, light) else {
        return false;
    };
    let at = |(x, y): (f32, f32)| area.origin + point(px(x / scale), px(y / scale));
    for shape in shapes {
        let path = match shape {
            boxes::Shape::Rectangle {
                left,
                top,
                right,
                bottom,
                opacity,
            } => {
                let bounds = Bounds::from_corners(at((left, top)), at((right, bottom)));
                window.paint_quad(fill(bounds, color.opacity(opacity)));
                continue;
            }
            boxes::Shape::Polygon(corners) => {
                let mut path = PathBuilder::fill();
                let corners: Vec<_> = corners.into_iter().map(at).collect();
                path.add_polygon(&corners, true);
                path
            }
            boxes::Shape::Arc {
                from,
                bend_start,
                control,
                bend_end,
                to,
            } => {
                let mut path = PathBuilder::stroke(px(light / scale));
                path.move_to(at(from));
                path.line_to(at(bend_start));
                path.curve_to(at(bend_end), at(control));
                path.line_to(at(to));
                path
            }
        };
        #[expect(clippy::unwrap_used, reason = "#134")]
        window.paint_path(path.build().unwrap(), color);
    }
    true
}

// The columns that are shaped together. A cursor in a shape takes only that shape apart.
fn text_runs(
    cells: &[Cell],
    ligatures: bool,
    apart: Option<usize>,
    in_shape: impl Fn(Range<usize>) -> Vec<bool>,
) -> Vec<Range<usize>> {
    let mut column = 0;
    cells
        .chunk_by(|left, right| ligatures && joins(left, right))
        .flat_map(|run| {
            let columns = column..column + run.len();
            column = columns.end;
            match apart {
                Some(at) if columns.len() > 1 && columns.contains(&at) => {
                    take_apart(columns.clone(), at, &in_shape(columns))
                }
                _ => vec![columns],
            }
        })
        .collect()
}

fn take_apart(columns: Range<usize>, at: usize, in_shape: &[bool]) -> Vec<Range<usize>> {
    let (before, after) = in_shape.split_at(at - columns.start);
    if !after[0] {
        return vec![columns];
    }
    let start = at - before.iter().rev().take_while(|shaped| **shaped).count();
    let end = at + after.iter().take_while(|shaped| **shaped).count();
    iter::once(columns.start..start)
        .chain((start..end).map(|column| column..column + 1))
        .chain(iter::once(end..columns.end))
        .filter(|columns| !columns.is_empty())
        .collect()
}

// The font gives a character in a shape another glyph than it has on its own.
fn in_shape(cells: &[Cell], text: &TextStyle, window: &Window) -> Vec<bool> {
    let glyph = |line: &ShapedLine, index: usize| {
        let mut glyphs = line.runs.iter().flat_map(|run| run.glyphs.iter());
        glyphs.find(|glyph| glyph.index == index).map(|g| g.id)
    };
    let together = shape(cells, Hsla::default(), text, window);
    cells
        .iter()
        .enumerate()
        .map(|(index, cell)| {
            let alone = shape(slice::from_ref(cell), Hsla::default(), text, window);
            glyph(&together, index) != glyph(&alone, 0)
        })
        .collect()
}

fn shape(cells: &[Cell], color: Hsla, text: &TextStyle, window: &Window) -> ShapedLine {
    let characters: String = cells.iter().map(|cell| cell.text.as_str()).collect();
    let run = TextRun {
        len: characters.len(),
        font: cell_font(&cells[0], &text.font),
        color,
        background_color: None,
        underline: None,
        strikethrough: None,
    };
    window
        .text_system()
        .shape_line(characters.into(), text.font_size, &[run], None)
}

// Fonts make ligatures of punctuation. Other characters stay in their own cell.
fn joins(left: &Cell, right: &Cell) -> bool {
    let punctuation = |cell: &Cell| {
        !cell.hidden && matches!(cell.text.as_bytes(), [byte] if byte.is_ascii_punctuation())
    };
    let style = |cell: &Cell| {
        (
            cell.foreground,
            cell.background,
            cell.bold,
            cell.italic,
            cell.faint,
        )
    };
    punctuation(left) && punctuation(right) && style(left) == style(right)
}

fn cell_font(cell: &Cell, font: &Font) -> Font {
    let mut font = font.clone();
    if cell.bold {
        font = font.bold();
    }
    if cell.italic {
        font = font.italic();
    }
    font
}

fn text_color(frame: &Frame, row: usize, column: usize, faint: f32) -> Hsla {
    let cell = &frame.rows[row][column];
    let block = frame.cursor.filter(|cursor| {
        cursor.shape == CursorShape::Block
            && cursor.row as usize == row
            && cursor_columns(cursor).contains(&column)
    });
    let (color, behind) = match block {
        Some(cursor) => (cell.background, cursor.color),
        None => (cell.foreground, cell.background),
    };
    if cell.faint {
        rgb(behind).blend(rgb(color).alpha(faint)).into()
    } else {
        rgb(color).into()
    }
}

#[derive(Clone, Copy, PartialEq)]
struct Lines {
    underline: Option<(UnderlineShape, Hsla)>,
    strikethrough: Option<Hsla>,
}

// Neighbours with the same lines are drawn as one, so waves and dashes do not restart in each cell.
fn draw_lines(
    frame: &Frame,
    text: &TextStyle,
    cell: Size<Pixels>,
    bounds: Bounds<Pixels>,
    window: &mut Window,
) {
    for (row, cells) in frame.rows.iter().enumerate() {
        let lines: Vec<Lines> = cells
            .iter()
            .enumerate()
            .map(|(column, cell)| {
                let color = text_color(frame, row, column, text.faint);
                Lines {
                    underline: cell.underline.filter(|_| !cell.hidden).map(|underline| {
                        let own = underline.color.map(|color| rgb(color).into());
                        (underline.shape, own.unwrap_or(color))
                    }),
                    strikethrough: (cell.struck_through && !cell.hidden).then_some(color),
                }
            })
            .collect();

        let mut column = 0;
        for run in lines.chunk_by(|left, right| left == right) {
            let columns = column..column + run.len();
            column = columns.end;
            let area = grid_area(row, columns, cell, bounds, window);
            if let Some((shape, color)) = run[0].underline {
                draw_underline(shape, color, text.underline_thickness, area, window);
            }
            if let Some(color) = run[0].strikethrough {
                let middle = (area.size.height - text.underline_thickness) / 2.;
                draw_line(area, middle, text.underline_thickness, color, window);
            }
        }
    }
}

fn draw_underline(
    shape: UnderlineShape,
    color: Hsla,
    thickness: Pixels,
    area: Bounds<Pixels>,
    window: &mut Window,
) {
    // The lowest three thicknesses of the cell: room for a wave or two lines.
    let top = area.size.height - thickness * 3.;
    let middle = top + thickness;
    let bottom = middle + thickness;
    match shape {
        UnderlineShape::Straight => draw_line(area, middle, thickness, color, window),
        UnderlineShape::Double => {
            draw_line(area, top, thickness, color, window);
            draw_line(area, bottom, thickness, color, window);
        }
        UnderlineShape::Curly => window.paint_underline(
            area.origin + point(px(0.), top),
            area.size.width,
            &UnderlineStyle {
                thickness,
                color: Some(color),
                wavy: true,
            },
        ),
        UnderlineShape::Dotted => {
            draw_dashes(area, middle, thickness, thickness, color, window);
        }
        UnderlineShape::Dashed => {
            draw_dashes(area, middle, thickness, thickness * 3., color, window);
        }
    }
}

fn draw_dashes(
    area: Bounds<Pixels>,
    top: Pixels,
    thickness: Pixels,
    length: Pixels,
    color: Hsla,
    window: &mut Window,
) {
    let mut left = area.left();
    while left < area.right() {
        let dash = Bounds::new(
            point(left, area.top()),
            size(length.min(area.right() - left), area.size.height),
        );
        draw_line(dash, top, thickness, color, window);
        left += length + thickness;
    }
}

fn draw_line(
    area: Bounds<Pixels>,
    top: Pixels,
    thickness: Pixels,
    color: Hsla,
    window: &mut Window,
) {
    let line = Bounds::new(
        area.origin + point(px(0.), top),
        size(area.size.width, thickness),
    );
    window.paint_quad(fill(line, color));
}

fn draw_backgrounds(
    frame: &Frame,
    cell: Size<Pixels>,
    bounds: Bounds<Pixels>,
    window: &mut Window,
) {
    for (row, cells) in frame.rows.iter().enumerate() {
        let mut column = 0;
        for run in cells.chunk_by(|left, right| left.background == right.background) {
            let columns = column..column + run.len();
            column = columns.end;
            let area = grid_area(row, columns, cell, bounds, window);
            window.paint_quad(fill(area, rgb(run[0].background)));
        }
    }
}

fn cursor_columns(cursor: &Cursor) -> Range<usize> {
    let (column, width) = match cursor.shape {
        CursorShape::Block | CursorShape::Hollow => {
            (cursor.character_column, cursor.character_width)
        }
        CursorShape::Bar | CursorShape::Underline => (cursor.column, 1),
    };
    usize::from(column)..usize::from(column + width)
}

fn draw_cursor(
    cursor: &Cursor,
    thickness: Pixels,
    cell: Size<Pixels>,
    bounds: Bounds<Pixels>,
    window: &mut Window,
) {
    let columns = cursor_columns(cursor);
    let mut area = grid_area(cursor.row as usize, columns, cell, bounds, window);
    match cursor.shape {
        CursorShape::Block => {}
        CursorShape::Bar => area.size.width = thickness,
        CursorShape::Underline => {
            area.origin.y += area.size.height - thickness;
            area.size.height = thickness;
        }
        CursorShape::Hollow => {
            window.paint_quad(outline(area, rgb(cursor.color), BorderStyle::Solid));
            return;
        }
    }
    window.paint_quad(fill(area, rgb(cursor.color)));
}

fn grid_area(
    row: usize,
    columns: Range<usize>,
    cell: Size<Pixels>,
    bounds: Bounds<Pixels>,
    window: &Window,
) -> Bounds<Pixels> {
    let scale = window.scale_factor();
    let on_whole_pixel = |position: Pixels| (position * scale).round() / scale;
    let corner = |row: usize, column: usize| {
        bounds.origin
            + point(
                on_whole_pixel(cell.width * column as f32),
                on_whole_pixel(cell.height * row as f32),
            )
    };
    Bounds::from_corners(corner(row, columns.start), corner(row + 1, columns.end))
}

fn cell_size(style: &TextStyle, window: &Window) -> Size<Pixels> {
    let text = window.text_system();
    let font = text.resolve_font(&style.font);

    Size {
        #[expect(clippy::unwrap_used, reason = "#134")]
        width: text.ch_advance(font, style.font_size).unwrap(),
        height: text.ascent(font, style.font_size) - text.descent(font, style.font_size),
    }
}

#[expect(clippy::too_many_lines, reason = "#162")]
pub fn run(style: Style, start: impl FnOnce(GridSize) -> Session + 'static) {
    gpui_platform::application().run(move |cx: &mut App| {
        cx.set_cursor_hide_mode(if style.hide_pointer_while_typing {
            CursorHideMode::OnTyping
        } else {
            CursorHideMode::Never
        });
        cx.set_app_identity(APP_ID, APP_ID);
        question::use_our_own(
            question::Style {
                font: font(style.font_family.clone()),
                font_size: px(style.font_size),
                foreground: style.foreground,
                background: style.background,
                selection: style.selection,
                ctrl_bracket_is_escape: style.ctrl_bracket_is_escape,
            },
            cx,
        );
        let options = WindowOptions {
            app_id: Some(APP_ID.into()),
            titlebar: Some(TitlebarOptions {
                title: Some(style.title.clone().into()),
                ..Default::default()
            }),
            ..Default::default()
        };
        let window = cx.open_window(options, move |window, cx| {
            cx.new(|cx| {
                let focus = cx.focus_handle();
                focus.focus(window, cx);
                // The desktop decides the real size before the first frame.
                cx.on_next_frame(window, |view: &mut TerminalView, window, cx| {
                    view.start(start, view.grid_size(window), window, cx);
                });
                cx.observe_window_bounds(window, |view, window, _| {
                    view.resize(view.grid_size(window));
                })
                .detach();
                cx.observe_window_activation(window, |view, window, cx| {
                    view.activation_changed(window, cx);
                })
                .detach();
                TerminalView {
                    configured_title: style.title.clone(),
                    title: style.title,
                    text: TextStyle {
                        font: font(style.font_family),
                        font_size: px(style.font_size),
                        underline_thickness: px(style.underline_thickness),
                        faint: style.faint,
                        draw_boxes: style.draw_boxes,
                        ligatures: style.ligatures,
                        ligature_under_cursor: style.ligature_under_cursor,
                    },
                    foreground: style.foreground,
                    background: style.background,
                    search: None,
                    inactive_cursor: style.inactive_cursor,
                    cursor_thickness: px(style.cursor_thickness),
                    blink_interval: style.blink_interval,
                    blink: None,
                    blinked_off: false,
                    size: None,
                    configured_font_size: px(style.font_size),
                    font_step: px(style.font_step),
                    wheel_lines: style.wheel_lines,
                    wheel_rest: 0.,
                    copy_on_select: style.copy_on_select,
                    middle_click_paste: style.middle_click_paste,
                    ctrl_bracket_is_escape: style.ctrl_bracket_is_escape,
                    select_modifier: style.select_modifier,
                    link_modifier: style.link_modifier,
                    bell: style.bell,
                    program_notifications: style.program_notifications,
                    alert_when_active: style.alert_when_active,
                    mouse_cell: None,
                    pressed_link: None,
                    held: Vec::new(),
                    ignore_repeats: false,
                    selecting: None,
                    autoscroll: None,
                    autoscroll_interval: style.autoscroll_interval,
                    shortcuts: style.shortcuts,
                    session: None,
                    wake: None,
                    focus,
                }
            })
        });
        #[expect(clippy::unwrap_used, reason = "#134")]
        cx.spawn(async move |_| window.await.unwrap()).detach();
    });
}

fn redraw_when_told(redraw: Receiver<()>, window: &Window, cx: &mut Context<TerminalView>) {
    cx.spawn_in(window, async move |view, cx| {
        while redraw.recv().await.is_ok() {
            let told = view.update_in(cx, |view, window, cx| {
                // A hidden window is not drawn, but its title is still visible elsewhere.
                view.follow_title(window);
                cx.notify();
            });
            if told.is_err() {
                break;
            }
        }
    })
    .detach();
}

fn serve_clipboard(requests: Receiver<ClipboardRequest>, cx: &mut Context<TerminalView>) {
    cx.spawn(async move |view, cx| {
        while let Ok(request) = requests.recv().await {
            let served = view.update(cx, |view, cx| view.clipboard_request(request, cx));
            if served.is_err() {
                break;
            }
        }
    })
    .detach();
}

fn alert_when_told(alerts: Receiver<Alert>, window: &Window, cx: &mut Context<TerminalView>) {
    cx.spawn_in(window, async move |view, cx| {
        while let Ok(alert) = alerts.recv().await {
            let mut waiting = vec![alert];
            waiting.extend(iter::from_fn(|| alerts.try_recv().ok()));
            // A binary file on the screen can ring thousands of times at once.
            waiting.dedup_by(|next, alert| *next == Alert::Bell && next == alert);
            let told = view.update_in(cx, |view, window, cx| {
                for alert in waiting {
                    view.alert(alert, window, cx);
                }
            });
            if told.is_err() {
                break;
            }
        }
    })
    .detach();
}

// The desktop reads the body of a notification as markup.
fn without_markup(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn redraw_after(time: Duration, cx: &mut Context<TerminalView>) -> Task<()> {
    cx.spawn(async move |view, cx| {
        cx.background_executor().timer(time).await;
        #[expect(clippy::let_underscore_must_use, reason = "#134")]
        let _ = view.update(cx, |_, cx| cx.notify());
    })
}

fn toggle_cursor(interval: Duration, cx: &mut Context<TerminalView>) -> Task<()> {
    cx.spawn(async move |view, cx| {
        loop {
            cx.background_executor().timer(interval).await;
            let toggled = view.update(cx, |view, cx| {
                view.blinked_off = !view.blinked_off;
                cx.notify();
            });
            if toggled.is_err() {
                break;
            }
        }
    })
}

fn scroll_along(interval: Duration, cx: &mut Context<TerminalView>) -> Task<()> {
    cx.spawn(async move |view, cx| {
        loop {
            cx.background_executor().timer(interval).await;
            let more = view.update(cx, |view, cx| {
                let more = view
                    .selecting
                    .is_some_and(|at| view.select(Select::Tick(at), cx));
                if !more {
                    view.autoscroll = None;
                }
                more
            });
            if !matches!(more, Ok(true)) {
                break;
            }
        }
    })
}

fn close_when_told(exit: Receiver<()>, window: &Window, cx: &mut Context<TerminalView>) {
    cx.spawn_in(window, async move |_, cx| {
        if exit.recv().await.is_ok() {
            #[expect(clippy::let_underscore_must_use, reason = "#134")]
            let _ = cx.update(|window, _| window.remove_window());
        }
    })
    .detach();
}

#[cfg(test)]
mod tests;
