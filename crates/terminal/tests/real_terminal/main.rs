mod desktop;
mod screen;

use std::{error::Error, fs::File};

use desktop::Desktop;
use screen::Screen;

type Result<T = ()> = std::result::Result<T, Box<dyn Error>>;

// The tests of the whole way of the ticket tools wait for the same file, in
// `.pi/extensions/tickets/chain-in-test.ts`. It is free again when this process ends.
const TURN_FILE: &str = "/tmp/terminal-whole-way.lock";

const SHOWN: &str = "echo pasted > pasted";

// Shows the line, and waits until the terminal tells where the cursor is: then it has read the line.
const SHOW: &str = r"
printf '\033[2J\033[Hecho %s > %s\n' pasted pasted
stty -icanon -echo
printf '\033[6n'
dd bs=32 count=1 of=reply status=none
stty icanon echo
mv reply shown
";

#[test]
fn text_is_typed_shown_copied_and_pasted_until_the_shell_exits() {
    let _turn = take_turn().expect("no turn");
    let mut screen = Screen::open(&[("show", SHOW)]).expect("start failed");
    let mut desktop = start(&mut screen).expect("start failed");
    type_command(&mut screen).expect("typing failed");
    show_output(&mut screen).expect("output failed");
    copy(&mut screen, &mut desktop).expect("copy failed");
    paste(&mut screen).expect("paste failed");
    close(screen).expect("close failed");
}

fn take_turn() -> Result<File> {
    let file = File::create(TURN_FILE)?;
    file.lock()?;
    Ok(file)
}

fn start(screen: &mut Screen) -> Result<Desktop> {
    screen.wait_for_file(screen::SOCKET)?;
    let mut desktop = Desktop::connect(&screen.path(screen::SOCKET))?;
    screen.plug_in_keyboard()?;
    desktop.wait_for_keyboard()?;
    screen.start_terminal()?;
    desktop.wait_for_active_window()?;
    Ok(desktop)
}

fn type_command(screen: &mut Screen) -> Result {
    screen.type_line("touch typed")?;
    screen.wait_for_file("typed")
}

fn show_output(screen: &mut Screen) -> Result {
    screen.type_line(". ./show")?;
    screen.wait_for_file("shown")
}

fn copy(screen: &mut Screen, desktop: &mut Desktop) -> Result {
    desktop.drag_over_first_line()?;
    screen.press_ctrl_shift("c")?;
    // Keys are handled in order: when the shell gets this line, the terminal has copied.
    screen.type_line("touch copied")?;
    screen.wait_for_file("copied")?;
    let copied = screen.clipboard()?;
    if copied != SHOWN {
        return Err(format!("the clipboard has {copied:?}, not {SHOWN:?}").into());
    }
    Ok(())
}

fn paste(screen: &mut Screen) -> Result {
    screen.press_ctrl_shift("v")?;
    screen.type_line("")?;
    screen.wait_for_file("pasted")
}

fn close(mut screen: Screen) -> Result {
    screen.type_line("exit")?;
    let status = screen.wait_until_closed()?;
    if !status.success() {
        return Err(format!("the terminal ended with {status}").into());
    }
    Ok(())
}
