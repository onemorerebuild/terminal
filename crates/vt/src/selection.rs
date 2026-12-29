use std::ops::Deref;

use libghostty_vt::{
    Terminal,
    error::Result,
    fmt::Formatter,
    point::{Coordinate, Point, Space},
    selection::{
        Order, Selection,
        gesture::{
            Autoscroll, AutoscrollTickEvent, Behavior, Behaviors, DragEvent, Geometry, Gesture,
            PressEvent,
        },
    },
};

use crate::Vt;

// The gesture counts in whole pixels, so a cell gets enough of them for a part of a cell.
const CELL_WIDTH: u32 = 1000;

/// Where the mouse is, also when that is outside the grid.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Pointer {
    /// The nearest cell.
    pub row: u16,
    pub column: u16,
    /// The part of the cell left of the mouse, from 0 to 1.
    pub across: f32,
    /// Pixels below the top of the window.
    pub y: f32,
    pub window_height: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Select {
    Press {
        at: Pointer,
        clicks: usize,
    },
    Drag(Pointer),
    /// Scrolls one line along while the mouse is past the edge.
    Tick(Pointer),
}

pub struct Selector {
    gesture: Gesture<'static>,
    press: PressEvent<'static>,
    drag: DragEvent<'static>,
    tick: AutoscrollTickEvent<'static>,
    lines: bool,
}

impl Selector {
    pub fn new(word_separators: &str) -> Result<Self> {
        let separators: Vec<char> = word_separators.chars().collect();
        let mut press = PressEvent::new()?;
        let mut drag = DragEvent::new()?;
        let mut tick = AutoscrollTickEvent::new()?;
        press.set_word_boundary_codepoints(separators.as_slice())?;
        drag.set_word_boundary_codepoints(separators.as_slice())?;
        tick.set_word_boundary_codepoints(separators.as_slice())?;
        Ok(Self {
            gesture: Gesture::new()?,
            press,
            drag,
            tick,
            lines: false,
        })
    }

    /// Returns whether ticks are needed to scroll along.
    pub fn select(&mut self, vt: impl Deref<Target = Vt>, select: Select) -> Result<bool> {
        let terminal = &vt.terminal;
        let (Select::Press { at, .. } | Select::Drag(at) | Select::Tick(at)) = select;
        let viewport = Coordinate {
            x: at.column,
            y: at.row.into(),
        };
        let x = (f64::from(at.column) + f64::from(at.across)) * f64::from(CELL_WIDTH);
        let y = f64::from(at.y);
        let geometry = Geometry {
            columns: terminal.cols()?.into(),
            cell_width: CELL_WIDTH,
            padding_left: 0,
            screen_height: at.window_height as u32,
        };
        match select {
            Select::Press { clicks, .. } => {
                // The desktop has counted the clicks, so every press is a first one here.
                self.lines = clicks >= 3;
                let behavior = match clicks {
                    1 => Behavior::Cell,
                    2 => Behavior::Word,
                    _ => Behavior::Line,
                };
                let behaviors = Behaviors::new().with_single_click_behavior(behavior);
                self.gesture.reset(terminal);
                self.press.set_behaviors(&behaviors)?.set_position(x, y)?;
                let cell = terminal.grid_ref(Point::Viewport(viewport))?;
                let selection = self.press.apply(&mut self.gesture, terminal, cell)?;
                self.set(terminal, selection)?;
            }
            Select::Drag(_) => {
                self.drag.set_position(x, y)?;
                let cell = terminal.grid_ref(Point::Viewport(viewport))?;
                let selection = self
                    .drag
                    .apply(&mut self.gesture, terminal, cell, geometry)?;
                self.set(terminal, selection)?;
            }
            Select::Tick(_) => {
                self.tick.set_position(x, y)?;
                let selection = self
                    .tick
                    .apply(&mut self.gesture, terminal, viewport, geometry)?;
                if selection.is_some() {
                    self.set(terminal, selection)?;
                }
            }
        }
        let autoscroll = self.gesture.query(terminal).autoscroll()?;
        Ok(matches!(autoscroll, Autoscroll::Up | Autoscroll::Down))
    }

    fn set(&self, terminal: &Terminal, selection: Option<Selection>) -> Result<()> {
        let selection = match selection {
            Some(lines) if self.lines => end_at_text(terminal, lines)?,
            other => other,
        };
        terminal.set_selection(selection)?;
        Ok(())
    }
}

// The gesture selects whole rows, also the empty cells after the text.
fn end_at_text<'t>(terminal: &'t Terminal, lines: Selection<'t>) -> Result<Option<Selection<'t>>> {
    let lines = lines.to_ordered(Order::Forward)?;
    let line = terminal
        .select_line(lines.end())
        .with_semantic_prompt_boundary(true)
        .finish()?;
    if let Some(line) = line {
        return Ok(Some(Selection::new(
            terminal,
            lines.start(),
            line.end(),
            false,
        )));
    }
    let row = |cell| -> Result<_> {
        Ok(terminal
            .point_from_grid_ref(cell, Space::Screen)?
            .map(|point| point.y))
    };
    Ok((row(lines.start())? != row(lines.end())?).then_some(lines))
}

impl Vt {
    /// A line that is broken by the window is one line.
    pub fn selected_text(&self) -> Result<Option<String>> {
        let Some(selection) = self.terminal.selection()? else {
            return Ok(None);
        };
        let mut formatter = Formatter::new(&self.terminal)?;
        formatter
            .set_unwrap(true)?
            .set_trim(true)?
            .set_selection(Some(selection))?;
        let text = formatter.format_alloc(None)?;
        Ok((!text.is_empty()).then(|| String::from_utf8_lossy(&text).into_owned()))
    }

    pub fn clear_selection(&mut self) -> Result<()> {
        self.terminal.set_selection(None)?;
        Ok(())
    }
}
