use std::ops::Range;

use libghostty_vt::{
    error::{Error, Result},
    grid_ref::GridRef,
    point::{Coordinate, Point, Space},
    screen::CellWide,
};

use crate::Vt;

const SCHEMES: [&str; 2] = ["http://", "https://"];
const LONGEST_ADDRESS: usize = 8192;

#[derive(Debug, Clone, PartialEq)]
pub struct Link {
    pub address: String,
    /// The visible cells as row and column.
    pub cells: Vec<(u16, u16)>,
}

#[derive(Clone)]
pub(crate) struct LineCell {
    text: String,
    marked: Option<String>,
    row: u32,
    columns: Vec<u16>,
}

impl Vt {
    /// A link that a program marked wins from an address in the text.
    pub fn link_at(&self, row: u16, column: u16) -> Result<Option<Link>> {
        let Some(top) = self.screen_row(0)? else {
            return Ok(None);
        };
        let visible = top..top + u32::from(self.terminal.rows()?);
        let Some((line, index)) = self.part_around(&visible, top + u32::from(row), column)? else {
            return Ok(None);
        };
        let found = match &line[index].marked {
            Some(address) => Some((address.clone(), 0..line.len())),
            None => written_link(&line, index),
        };
        Ok(found.map(|(address, cells)| Link {
            address,
            cells: line[cells]
                .iter()
                .filter(|cell| visible.contains(&cell.row))
                .flat_map(|cell| {
                    let row = (cell.row - top) as u16;
                    cell.columns.iter().map(move |column| (row, *column))
                })
                .collect(),
        }))
    }

    pub(crate) fn screen_row(&self, viewport_row: u32) -> Result<Option<u32>> {
        let cell = self.terminal.grid_ref(Point::Viewport(Coordinate {
            x: 0,
            y: viewport_row,
        }))?;
        Ok(self
            .terminal
            .point_from_grid_ref(cell, Space::Screen)?
            .map(|point| point.y))
    }

    fn cell_ref(&self, row: u32, column: u16) -> Result<GridRef<'_>> {
        self.terminal
            .grid_ref(Point::Screen(Coordinate { x: column, y: row }))
    }

    /// The cells around this one that can belong to the same address, and where this one is
    /// among them. `None` when they are too many for an address.
    /// Of a marked link only the `visible` rows are read.
    pub(crate) fn part_around(
        &self,
        visible: &Range<u32>,
        row: u32,
        column: u16,
    ) -> Result<Option<(Vec<LineCell>, usize)>> {
        let tail = self.cell_ref(row, column)?.cell()?.wide()? == CellWide::SpacerTail;
        let column = column - u16::from(tail);
        let Some(here) = self.line_cell(row, column)? else {
            return Ok(None);
        };
        let marked = here.marked.clone();
        let belongs = |cell: &LineCell| match &marked {
            Some(address) => cell.marked.as_ref() == Some(address),
            None => !cell.text.contains(ends_address),
        };
        let reads = |row| marked.is_none() || visible.contains(&row);
        let mut part = Vec::new();
        let mut index = 0;
        if belongs(&here) {
            for forward in [false, true] {
                let mut at = (row, column);
                while let Some(next) = self.neighbor(at, forward)?
                    && reads(next.0)
                {
                    at = next;
                    match self.line_cell(at.0, at.1)? {
                        Some(cell) if belongs(&cell) => part.push(cell),
                        Some(_) => break,
                        None => {}
                    }
                    if marked.is_none() && part.len() > LONGEST_ADDRESS {
                        return Ok(None);
                    }
                }
                if !forward {
                    part.reverse();
                    index = part.len();
                    part.push(here.clone());
                }
            }
        } else {
            part.push(here);
        }
        Ok(Some((part, index)))
    }

    // The rows that the window has broken are one line.
    fn neighbor(&self, (row, column): (u32, u16), forward: bool) -> Result<Option<(u32, u16)>> {
        let last = self.terminal.cols()? - 1;
        Ok(if forward && column < last {
            Some((row, column + 1))
        } else if forward {
            let wrapped = self.cell_ref(row, 0)?.row()?.is_wrapped()?;
            wrapped.then(|| (row + 1, 0))
        } else if column > 0 {
            Some((row, column - 1))
        } else {
            let continues = self.cell_ref(row, 0)?.row()?.is_wrap_continuation()?;
            (row > 0 && continues).then(|| (row - 1, last))
        })
    }

    // `None` for the columns that only make room for a wide character.
    fn line_cell(&self, row: u32, column: u16) -> Result<Option<LineCell>> {
        let cell = self.cell_ref(row, column)?;
        let columns = match cell.cell()?.wide()? {
            CellWide::SpacerHead | CellWide::SpacerTail => return Ok(None),
            CellWide::Wide => vec![column, column + 1],
            _ => vec![column],
        };
        Ok(Some(LineCell {
            text: text(&cell)?,
            marked: marked_address(&cell)?,
            row,
            columns,
        }))
    }
}

