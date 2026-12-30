use gpui::{
    App, Context, EventEmitter, FocusHandle, Focusable, Font, KeyDownEvent, Pixels, PromptButton,
    PromptResponse, Window, div, prelude::*, px, rgb,
};

use crate::as_typed;

#[derive(Clone)]
pub struct Style {
    pub font: Font,
    pub font_size: Pixels,
    pub foreground: u32,
    pub background: u32,
    pub selection: u32,
    pub ctrl_bracket_is_escape: bool,
}

struct Question {
    style: Style,
    message: String,
    answers: Vec<PromptButton>,
    focus: FocusHandle,
}

/// Enter gives the first answer, escape the last one.
pub fn use_our_own(style: Style, cx: &mut App) {
    cx.set_prompt_builder(move |_, message, _, answers, handle, window, cx| {
        let question = cx.new(|cx| Question {
            style: style.clone(),
            message: message.into(),
            answers: answers.to_vec(),
            focus: cx.focus_handle(),
        });
        handle.with_view(question, window, cx)
    });
}

impl Question {
    fn key_down(&mut self, event: &KeyDownEvent, cx: &mut Context<Self>) {
        // A key that was down before the question opened is no answer.
        if event.is_held {
            return;
        }
        let keystroke = as_typed(&event.keystroke, self.style.ctrl_bracket_is_escape);
        match keystroke.key.as_str() {
            "enter" => cx.emit(PromptResponse(0)),
            "escape" => cx.emit(PromptResponse(self.answers.len() - 1)),
            _ => {}
        }
    }
}

impl Render for Question {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let style = &self.style;
        let space = style.font_size / 2.;
        let answers = self.answers.iter().enumerate().map(|(index, answer)| {
            div()
                .id(index)
                .px(space)
                .border_1()
                .border_color(rgb(style.foreground))
                // The answer of enter stands out.
                .when(index == 0, |button| button.bg(rgb(style.selection)))
                .cursor_pointer()
                .child(answer.label().clone())
                .on_click(cx.listener(move |_, _, _, cx| cx.emit(PromptResponse(index))))
        });

        div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|question, event, _, cx| question.key_down(event, cx)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .items_center()
                    .gap(space)
                    .p(style.font_size)
                    .bg(rgb(style.background))
                    .border(px(1.))
                    .border_color(rgb(style.foreground))
                    .text_color(rgb(style.foreground))
                    .font_family(style.font.family.clone())
                    .text_size(style.font_size)
                    .child(self.message.clone())
                    .child(div().flex().gap(space).children(answers)),
            )
    }
}

impl EventEmitter<PromptResponse> for Question {}

impl Focusable for Question {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.focus.clone()
    }
}
