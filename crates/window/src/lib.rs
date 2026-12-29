use std::ops::Range;

use async_channel::Receiver;
use gpui::{
    App, Bounds, Context, FocusHandle, Font, KeyDownEvent, Pixels, Size, TextAlign, TextRun,
    Window, WindowOptions, canvas, div, fill, font, point, prelude::*, px, rgb,
};
use vt::{Cursor, CursorShape, Frame, KeyPress};

pub struct Style {
    pub font_family: String,
    pub font_size: f32,
    pub background: u32,
}

#[derive(Clone, Copy, PartialEq)]
pub struct GridSize {
    pub rows: u16,
    pub columns: u16,
}

pub struct Session {
    pub capture: Box<dyn FnMut() -> Frame>,
    pub resize: Box<dyn FnMut(GridSize)>,
    pub press_key: Box<dyn FnMut(KeyPress)>,
    pub redraw: Receiver<()>,
}

struct TerminalView {
    font: Font,
    font_size: Pixels,
    background: u32,
    size: Option<GridSize>,
    session: Option<Session>,
    focus: FocusHandle,
}

impl TerminalView {
    fn start(
        &mut self,
        start: impl FnOnce(GridSize) -> Session,
        size: GridSize,
        cx: &mut Context<Self>,
    ) {
        let session = start(size);
        redraw_when_told(session.redraw.clone(), cx);
        self.size = Some(size);
        self.session = Some(session);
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

    fn key_down(&mut self, event: &KeyDownEvent) {
        if let Some(session) = &mut self.session {
            let modifiers = event.keystroke.modifiers;
            (session.press_key)(KeyPress {
                key: event.keystroke.key.clone(),
                text: event.keystroke.key_char.clone(),
                control: modifiers.control,
                alt: modifiers.alt,
                shift: modifiers.shift,
                platform: modifiers.platform,
            });
        }
    }

    fn grid_size(&self, window: &Window) -> GridSize {
        let cell = cell_size(&self.font, self.font_size, window);
        let viewport = window.viewport_size();

        GridSize {
            rows: ((viewport.height / cell.height) as u16).max(1),
            columns: ((viewport.width / cell.width) as u16).max(1),
        }
    }
}

impl Render for TerminalView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let frame = self.session.as_mut().map(|session| (session.capture)());
        let font = self.font.clone();
        let font_size = self.font_size;

        div()
            .size_full()
            .bg(rgb(self.background))
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|view, event, _, _| view.key_down(event)))
            .child(
                canvas(
                    |_, _, _| {},
                    move |bounds, _, window, cx| {
                        if let Some(frame) = frame {
                            draw_frame(&frame, &font, font_size, bounds, window, cx);
                        }
                    },
                )
                .size_full(),
            )
    }
}

fn draw_frame(
    frame: &Frame,
    font: &Font,
    font_size: Pixels,
    bounds: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let size = cell_size(font, font_size, window);
    draw_backgrounds(frame, size, bounds, window);
    if let Some(cursor) = &frame.cursor {
        draw_cursor(cursor, size, bounds, window);
    }

    for (row, cells) in frame.rows.iter().enumerate() {
        for (column, cell) in cells.iter().enumerate() {
            if cell.text.is_empty() {
                continue;
            }
            let under_block = frame.cursor.is_some_and(|cursor| {
                cursor.shape == CursorShape::Block
                    && (cursor.row as usize, cursor.column as usize) == (row, column)
            });
            let color = if under_block {
                cell.background
            } else {
                cell.foreground
            };
            let run = TextRun {
                len: cell.text.len(),
                font: font.clone(),
                color: rgb(color).into(),
                background_color: None,
                underline: None,
                strikethrough: None,
            };
            let origin =
                bounds.origin + point(size.width * column as f32, size.height * row as f32);
            window
                .text_system()
                .shape_line(cell.text.clone().into(), font_size, &[run], None)
                .paint(origin, size.height, TextAlign::Left, None, window, cx)
                .unwrap();
        }
    }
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

fn draw_cursor(cursor: &Cursor, cell: Size<Pixels>, bounds: Bounds<Pixels>, window: &mut Window) {
    let thickness = (cell.width / 8.).max(px(1.));
    let column = cursor.column as usize;
    let mut area = grid_area(
        cursor.row as usize,
        column..column + 1,
        cell,
        bounds,
        window,
    );
    match cursor.shape {
        CursorShape::Block => {}
        CursorShape::Bar => area.size.width = thickness,
        CursorShape::Underline => {
            area.origin.y += area.size.height - thickness;
            area.size.height = thickness;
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

fn cell_size(font: &Font, font_size: Pixels, window: &Window) -> Size<Pixels> {
    let text = window.text_system();
    let font = text.resolve_font(font);

    Size {
        width: text.ch_advance(font, font_size).unwrap(),
        height: text.ascent(font, font_size) - text.descent(font, font_size),
    }
}

pub fn run(style: Style, start: impl FnOnce(GridSize) -> Session + 'static) {
    gpui_platform::application().run(move |cx: &mut App| {
        let window = cx.open_window(WindowOptions::default(), move |window, cx| {
            cx.new(|cx| {
                let focus = cx.focus_handle();
                focus.focus(window, cx);
                // The desktop decides the real size before the first frame.
                cx.on_next_frame(window, |view: &mut TerminalView, window, cx| {
                    view.start(start, view.grid_size(window), cx);
                });
                cx.observe_window_bounds(window, |view, window, _| {
                    view.resize(view.grid_size(window));
                })
                .detach();
                TerminalView {
                    font: font(style.font_family),
                    font_size: px(style.font_size),
                    background: style.background,
                    size: None,
                    session: None,
                    focus,
                }
            })
        });
        cx.spawn(async move |_| window.await.unwrap()).detach();
    });
}

fn redraw_when_told(redraw: Receiver<()>, cx: &mut Context<TerminalView>) {
    cx.spawn(async move |view, cx| {
        while redraw.recv().await.is_ok() {
            view.update(cx, |_, cx| cx.notify()).unwrap();
        }
    })
    .detach();
}
