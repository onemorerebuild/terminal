use async_channel::Receiver;
use gpui::{
    App, Bounds, Context, Font, Pixels, Size, TextAlign, TextRun, Window, WindowOptions, canvas,
    div, font, point, prelude::*, px, rgb,
};
use vt::Frame;

pub struct Style {
    pub font_family: String,
    pub font_size: f32,
    pub background: u32,
}

struct TerminalView {
    font: Font,
    font_size: Pixels,
    background: u32,
    capture: Box<dyn FnMut() -> Frame>,
}

impl Render for TerminalView {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let frame = (self.capture)();
        let font = self.font.clone();
        let font_size = self.font_size;

        div().size_full().bg(rgb(self.background)).child(
            canvas(
                |_, _, _| {},
                move |bounds, _, window, cx| {
                    draw_text(&frame, &font, font_size, bounds, window, cx);
                },
            )
            .size_full(),
        )
    }
}

fn draw_text(
    frame: &Frame,
    font: &Font,
    font_size: Pixels,
    bounds: Bounds<Pixels>,
    window: &mut Window,
    cx: &mut App,
) {
    let size = cell_size(font, font_size, window);

    for (row, cells) in frame.rows.iter().enumerate() {
        for (column, cell) in cells.iter().enumerate() {
            if cell.text.is_empty() {
                continue;
            }
            let run = TextRun {
                len: cell.text.len(),
                font: font.clone(),
                color: rgb(cell.foreground).into(),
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

fn cell_size(font: &Font, font_size: Pixels, window: &Window) -> Size<Pixels> {
    let text = window.text_system();
    let font = text.resolve_font(font);

    Size {
        width: text.ch_advance(font, font_size).unwrap(),
        height: text.ascent(font, font_size) - text.descent(font, font_size),
    }
}

pub fn run(style: Style, capture: impl FnMut() -> Frame + 'static, redraw: Receiver<()>) {
    let view = TerminalView {
        font: font(style.font_family),
        font_size: px(style.font_size),
        background: style.background,
        capture: Box::new(capture),
    };

    gpui_platform::application().run(|cx: &mut App| {
        let window = cx.open_window(WindowOptions::default(), |_, cx| {
            cx.new(|cx| {
                redraw_when_told(redraw, cx);
                view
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