fn text(cell: &GridRef) -> Result<String> {
    let mut buffer = vec!['\0'; 8];
    let length = loop {
        match cell.graphemes(&mut buffer) {
            Err(Error::OutOfSpace { required }) => buffer.resize(required, '\0'),
            length => break length?,
        }
    };
    Ok(if length == 0 {
        " ".into()
    } else {
        buffer[..length].iter().collect()
    })
}

fn marked_address(cell: &GridRef) -> Result<Option<String>> {
    if !cell.cell()?.has_hyperlink()? {
        return Ok(None);
    }
    let mut buffer = vec![0; 256];
    let length = loop {
        match cell.hyperlink_uri(&mut buffer) {
            Err(Error::OutOfSpace { required }) => buffer.resize(required, 0),
            length => break length?,
        }
    };
    Ok((length > 0).then(|| String::from_utf8_lossy(&buffer[..length]).into_owned()))
}

type Found = (String, Range<usize>);

fn written_link(line: &[LineCell], index: usize) -> Option<Found> {
    let mut text = String::new();
    let mut starts = Vec::new();
    for cell in line {
        starts.push(text.len());
        text.push_str(&cell.text);
    }
    let at = starts[index];
    let cell_of = |byte| starts.partition_point(|start| *start < byte);
    let mut schemes: Vec<_> = SCHEMES
        .iter()
        .flat_map(|scheme| text.match_indices(scheme))
        .collect();
    // An address can contain another one, then the outer one is the link.
    schemes.sort_unstable();
    schemes.into_iter().find_map(|(start, scheme)| {
        let address = address_at_start(&text[start..]);
        let found = address.len() > scheme.len() && (start..start + address.len()).contains(&at);
        found.then(|| {
            let cells = cell_of(start)..cell_of(start + address.len());
            (address.to_string(), cells)
        })
    })
}

fn address_at_start(text: &str) -> &str {
    let end = text.find(ends_address).unwrap_or(text.len());
    let mut address = &text[..end];
    while let Some(last) = address.chars().next_back() {
        let behind = match last {
            '.' | ',' | ';' | ':' | '!' | '?' | '\'' => true,
            ')' => unopened(address, '(', ')'),
            ']' => unopened(address, '[', ']'),
            '}' => unopened(address, '{', '}'),
            _ => false,
        };
        if !behind {
            break;
        }
        address = &address[..address.len() - last.len_utf8()];
    }
    address
}

fn ends_address(character: char) -> bool {
    character.is_whitespace()
        || character.is_control()
        // Also the lines that programs draw around text.
        || matches!(character, '"' | '<' | '>' | '`' | '\u{2500}'..='\u{259f}')
}

fn unopened(address: &str, open: char, close: char) -> bool {
    address.matches(close).count() > address.matches(open).count()
}
