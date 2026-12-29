use std::{
    ops::Deref,
    sync::Arc,
    time::{Duration, Instant},
};

use libghostty_vt::{
    RenderState, Terminal,
    color::Rgb,
    error::Result,
    render::{CellIteration, CellIterator, Colors, RowIterator, Snapshot},
    style::{self, StyleColor},
    terminal::CursorStyle,
};

use crate::{Vt, color_to_u32};

#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    pub rows: Vec<Vec<Cell>>,
    pub cursor: Option<Cursor>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Cell {
    pub text: String,
    pub foreground: u32,
    pub background: u32,
    pub bold: bool,
    pub italic: bool,
    pub faint: bool,
    pub hidden: bool,
    pub struck_through: bool,
    pub underline: Option<Underline>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Underline {
    pub shape: UnderlineShape,
    /// `None` follows the color of the text.
    pub color: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum UnderlineShape {
    Straight,
    Double,
    Curly,
    Dotted,
    Dashed,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cursor {
    pub row: u16,
    pub column: u16,
    pub shape: CursorShape,
    pub color: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum CursorShape {
    Block,
    Bar,
    Underline,
}

impl From<CursorShape> for CursorStyle {
    fn from(shape: CursorShape) -> Self {
        match shape {
            CursorShape::Block => Self::Block,
            CursorShape::Bar => Self::Bar,
            CursorShape::Underline => Self::Underline,
        }
    }
}

impl From<CursorStyle> for CursorShape {
    fn from(style: CursorStyle) -> Self {
        match style {
            CursorStyle::Bar => Self::Bar,
            CursorStyle::Underline => Self::Underline,
            _ => Self::Block,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct Capture {
    pub frame: Frame,
    /// The time left before we draw anyway, while the program is busy drawing.
    pub busy: Option<Duration>,
}

struct Hold {
    since: Instant,
    frame: Frame,
}

pub(crate) struct Camera {
    state: RenderState<'static>,
    rows: RowIterator<'static>,
    cells: CellIterator<'static>,
    hold: Option<Hold>,
    selection: Rgb,
}

impl Camera {
    pub fn new(selection: Rgb) -> Result<Self> {
        Ok(Self {
            state: RenderState::new()?,
            rows: RowIterator::new()?,
            cells: CellIterator::new()?,
            hold: None,
            selection,
        })
    }

    pub fn hold(&mut self, terminal: &Terminal) -> Result<()> {
        let snapshot = self.state.update(terminal)?;
        self.hold = Some(Hold {
            since: Instant::now(),
            frame: read_frame(&snapshot, &mut self.rows, &mut self.cells, self.selection)?,
        });
        Ok(())
    }

    pub fn release(&mut self) {
        self.hold = None;
    }
}

pub fn capture(vt: impl Deref<Target = Vt>, wait: Duration) -> Result<Capture> {
    let camera = Arc::clone(&vt.camera);
    let mut camera = camera.lock();
    if let Some(hold) = &camera.hold
        && let Some(left) = wait.checked_sub(hold.since.elapsed())
    {
        return Ok(Capture {
            frame: hold.frame.clone(),
            busy: Some(left),
        });
    }
    let Camera {
        state,
        rows,
        cells,
        selection,
        ..
    } = &mut *camera;
    let update = state.begin_update(&vt.terminal)?;
    drop(vt);
    Ok(Capture {
        frame: read_frame(&update.end()?, rows, cells, *selection)?,
        busy: None,
    })
}

fn read_frame(
    snapshot: &Snapshot<'static, '_>,
    rows: &mut RowIterator<'static>,
    cells: &mut CellIterator<'static>,
    selection: Rgb,
) -> Result<Frame> {
    let colors = snapshot.colors()?;
    let mut frame_rows = Vec::new();
    let mut row_iteration = rows.update(snapshot)?;
    while let Some(row) = row_iteration.next() {
        let mut frame_cells = Vec::new();
        let mut cell_iteration = cells.update(row)?;
        while let Some(cell) = cell_iteration.next() {
            frame_cells.push(read_cell(cell, &colors, selection)?);
        }
        frame_rows.push(frame_cells);
    }

    let cursor = snapshot.cursor()?;
    let cursor = cursor
        .viewport
        .filter(|_| cursor.visible)
        .map(|viewport| Cursor {
            row: viewport.y,
            column: viewport.x,
            shape: cursor.visual_style.into(),
            color: color_to_u32(colors.cursor.unwrap_or(colors.foreground)),
        });

    Ok(Frame {
        rows: frame_rows,
        cursor,
    })
}

fn read_cell(cell: &CellIteration, colors: &Colors, selection: Rgb) -> Result<Cell> {
    let style = cell.style()?;
    let mut foreground = cell.fg_color()?.unwrap_or(colors.foreground);
    let mut background = cell.bg_color()?.unwrap_or(colors.background);
    if style.inverse {
        std::mem::swap(&mut foreground, &mut background);
    }
    if cell.is_selected()? {
        background = selection;
    }

    Ok(Cell {
        text: cell.graphemes()?.into_iter().collect(),
        foreground: color_to_u32(foreground),
        background: color_to_u32(background),
        bold: style.bold,
        italic: style.italic,
        faint: style.faint,
        hidden: style.invisible,
        struck_through: style.strikethrough,
        underline: read_underline(&style, colors),
    })
}

fn read_underline(style: &style::Style, colors: &Colors) -> Option<Underline> {
    let shape = match style.underline {
        style::Underline::Single => UnderlineShape::Straight,
        style::Underline::Double => UnderlineShape::Double,
        style::Underline::Curly => UnderlineShape::Curly,
        style::Underline::Dotted => UnderlineShape::Dotted,
        style::Underline::Dashed => UnderlineShape::Dashed,
        _ => return None,
    };
    let color = match style.underline_color {
        StyleColor::None => None,
        StyleColor::Palette(index) => Some(colors.palette[usize::from(index.0)]),
        StyleColor::Rgb(color) => Some(color),
    };

    Some(Underline {
        shape,
        color: color.map(color_to_u32),
    })
}
