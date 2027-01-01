use std::collections::HashSet;

use libghostty_vt::{
    Terminal,
    error::Result,
    fmt::Formatter,
    point::{Coordinate, Point, Space},
    search::{MatchBuffer, Scroll, Search},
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
    // libghostty only ignores the case of a to z, so each other way the text is written on the
    // screen gets a search of its own.
    searches: Vec<Spelling>,
    /// The search that holds the match we are at.
    current: Option<usize>,
    buffer: MatchBuffer,
    text: String,
    ignore_case: bool,
}

struct Spelling {
    needle: String,
    search: Search<'static>,
}

/// A match by where it starts, as row and column, and which one of which search it is.
type Place = ((u32, u16), usize, usize);

impl Finder {
    fn new(ignore_case: bool) -> Self {
        Self {
            searches: Vec::new(),
            current: None,
            buffer: MatchBuffer::new(),
            text: String::new(),
            ignore_case,
        }
    }

    fn set_text(&mut self, text: String) {
        if self.text != text {
            self.searches.clear();
            self.current = None;
            self.text = text;
        }
    }

    /// Adds the searches for spellings that the screen did not have before.
    pub fn update(&mut self, terminal: &mut Terminal<'static>) -> Result<()> {
        let needles = if self.ignore_case && self.text.chars().any(has_case_beyond_ascii) {
            spellings(&text_of(terminal, None)?, &self.text)
        } else {
            vec![self.text.clone()]
        };
        for needle in needles {
            if self
                .searches
                .iter()
                .any(|one| one.needle.eq_ignore_ascii_case(&needle))
            {
                continue;
            }
            let mut search = Search::new(terminal)?;
            search.set_needle(terminal, &needle)?;
            self.searches.push(Spelling { needle, search });
        }
        Ok(())
    }

    /// The visible cells of all matches.
    pub fn cells(&mut self, terminal: &Terminal) -> Result<Matches> {
        let mut cells = Matches::default();
        let Some(top) = screen_point(terminal, Point::Viewport(Coordinate { x: 0, y: 0 }))? else {
            return Ok(cells);
        };
        for (index, one) in self.searches.iter_mut().enumerate() {
            one.search.run(terminal)?;
            for found in one.search.viewport_matches(terminal, &mut self.buffer)? {
                if self.ignore_case || is_written(terminal, &found, &self.text)? {
                    add_cells(terminal, top, &found, &mut cells.all)?;
                }
            }
            if self.current == Some(index)
                && let Some(selected) = one.search.selected_index()?
                && let Some(found) = one
                    .search
                    .matches(terminal, &mut self.buffer)?
                    .nth(selected)
            {
                add_cells(terminal, top, &found, &mut cells.current)?;
            }
        }
        Ok(cells)
    }

    /// All matches of all searches, from new to old.
    fn places(&mut self, terminal: &Terminal) -> Result<Vec<Place>> {
        let mut places = Vec::new();
        for (index, one) in self.searches.iter_mut().enumerate() {
            one.search.run(terminal)?;
            let matches = one.search.matches(terminal, &mut self.buffer)?;
            for (number, found) in matches.enumerate() {
                if !self.ignore_case && !is_written(terminal, &found, &self.text)? {
                    continue;
                }
                if let Some(start) = terminal.point_from_grid_ref(found.start(), Space::Screen)? {
                    places.push(((start.y, start.x), index, number));
                }
            }
        }
        places.sort_unstable_by(|one, other| other.cmp(one));
        Ok(places)
    }

    fn select(&mut self, terminal: &Terminal, older: bool) -> Result<()> {
        let places = self.places(terminal)?;
        let at = match self.current {
            Some(current) => {
                let selected = self.searches[current].search.selected_index()?;
                places
                    .iter()
                    .position(|&(_, index, number)| index == current && Some(number) == selected)
            }
            None => None,
        };
        let next = match at {
            Some(at) if older => (at + 1) % places.len(),
            Some(at) => (at + places.len() - 1) % places.len(),
            None if older => 0,
            None => places.len().saturating_sub(1),
        };
        if let Some(&(_, index, number)) = places.get(next) {
            self.current = Some(index);
            select_in(&mut self.searches[index].search, terminal, number, older)?;
        }
        Ok(())
    }
}

// libghostty only steps from one match to the next, and counts them from new to old.
fn select_in(
    search: &mut Search<'static>,
    terminal: &Terminal,
    number: usize,
    older: bool,
) -> Result<()> {
    let count = search.total_matches()?;
    let steps = match search.selected_index()? {
        Some(from) if older => (number + count - from - 1) % count + 1,
        Some(from) => (from + count - number - 1) % count + 1,
        None if older => number + 1,
        None => count - number,
    };
    for step in 1..=steps {
        // Only the match we go to may move the view.
        search.set_scroll(if step == steps {
            Scroll::IfNeeded
        } else {
            Scroll::None
        })?;
        if older {
            search.select_next(terminal)?;
        } else {
            search.select_prev(terminal)?;
        }
    }
    Ok(())
}

// Small and capital count as the same. A letter whose other case is more than one letter, such
// as `ß`, stays as it is.
fn fold(letter: char) -> char {
    // Most of the screen, and this runs for all of it.
    if letter.is_ascii() {
        return letter.to_ascii_lowercase();
    }
    // By way of the capital, so that both small sigmas of Greek are the same.
    let capital = only_one(letter.to_uppercase(), letter);
    only_one(capital.to_lowercase(), capital)
}

fn only_one(mut other: impl ExactSizeIterator<Item = char>, letter: char) -> char {
    match other.next() {
        Some(one) if other.len() == 0 => one,
        _ => letter,
    }
}

fn has_case_beyond_ascii(letter: char) -> bool {
    !letter.is_ascii() && (letter.is_lowercase() || letter.is_uppercase())
}

/// The ways `text` is written in `screen`, when case does not count.
fn spellings(screen: &str, text: &str) -> Vec<String> {
    let wanted: Vec<char> = text.chars().map(fold).collect();
    let screen: Vec<char> = screen.chars().collect();
    let folded: Vec<char> = screen.iter().copied().map(fold).collect();
    let mut found: Vec<String> = folded
        .windows(wanted.len())
        .zip(screen.windows(wanted.len()))
        .filter(|(folded, _)| *folded == wanted)
        .map(|(_, written)| written.iter().collect())
        .collect();
    found.sort_unstable();
    found.dedup();
    found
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

// The whole screen with its history when there is no selection.
fn text_of<'t>(terminal: &'t Terminal, selection: Option<Selection<'t>>) -> Result<String> {
    let mut formatter = Formatter::new(terminal)?;
    formatter
        .set_unwrap(true)?
        .set_trim(false)?
        .set_selection(selection)?;
    Ok(String::from_utf8_lossy(&formatter.format_alloc(None)?).into_owned())
}

fn is_written(terminal: &Terminal, found: &Selection, text: &str) -> Result<bool> {
    // A loose accent on the last letter also belongs to the match.
    Ok(text_of(terminal, Some(*found))?.starts_with(text))
}

impl Vt {
    pub fn find(&mut self, find: Find, ignore_case: bool, bottom_on_close: bool) -> Result<()> {
        let mut camera = self.camera.lock();
        match find {
            Find::Text(text) => {
                let finder = camera
                    .finder
                    .get_or_insert_with(|| Finder::new(ignore_case));
                finder.set_text(text);
                finder.update(&mut self.terminal)?;
            }
            Find::Previous | Find::Next => {
                if let Some(finder) = &mut camera.finder {
                    finder.update(&mut self.terminal)?;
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
