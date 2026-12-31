//! The shapes we draw ourselves, in whole pixels of the screen from the top left of the cell.

#[derive(Debug, Clone, PartialEq)]
pub enum Shape {
    Rectangle {
        left: f32,
        top: f32,
        right: f32,
        bottom: f32,
        opacity: f32,
    },
    Polygon(Vec<(f32, f32)>),
    /// A line of the light thickness that bends a quarter round.
    Arc {
        from: (f32, f32),
        bend_start: (f32, f32),
        control: (f32, f32),
        bend_end: (f32, f32),
        to: (f32, f32),
    },
}

#[derive(Clone, Copy, PartialEq)]
enum Line {
    None,
    Light,
    Heavy,
    Double,
}

use Line::{Double as D, Heavy as H, Light as L, None as N};

/// From the first pixel up to the last.
type Span = (f32, f32);

/// `None` leaves the character to the font.
pub fn shapes(text: &str, width: f32, height: f32, light: f32) -> Option<Vec<Shape>> {
    let mut characters = text.chars();
    let character = characters.next()?;
    if characters.next().is_some() {
        return None;
    }
    let cell = Cell {
        width,
        height,
        light,
    };
    Some(match character {
        '┄' => cell.dashes(3, light, false),
        '┅' => cell.dashes(3, light * 2., false),
        '┆' => cell.dashes(3, light, true),
        '┇' => cell.dashes(3, light * 2., true),
        '┈' => cell.dashes(4, light, false),
        '┉' => cell.dashes(4, light * 2., false),
        '┊' => cell.dashes(4, light, true),
        '┋' => cell.dashes(4, light * 2., true),
        '╌' => cell.dashes(2, light, false),
        '╍' => cell.dashes(2, light * 2., false),
        '╎' => cell.dashes(2, light, true),
        '╏' => cell.dashes(2, light * 2., true),
        '╭' => vec![cell.arc(1., 1.)],
        '╮' => vec![cell.arc(-1., 1.)],
        '╯' => vec![cell.arc(-1., -1.)],
        '╰' => vec![cell.arc(1., -1.)],
        '╱' => vec![cell.rising()],
        '╲' => vec![cell.falling()],
        '╳' => vec![cell.rising(), cell.falling()],
        '\u{2580}'..='\u{259f}' => cell.block(character),
        '\u{e0b0}' => vec![Shape::Polygon(vec![
            (0., 0.),
            (width, height / 2.),
            (0., height),
        ])],
        '\u{e0b1}' => vec![cell.chevron(0., width)],
        '\u{e0b2}' => vec![Shape::Polygon(vec![
            (width, 0.),
            (0., height / 2.),
            (width, height),
        ])],
        '\u{e0b3}' => vec![cell.chevron(width, 0.)],
        _ => cell.lines(arms(character)?),
    })
}

