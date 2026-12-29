use gpui::{App, Context, Window, WindowOptions, div, prelude::*, px, rgb};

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
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .bg(rgb(self.style.background))
            .text_color(rgb(self.style.foreground))
            .font_family(self.style.font_family.clone())
            .text_size(px(self.style.font_size))
            .child("iiiiiiiiii|")
            .child("MMMMMMMMMM|")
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
