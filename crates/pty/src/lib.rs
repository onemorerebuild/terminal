use std::{io, os::fd::OwnedFd};

use rustix::pty::{OpenptFlags, ioctl_tiocgptpeer, openpt, unlockpt};

pub struct Pty {
    pub terminal: OwnedFd,
    pub shell: OwnedFd,
}

pub fn open() -> io::Result<Pty> {
    let flags = OpenptFlags::RDWR | OpenptFlags::NOCTTY | OpenptFlags::CLOEXEC;

    let terminal = openpt(flags)?;
    unlockpt(&terminal)?;
    let shell = ioctl_tiocgptpeer(&terminal, flags)?;

    Ok(Pty { terminal, shell })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_reads_what_shell_writes() {
        let pty = open().unwrap();

        rustix::io::write(&pty.shell, b"hello").unwrap();

        let mut buffer = [0; 16];
        let length = rustix::io::read(&pty.terminal, &mut buffer).unwrap();
        assert_eq!(&buffer[..length], b"hello");
    }
}
