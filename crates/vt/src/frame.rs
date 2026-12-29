use std::ops::Deref;

use libghostty_vt::{
    RenderState,
    error::Result,
    render::{CellIteration, CellIterator, Colors, RowIterator},
    style::Underline,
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
    pub underline: bool,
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

pub struct Camera {
    state: RenderState<'static>,
    rows: RowIterator<'static>,
    cells: CellIterator<'static>,
}

impl Camera {
    pub fn new() -> Result<Self> {
        Ok(Self {
            state: RenderState::new()?,
            rows: RowIterator::new()?,
            cells: CellIterator::new()?,
        })
    }

    pub fn capture(&mut self, vt: impl Deref<Target = Vt>) -> Result<Frame> {
        let update = self.state.begin_update(&vt.terminal)?;
        drop(vt);
        let snapshot = update.end()?;

        let colors = snapshot.colors()?;
        let mut rows = Vec::new();
        let mut row_iteration = self.rows.update(&snapshot)?;
        while let Some(row) = row_iteration.next() {
            let mut cells = Vec::new();
            let mut cell_iteration = self.cells.update(row)?;
            while let Some(cell) = cell_iteration.next() {
                cells.push(read_cell(cell, &colors)?);
            }
            rows.push(cells);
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

        Ok(Frame { rows, cursor })
    }
}

fn read_cell(cell: &CellIteration, colors: &Colors) -> Result<Cell> {
    let style = cell.style()?;
    let mut foreground = cell.fg_color()?.unwrap_or(colors.foreground);
    let mut background = cell.bg_color()?.unwrap_or(colors.background);
    if style.inverse {
        std::mem::swap(&mut foreground, &mut background);
    }

    Ok(Cell {
        text: cell.graphemes()?.into_iter().collect(),
        foreground: color_to_u32(foreground),
        background: color_to_u32(background),
        bold: style.bold,
        italic: style.italic,
        underline: style.underline != Underline::None,
    })
}
