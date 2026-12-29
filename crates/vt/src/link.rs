use libghostty_vt::{
    error::{Error, Result},
    grid_ref::GridRef,
    point::{Coordinate, Point, Space},
    screen::CellWide,
};

use crate::Vt;

const SCHEMES: [&str; 2] = ["http://", "https://"];

#[derive(Debug, Clone, PartialEq)]
pub struct Link {
    pub address: String,
    /// The visible cells as row and column.
    pub cells: Vec<(u16, u16)>,
}

struct LineCell {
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
        let at = top + u32::from(row);
        let line = self.line(at)?;
        let Some(index) = line
            .iter()
            .position(|cell| cell.row == at && cell.columns.contains(&column))
        else {
            return Ok(None);
        };
        let found = match &line[index].marked {
            Some(address) => Some(marked_link(&line, index, address)),
            None => written_link(&line, index),
        };
        let bottom = top + u32::from(self.terminal.rows()?);
        Ok(found.map(|(address, cells)| Link {
            address,
            cells: line[cells]
                .iter()
                .filter(|cell| (top..bottom).contains(&cell.row))
                .flat_map(|cell| {
                    let row = (cell.row - top) as u16;
                    cell.columns.iter().map(move |column| (row, *column))
                })
                .collect(),
        }))
    }

    fn screen_row(&self, viewport_row: u32) -> Result<Option<u32>> {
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

    // The rows that the window has broken are one line.
    fn line(&self, row: u32) -> Result<Vec<LineCell>> {
        let mut first = row;
        while first > 0 && self.cell_ref(first, 0)?.row()?.is_wrap_continuation()? {
            first -= 1;
        }
        let mut line: Vec<LineCell> = Vec::new();
        for row in first.. {
            for column in 0..self.terminal.cols()? {
                let cell = self.cell_ref(row, column)?;
                match cell.cell()?.wide()? {
                    CellWide::SpacerHead => {}
                    CellWide::SpacerTail => {
                        if let Some(head) = line.last_mut() {
                            head.columns.push(column);
                        }
                    }
                    _ => line.push(LineCell {
                        text: text(&cell)?,
                        marked: marked_address(&cell)?,
                        row,
                        columns: vec![column],
                    }),
                }
            }
            if !self.cell_ref(row, 0)?.row()?.is_wrapped()? {
                break;
            }
        }
        Ok(line)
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

type Found = (String, std::ops::Range<usize>);

fn marked_link(line: &[LineCell], index: usize, address: &str) -> Found {
    let same = |cell: &&LineCell| cell.marked.as_deref() == Some(address);
    let start = index - line[..index].iter().rev().take_while(same).count();
    let end = index + line[index..].iter().take_while(same).count();
    (address.into(), start..end)
}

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
