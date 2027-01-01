use std::{
    collections::HashSet,
    ops::DerefMut,
    sync::Arc,
    time::{Duration, Instant},
};

use libghostty_vt::{
    RenderState, Terminal,
    color::Rgb,
    error::Result,
    render::{CellIteration, CellIterator, Colors, RowIterator, Snapshot},
    screen::CellWide,
    style::{self, StyleColor},
    terminal::CursorStyle,
};

use crate::{Vt, color_to_u32, search::Finder};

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
    /// The first column of the character under the cursor.
    pub character_column: u16,
    /// Two columns for a wide character.
    pub character_width: u16,
    pub shape: CursorShape,
    pub color: u32,
    pub blinking: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum CursorShape {
    Block,
    Bar,
    Underline,
    Hollow,
}

impl From<CursorShape> for CursorStyle {
    fn from(shape: CursorShape) -> Self {
        match shape {
            CursorShape::Block => Self::Block,
            CursorShape::Bar => Self::Bar,
            CursorShape::Underline => Self::Underline,
            CursorShape::Hollow => Self::BlockHollow,
        }
    }
}

impl From<CursorStyle> for CursorShape {
    fn from(style: CursorStyle) -> Self {
        match style {
            CursorStyle::Bar => Self::Bar,
            CursorStyle::Underline => Self::Underline,
            CursorStyle::BlockHollow => Self::Hollow,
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

#[derive(Clone, Copy)]
pub(crate) struct Highlight {
    pub background: Rgb,
    pub text: Rgb,
}

#[derive(Clone, Copy)]
pub(crate) struct MatchColors {
    pub other: Rgb,
    pub current: Rgb,
}

/// The cells of the search matches, as row and column.
#[derive(Default)]
pub(crate) struct Matches {
    pub all: HashSet<(usize, usize)>,
    /// Those of the match the search is at.
    pub current: HashSet<(usize, usize)>,
}

pub(crate) struct Camera {
    state: RenderState<'static>,
    rows: RowIterator<'static>,
    cells: CellIterator<'static>,
    hold: Option<Hold>,
    selection: Highlight,
    match_colors: MatchColors,
    pub finder: Option<Finder>,
}

impl Camera {
    pub fn new(selection: Highlight, match_colors: MatchColors) -> Result<Self> {
        Ok(Self {
            state: RenderState::new()?,
            rows: RowIterator::new()?,
            cells: CellIterator::new()?,
            hold: None,
            selection,
            match_colors,
            finder: None,
        })
    }

    fn matches(&mut self, terminal: &Terminal) -> Result<Matches> {
        match &mut self.finder {
            Some(finder) => finder.cells(terminal),
            None => Ok(Matches::default()),
        }
    }

    pub fn hold(&mut self, terminal: &Terminal) -> Result<()> {
        let matches = self.matches(terminal)?;
        let snapshot = self.state.update(terminal)?;
        self.hold = Some(Hold {
            since: Instant::now(),
            frame: read_frame(
                &snapshot,
                &mut self.rows,
                &mut self.cells,
                self.selection,
                (&matches, self.match_colors),
            )?,
        });
        Ok(())
    }

    pub fn release(&mut self) {
        self.hold = None;
    }
}

pub fn capture(mut vt: impl DerefMut<Target = Vt>, wait: Duration) -> Result<Capture> {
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
    if let Some(finder) = &mut camera.finder {
        finder.update(&mut vt.terminal)?;
    }
    let matches = camera.matches(&vt.terminal)?;
    let Camera {
        state,
        rows,
        cells,
        selection,
        match_colors,
        ..
    } = &mut *camera;
    let update = state.begin_update(&vt.terminal)?;
    drop(vt);
    let matches = (&matches, *match_colors);
    Ok(Capture {
        frame: read_frame(&update.end()?, rows, cells, *selection, matches)?,
        busy: None,
    })
}

#[expect(clippy::too_many_lines, reason = "#162")]
fn read_frame(
    snapshot: &Snapshot<'static, '_>,
    rows: &mut RowIterator<'static>,
    cells: &mut CellIterator<'static>,
    selection: Highlight,
    (matches, match_colors): (&Matches, MatchColors),
) -> Result<Frame> {
    let colors = snapshot.colors()?;
    let mut frame_rows = Vec::new();
    let mut wide_tails = Vec::new();
    let mut row_iteration = rows.update(snapshot)?;
    while let Some(row) = row_iteration.next() {
        let mut frame_cells = Vec::new();
        let mut tails = Vec::new();
        let mut selected: Vec<bool> = Vec::new();
        let mut matched: Vec<bool> = Vec::new();
        let mut current: Vec<bool> = Vec::new();
        let mut cell_iteration = cells.update(row)?;
        while let Some(cell) = cell_iteration.next() {
            let tail = cell.raw_cell()?.wide()? == CellWide::SpacerTail;
            let mut is_selected = cell.is_selected()?;
            // Both halves of a wide character are one.
            if tail && let Some(head) = selected.last_mut() {
                is_selected |= *head;
                *head = is_selected;
            }
            let at = (frame_rows.len(), matched.len());
            let mut is_matched = matches.all.contains(&at);
            if tail && let Some(head) = matched.last_mut() {
                is_matched |= *head;
                *head = is_matched;
            }
            let mut is_current = matches.current.contains(&at);
            if tail && let Some(head) = current.last_mut() {
                is_current |= *head;
                *head = is_current;
            }
            frame_cells.push(read_cell(cell, &colors)?);
            tails.push(tail);
            selected.push(is_selected);
            matched.push(is_matched);
            current.push(is_current);
        }
        for ((cell, is_matched), is_current) in frame_cells.iter_mut().zip(matched).zip(current) {
            if is_matched {
                let color = if is_current {
                    match_colors.current
                } else {
                    match_colors.other
                };
                cell.foreground = color_to_u32(colors.background);
                cell.background = color_to_u32(color);
                cell.faint = false;
            }
        }
        for (cell, _) in frame_cells.iter_mut().zip(selected).filter(|(_, is)| *is) {
            cell.foreground = color_to_u32(selection.text);
            cell.background = color_to_u32(selection.background);
            cell.faint = false;
        }
        frame_rows.push(frame_cells);
        wide_tails.push(tails);
    }

    let cursor = snapshot.cursor()?;
    let blinking = cursor.blinking;
    let cursor = cursor.viewport.filter(|_| cursor.visible).map(|viewport| {
        let character_column = viewport.x - u16::from(viewport.at_wide_tail);
        let next = usize::from(character_column) + 1;
        let is_wide = wide_tails[usize::from(viewport.y)].get(next) == Some(&true);
        Cursor {
            row: viewport.y,
            column: viewport.x,
            character_column,
            character_width: if is_wide { 2 } else { 1 },
            shape: cursor.visual_style.into(),
            color: color_to_u32(colors.cursor.unwrap_or(colors.foreground)),
            blinking,
        }
    });

    Ok(Frame {
        rows: frame_rows,
        cursor,
    })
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
