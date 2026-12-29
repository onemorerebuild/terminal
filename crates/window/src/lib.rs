use gpui::{App, AppContext, Empty, WindowOptions};

pub fn run() {
    gpui_platform::application().run(|cx: &mut App| {
        let window = cx.open_window(WindowOptions::default(), |_, cx| cx.new(|_| Empty));
        cx.spawn(async move |_| window.await.unwrap()).detach();
    });
}