/// The lines from the middle of the cell: up, right, down and left.
#[expect(clippy::too_many_lines, reason = "#162")]
fn arms(character: char) -> Option<[Line; 4]> {
    Some(match character {
        '─' => [N, L, N, L],
        '━' => [N, H, N, H],
        '│' => [L, N, L, N],
        '┃' => [H, N, H, N],
        '┌' => [N, L, L, N],
        '┍' => [N, H, L, N],
        '┎' => [N, L, H, N],
        '┏' => [N, H, H, N],
        '┐' => [N, N, L, L],
        '┑' => [N, N, L, H],
        '┒' => [N, N, H, L],
        '┓' => [N, N, H, H],
        '└' => [L, L, N, N],
        '┕' => [L, H, N, N],
        '┖' => [H, L, N, N],
        '┗' => [H, H, N, N],
        '┘' => [L, N, N, L],
        '┙' => [L, N, N, H],
        '┚' => [H, N, N, L],
        '┛' => [H, N, N, H],
        '├' => [L, L, L, N],
        '┝' => [L, H, L, N],
        '┞' => [H, L, L, N],
        '┟' => [L, L, H, N],
        '┠' => [H, L, H, N],
        '┡' => [H, H, L, N],
        '┢' => [L, H, H, N],
        '┣' => [H, H, H, N],
        '┤' => [L, N, L, L],
        '┥' => [L, N, L, H],
        '┦' => [H, N, L, L],
        '┧' => [L, N, H, L],
        '┨' => [H, N, H, L],
        '┩' => [H, N, L, H],
        '┪' => [L, N, H, H],
        '┫' => [H, N, H, H],
        '┬' => [N, L, L, L],
        '┭' => [N, L, L, H],
        '┮' => [N, H, L, L],
        '┯' => [N, H, L, H],
        '┰' => [N, L, H, L],
        '┱' => [N, L, H, H],
        '┲' => [N, H, H, L],
        '┳' => [N, H, H, H],
        '┴' => [L, L, N, L],
        '┵' => [L, L, N, H],
        '┶' => [L, H, N, L],
        '┷' => [L, H, N, H],
        '┸' => [H, L, N, L],
        '┹' => [H, L, N, H],
        '┺' => [H, H, N, L],
        '┻' => [H, H, N, H],
        '┼' => [L, L, L, L],
        '┽' => [L, L, L, H],
        '┾' => [L, H, L, L],
        '┿' => [L, H, L, H],
        '╀' => [H, L, L, L],
        '╁' => [L, L, H, L],
        '╂' => [H, L, H, L],
        '╃' => [H, L, L, H],
        '╄' => [H, H, L, L],
        '╅' => [L, L, H, H],
        '╆' => [L, H, H, L],
        '╇' => [H, H, L, H],
        '╈' => [L, H, H, H],
        '╉' => [H, L, H, H],
        '╊' => [H, H, H, L],
        '╋' => [H, H, H, H],
        '═' => [N, D, N, D],
        '║' => [D, N, D, N],
        '╒' => [N, D, L, N],
        '╓' => [N, L, D, N],
        '╔' => [N, D, D, N],
        '╕' => [N, N, L, D],
        '╖' => [N, N, D, L],
        '╗' => [N, N, D, D],
        '╘' => [L, D, N, N],
        '╙' => [D, L, N, N],
        '╚' => [D, D, N, N],
        '╛' => [L, N, N, D],
        '╜' => [D, N, N, L],
        '╝' => [D, N, N, D],
        '╞' => [L, D, L, N],
        '╟' => [D, L, D, N],
        '╠' => [D, D, D, N],
        '╡' => [L, N, L, D],
        '╢' => [D, N, D, L],
        '╣' => [D, N, D, D],
        '╤' => [N, D, L, D],
        '╥' => [N, L, D, L],
        '╦' => [N, D, D, D],
        '╧' => [L, D, N, D],
        '╨' => [D, L, N, L],
        '╩' => [D, D, N, D],
        '╪' => [L, D, L, D],
        '╫' => [D, L, D, L],
        '╬' => [D, D, D, D],
        '╴' => [N, N, N, L],
        '╵' => [L, N, N, N],
        '╶' => [N, L, N, N],
        '╷' => [N, N, L, N],
        '╸' => [N, N, N, H],
        '╹' => [H, N, N, N],
        '╺' => [N, H, N, N],
        '╻' => [N, N, H, N],
        '╼' => [N, H, N, L],
        '╽' => [L, N, H, N],
        '╾' => [N, L, N, H],
        '╿' => [H, N, L, N],
        _ => return None,
    })
}

struct Cell {
    width: f32,
    height: f32,
    light: f32,
}

/// One line from an edge of the cell to the middle.
struct Arm {
    line: Line,
    opposite: Line,
    /// The crossing lines: left and right of an upright arm, above and below a flat one.
    before: Line,
    after: Line,
    /// From the top or the left edge.
    from_start: bool,
}

