use std::{os::unix::process::ExitStatusExt, path::Path};

use super::*;

#[test]
fn terminal_reads_what_shell_writes() {
    let (pty, shell) = open().unwrap();

    rustix::io::write(&shell, b"hello").unwrap();

    let mut buffer = [0; 16];
    let length = rustix::io::read(&pty.terminal, &mut buffer).unwrap();
    assert_eq!(&buffer[..length], b"hello");
}

#[test]
fn shell_sees_the_size() {
    let (pty, shell) = open().unwrap();

    pty.resize(Size {
        rows: 30,
        columns: 100,
    })
    .unwrap();

    let winsize = rustix::termios::tcgetwinsize(&shell).unwrap();
    assert_eq!((winsize.ws_row, winsize.ws_col), (30, 100));
}

#[test]
fn command_runs_on_the_pty() {
    let (_pty, shell) = open().unwrap();
    let mut command = Command::new("sh");
    command.args(["-c", "test -t 0 && test -t 1 && test -t 2"]);

    let status = spawn(shell, command).unwrap().wait().unwrap();

    assert!(status.success());
}

#[test]
fn pty_is_the_controlling_terminal() {
    let (pty, shell) = open().unwrap();
    pty.resize(Size {
        rows: 31,
        columns: 101,
    })
    .unwrap();
    let mut command = Command::new("sh");
    command.args([
        "-c",
        r#"
        test "$(stty size < /dev/tty)" = "31 101" || exit 1
        read -r _ _ _ _ group _ _ foreground _ < /proc/$$/stat
        test "$group" = "$foreground"
        "#,
    ]);

    let status = spawn(shell, command).unwrap().wait().unwrap();

    assert!(status.success());
}

#[test]
fn output_is_read_in_full() {
    let (pty, shell) = open().unwrap();
    let mut command = Command::new("seq");
    command.args(["1", "100000"]);
    let mut child = spawn(shell, command).unwrap();

    let mut output = Vec::new();
    let mut buffer = [0; 4096];
    loop {
        match pty.read(&mut buffer).unwrap() {
            0 => break,
            length => output.extend_from_slice(&buffer[..length]),
        }
    }
    child.wait().unwrap();

    let expected: String = (1..=100_000).map(|line| format!("{line}\r\n")).collect();
    assert!(output == expected.as_bytes());
}

#[test]
fn exit_is_noticed_while_background_process_runs() {
    let (pty, shell) = open().unwrap();
    let mut command = Command::new("sh");
    command.args(["-c", "set -m; sleep 5 & echo $!; exit 7"]);
    let mut child = spawn(shell, command).unwrap();
    let mut buffer = [0; 16];
    let length = pty.read(&mut buffer).unwrap();
    let background_pid = str::from_utf8(&buffer[..length]).unwrap().trim();

    let status = child.wait().unwrap();

    assert_eq!(status.code(), Some(7));
    assert!(Path::new("/proc").join(background_pid).exists());
}

#[test]
fn crash_is_noticed() {
    let (_pty, shell) = open().unwrap();
    let mut command = Command::new("sh");
    command.args(["-c", "kill -KILL $$"]);

    let status = spawn(shell, command).unwrap().wait().unwrap();

    assert_eq!(status.signal(), Some(9));
}

#[test]
fn shell_shows_its_prompt_and_stops_when_the_pty_closes() {
    let (pty, shell) = open().unwrap();
    let mut command = shell_command("sh", "xterm-256color");
    command.env("PS1", "prompt> ");
    let mut child = spawn(shell, command).unwrap();

    read_until(&pty, "prompt> ");
    drop(pty);

    child.wait().unwrap();
}

#[test]
fn shell_gets_term() {
    let (_pty, shell) = open().unwrap();
    let mut command = shell_command("sh", "some-term");
    command.args(["-c", r#"test "$TERM" = some-term"#]);

    let status = spawn(shell, command).unwrap().wait().unwrap();

    assert!(status.success());
}

#[test]
fn shell_runs_what_is_written() {
    let (pty, shell) = open().unwrap();
    let mut child = spawn(shell, shell_command("sh", "xterm-256color")).unwrap();

    pty.write(b"echo $((40+2))\n").unwrap();

    read_until(&pty, "42");
    drop(pty);
    child.wait().unwrap();
}

#[test]
fn shell_does_not_get_the_outer_terminal() {
    let command = shell_command("sh", "some-term");

    let removed: Vec<_> = command
        .get_envs()
        .filter(|(_, value)| value.is_none())
        .map(|(name, _)| name)
        .collect();

    assert_eq!(
        removed,
        ["TERM_PROGRAM", "TERM_PROGRAM_VERSION", "TMUX", "TMUX_PANE"]
    );
}

fn read_until(pty: &Pty, expected: &str) {
    let mut output = String::new();
    let mut buffer = [0; 64];
    while !output.contains(expected) {
        let length = pty.read(&mut buffer).unwrap();
        assert_ne!(length, 0, "{output}");
        output += str::from_utf8(&buffer[..length]).unwrap();
    }
}
