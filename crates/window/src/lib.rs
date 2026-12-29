use gpui::{App, Context, Pixels, Size, Window, WindowOptions, div, font, prelude::*, px, rgb};

pub struct Style {
    pub font_family: String,
    pub font_size: f32,
    pub foreground: u32,
    pub background: u32,
}

struct TerminalView {
    style: Style,
}

impl Render for TerminalView {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let cell = cell_size(&self.style, window);
        let line = |text: &'static str| {
            div()
                .w(cell.width * text.len() as f32)
                .h(cell.height)
                .whitespace_nowrap()
                .bg(rgb(self.style.foreground))
                .text_color(rgb(self.style.background))
                .child(text)
        };

        div()
            .size_full()
            .bg(rgb(self.style.background))
            .font_family(self.style.font_family.clone())
            .text_size(px(self.style.font_size))
            .line_height(cell.height)
            .child(line("iiiiiiiiii|"))
            .child(line("MMMMMMMMMM|"))
    }
}

fn cell_size(style: &Style, window: &Window) -> Size<Pixels> {
    let text = window.text_system();
    let font = text.resolve_font(&font(style.font_family.clone()));
    let font_size = px(style.font_size);

    Size {
        width: text.ch_advance(font, font_size).unwrap(),
        height: text.ascent(font, font_size) - text.descent(font, font_size),
    }
}

pub fn run(style: Style) {
    gpui_platform::application().run(|cx: &mut App| {
        let window = cx.open_window(WindowOptions::default(), |_, cx| {
            cx.new(|_| TerminalView { style })
        });
        cx.spawn(async move |_| window.await.unwrap()).detach();
    });
}
