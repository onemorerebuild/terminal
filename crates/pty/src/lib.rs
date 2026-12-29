use std::{
    io,
    os::{fd::OwnedFd, unix::process::CommandExt},
    process::{Child, Command},
};

use rustix::{
    io::Errno,
    process::{ioctl_tiocsctty, setsid},
    pty::{OpenptFlags, ioctl_tiocgptpeer, openpt, unlockpt},
    stdio::stdin,
    termios::{Winsize, tcsetwinsize},
};

pub struct Pty {
    terminal: OwnedFd,
}

pub struct Size {
    pub rows: u16,
    pub columns: u16,
}

impl Pty {
    pub fn resize(&self, size: Size) -> io::Result<()> {
        let winsize = Winsize {
            ws_row: size.rows,
            ws_col: size.columns,
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        Ok(tcsetwinsize(&self.terminal, winsize)?)
    }

    pub fn read(&self, buffer: &mut [u8]) -> io::Result<usize> {
        match rustix::io::read(&self.terminal, buffer) {
            Err(Errno::IO) => Ok(0),
            result => Ok(result?),
        }
    }

    pub fn write(&self, mut bytes: &[u8]) -> io::Result<()> {
        while !bytes.is_empty() {
            let length = rustix::io::write(&self.terminal, bytes)?;
            bytes = &bytes[length..];
        }
        Ok(())
    }
}

pub fn open() -> io::Result<(Pty, OwnedFd)> {
    let flags = OpenptFlags::RDWR | OpenptFlags::NOCTTY | OpenptFlags::CLOEXEC;

    let terminal = openpt(flags)?;
    unlockpt(&terminal)?;
    let shell = ioctl_tiocgptpeer(&terminal, flags)?;

    Ok((Pty { terminal }, shell))
}

const OUTER_TERMINAL: [&str; 4] = ["TERM_PROGRAM", "TERM_PROGRAM_VERSION", "TMUX", "TMUX_PANE"];

pub fn shell_command(program: &str, term: &str) -> Command {
    let mut command = Command::new(program);
    for name in OUTER_TERMINAL {
        command.env_remove(name);
    }
    command.env("TERM", term);
    command
}

pub fn spawn(shell: OwnedFd, mut command: Command) -> io::Result<Child> {
    // SAFETY: only system calls that are allowed between fork and exec.
    unsafe {
        command.pre_exec(|| {
            setsid()?;
            Ok(ioctl_tiocsctty(stdin())?)
        });
    }
    command
        .stdin(shell.try_clone()?)
        .stdout(shell.try_clone()?)
        .stderr(shell)
        .spawn()
}

#[cfg(test)]
mod tests;