impl Cell {
    fn lines(&self, [up, right, down, left]: [Line; 4]) -> Vec<Shape> {
        let upright = [(up, down, true), (down, up, false)];
        let flat = [(left, right, true), (right, left, false)];
        let mut shapes = Vec::new();
        for (line, opposite, from_start) in upright {
            let arm = Arm {
                line,
                opposite,
                before: left,
                after: right,
                from_start,
            };
            for (across, along) in self.strokes(&arm, self.width, self.height) {
                shapes.push(rectangle(across, along));
            }
        }
        for (line, opposite, from_start) in flat {
            let arm = Arm {
                line,
                opposite,
                before: up,
                after: down,
                from_start,
            };
            for (across, along) in self.strokes(&arm, self.height, self.width) {
                shapes.push(rectangle(along, across));
            }
        }
        shapes
    }

    /// The strokes of an arm, each as its span across and along the arm.
    fn strokes(&self, arm: &Arm, breadth: f32, length: f32) -> Vec<(Span, Span)> {
        let double_start = |size: f32| ((size - self.light * 3.) / 2.).floor();
        // Which side of the middle each stroke is on: `false` is before.
        let strokes = match arm.line {
            Line::None => return Vec::new(),
            Line::Double => {
                let start = double_start(breadth);
                vec![
                    (start, self.light, false),
                    (start + self.light * 2., self.light, true),
                ]
            }
            line => {
                let thickness = self.thickness(line);
                vec![(middle(breadth, thickness), thickness, false)]
            }
        };
        strokes
            .into_iter()
            .map(|(across, thickness, is_after)| {
                let end = self.end(arm, is_after, length);
                let along = if arm.from_start {
                    (0., end)
                } else {
                    (end, length)
                };
                ((across, across + thickness), along)
            })
            .collect()
    }

    /// Where a stroke of an arm stops, to close the corner with the crossing lines.
    fn end(&self, arm: &Arm, is_after: bool, length: f32) -> f32 {
        let pick = |low: f32, high: f32, far: bool| if far == arm.from_start { high } else { low };
        if arm.before == N && arm.after == N {
            return (length / 2.).floor();
        }
        if arm.before == D || arm.after == D {
            let far = if arm.line == D {
                // A stroke turns at the first crossing stroke, unless it is on the outside.
                (if is_after { arm.after } else { arm.before }) == N
            } else {
                arm.before == N || arm.after == N || arm.opposite != N
            };
            let start = ((length - self.light * 3.) / 2.).floor();
            let first = if far == arm.from_start {
                start + self.light * 2.
            } else {
                start
            };
            return pick(first, first + self.light, true);
        }
        let thickness = self.thickness(arm.before).max(self.thickness(arm.after));
        let start = middle(length, thickness);
        pick(start, start + thickness, true)
    }

    fn thickness(&self, line: Line) -> f32 {
        match line {
            Line::None => 0.,
            Line::Heavy => self.light * 2.,
            Line::Light | Line::Double => self.light,
        }
    }

    fn dashes(&self, count: u8, thickness: f32, upright: bool) -> Vec<Shape> {
        let (length, breadth) = if upright {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        };
        let step = length / f32::from(count);
        let gap = (step / 3.).round().max(1.);
        let across = middle(breadth, thickness);
        let across = (across, across + thickness);
        (0..count)
            .map(|dash| {
                let start = (step * f32::from(dash)).round();
                let end = ((step * f32::from(dash + 1)).round() - gap).max(start + 1.);
                if upright {
                    rectangle(across, (start, end))
                } else {
                    rectangle((start, end), across)
                }
            })
            .collect()
    }

    /// The arc that leaves the cell to the right (`1`) or left, and at the bottom (`1`) or top.
    fn arc(&self, right: f32, down: f32) -> Shape {
        // The middle of the straight lines it connects to.
        let x = middle(self.width, self.light) + self.light / 2.;
        let y = middle(self.height, self.light) + self.light / 2.;
        let across = if right > 0. { self.width - x } else { x };
        let along = if down > 0. { self.height - y } else { y };
        let radius = across.min(along);
        Shape::Arc {
            from: (x, if down > 0. { self.height } else { 0. }),
            bend_start: (x, y + down * radius),
            control: (x, y),
            bend_end: (x + right * radius, y),
            to: (if right > 0. { self.width } else { 0. }, y),
        }
    }

