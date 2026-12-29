use std::collections::HashSet;

use libghostty_vt::{
    Terminal,
    error::Result,
    fmt::Formatter,
    point::{Coordinate, Point, Space},
    search::{MatchBuffer, Search},
    selection::Selection,
    terminal::ScrollViewport,
};

use crate::{Vt, frame::Matches};

#[derive(Debug, Clone, PartialEq)]
pub enum Find {
    Text(String),
    /// Toward older output.
    Previous,
    Next,
    Close,
}

pub(crate) struct Finder {
    search: Search<'static>,
    buffer: MatchBuffer,
    text: String,
    ignore_case: bool,
}

impl Finder {
    /// The visible cells of all matches.
    pub fn cells(&mut self, terminal: &Terminal) -> Result<Matches> {
        self.search.run(terminal)?;
        let mut cells = Matches::default();
        let Some(top) = screen_point(terminal, Point::Viewport(Coordinate { x: 0, y: 0 }))? else {
            return Ok(cells);
        };
        for found in self.search.viewport_matches(terminal, &mut self.buffer)? {
            if self.ignore_case || is_written(terminal, &found, &self.text)? {
                add_cells(terminal, top, &found, &mut cells.all)?;
            }
        }
        if let Some(index) = self.search.selected_index()?
            && let Some(found) = self.search.matches(terminal, &mut self.buffer)?.nth(index)
        {
            add_cells(terminal, top, &found, &mut cells.current)?;
        }
        Ok(cells)
    }

    // libghostty always ignores the case, so without that we look at every match ourselves.
    fn select(&mut self, terminal: &Terminal, older: bool) -> Result<()> {
        self.search.run(terminal)?;
        let mut found = 0;
        let mut written = self.ignore_case;
        for one in self.search.matches(terminal, &mut self.buffer)? {
            found += 1;
            written = written || is_written(terminal, &one, &self.text)?;
        }
        if !written {
            return Ok(());
        }
        for _ in 0..found {
            // libghostty counts from new to old.
            let selected = if older {
                self.search.select_next(terminal)?
            } else {
                self.search.select_prev(terminal)?
            };
            let Some(selected) = selected else {
                break;
            };
            if self.ignore_case || is_written(terminal, &selected.selection()?, &self.text)? {
                break;
            }
        }
        Ok(())
    }
}

// `top` is the first visible row.
fn add_cells(
    terminal: &Terminal,
    top: u32,
    found: &Selection,
    cells: &mut HashSet<(usize, usize)>,
) -> Result<()> {
    let start = terminal.point_from_grid_ref(found.start(), Space::Screen)?;
    let end = terminal.point_from_grid_ref(found.end(), Space::Screen)?;
    let (Some(start), Some(end)) = (start, end) else {
        return Ok(());
    };
    let (rows, columns) = (u32::from(terminal.rows()?), terminal.cols()?);
    for row in start.y.max(top)..=end.y.min(top + rows - 1) {
        let first = if row == start.y { start.x } else { 0 };
        let last = if row == end.y { end.x } else { columns - 1 };
        cells.extend((first..=last).map(|column| ((row - top) as usize, usize::from(column))));
    }
    Ok(())
}

fn screen_point(terminal: &Terminal, point: Point) -> Result<Option<u32>> {
    let cell = terminal.grid_ref(point)?;
    Ok(terminal
        .point_from_grid_ref(cell, Space::Screen)?
        .map(|point| point.y))
}

fn is_written(terminal: &Terminal, found: &Selection, text: &str) -> Result<bool> {
    let mut formatter = Formatter::new(terminal)?;
    formatter
        .set_unwrap(true)?
        .set_trim(false)?
        .set_selection(Some(*found))?;
    // A loose accent on the last letter also belongs to the match.
    Ok(formatter.format_alloc(None)?.starts_with(text.as_bytes()))
}

impl Vt {
    pub fn find(&mut self, find: Find, ignore_case: bool, bottom_on_close: bool) -> Result<()> {
        let mut camera = self.camera.lock();
        match find {
            Find::Text(text) => {
                let finder = match &mut camera.finder {
                    Some(finder) => finder,
                    none => none.insert(Finder {
                        search: Search::new(&self.terminal)?,
                        buffer: MatchBuffer::new(),
                        text: String::new(),
                        ignore_case,
                    }),
                };
                finder.search.set_needle(&mut self.terminal, &text)?;
                finder.text = text;
            }
            Find::Previous | Find::Next => {
                if let Some(finder) = &mut camera.finder {
                    finder.select(&self.terminal, find == Find::Previous)?;
                }
            }
            Find::Close => {
                camera.finder = None;
                if bottom_on_close {
                    self.terminal.scroll_viewport(ScrollViewport::Bottom)?;
                }
            }
        }
        Ok(())
    }
}