    // The diagonals stay inside the cell, and are cut off flat at its top and bottom.
    fn falling(&self) -> Shape {
        let (x, y) = self.diagonal();
        let (width, height) = (self.width, self.height);
        Shape::Polygon(vec![
            (0., 0.),
            (x, 0.),
            (width, height - y),
            (width, height),
            (width - x, height),
            (0., y),
        ])
    }

    fn rising(&self) -> Shape {
        let (x, y) = self.diagonal();
        let (width, height) = (self.width, self.height);
        Shape::Polygon(vec![
            (width, 0.),
            (width, y),
            (x, height),
            (0., height),
            (0., height - y),
            (width - x, 0.),
        ])
    }

    /// How far a diagonal reaches from a corner along both edges.
    fn diagonal(&self) -> (f32, f32) {
        let half = self.width.hypot(self.height) * self.light / 2.;
        (half / self.height, half / self.width)
    }

    /// An arrow head of one line, from the `back` edge to a point at the `tip` edge.
    fn chevron(&self, back: f32, tip: f32) -> Shape {
        let half = self.height / 2.;
        let slant = self.width.hypot(half);
        let down = self.light * slant / self.width;
        let inward = (self.light * slant / half) * (back - tip).signum();
        Shape::Polygon(vec![
            (back, 0.),
            (tip, half),
            (back, self.height),
            (back, self.height - down),
            (tip + inward, half),
            (back, down),
        ])
    }

    fn block(&self, character: char) -> Vec<Shape> {
        let (width, height) = (self.width, self.height);
        let eighths = |size: f32, count: u32| (size * count as f32 / 8.).round();
        let number = u32::from(character);
        let (left, right) = ((0., eighths(width, 4)), (eighths(width, 4), width));
        let (upper, lower) = ((0., eighths(height, 4)), (eighths(height, 4), height));
        let all = ((0., width), (0., height));
        let shade = |opacity| {
            vec![Shape::Rectangle {
                left: 0.,
                top: 0.,
                right: width,
                bottom: height,
                opacity,
            }]
        };
        let parts = |parts: &[(Span, Span)]| parts.iter().map(|&(x, y)| rectangle(x, y)).collect();
        match character {
            '▀' => parts(&[(all.0, upper)]),
            // Eighths from the bottom, up to the full block.
            '▁'..='█' => parts(&[(all.0, (eighths(height, 0x2588 - number), height))]),
            // Eighths from the left, getting smaller.
            '▉'..='▏' => parts(&[((0., eighths(width, 0x2590 - number)), all.1)]),
            '▐' => parts(&[(right, all.1)]),
            '░' => shade(0.25),
            '▒' => shade(0.5),
            '▓' => shade(0.75),
            '▔' => parts(&[(all.0, (0., eighths(height, 1)))]),
            '▕' => parts(&[((eighths(width, 7), width), all.1)]),
            '▖' => parts(&[(left, lower)]),
            '▗' => parts(&[(right, lower)]),
            '▘' => parts(&[(left, upper)]),
            '▙' => parts(&[(left, upper), (left, lower), (right, lower)]),
            '▚' => parts(&[(left, upper), (right, lower)]),
            '▛' => parts(&[(left, upper), (right, upper), (left, lower)]),
            '▜' => parts(&[(left, upper), (right, upper), (right, lower)]),
            '▝' => parts(&[(right, upper)]),
            '▞' => parts(&[(right, upper), (left, lower)]),
            _ => parts(&[(right, upper), (left, lower), (right, lower)]),
        }
    }
}

fn middle(size: f32, thickness: f32) -> f32 {
    ((size - thickness) / 2.).floor()
}

fn rectangle((left, right): (f32, f32), (top, bottom): (f32, f32)) -> Shape {
    Shape::Rectangle {
        left,
        top,
        right,
        bottom,
        opacity: 1.,
    }
}
