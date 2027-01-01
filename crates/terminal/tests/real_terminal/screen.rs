use std::{
    env,
    fs::{self, File},
    io::Write,
    os::unix::process::CommandExt,
    path::PathBuf,
    process::{self, Child, Command, ExitStatus, Stdio},
    thread::sleep,
    time::Duration,
};

use rustix::{
    io::Errno,
    process::{Pid, Signal, kill_process_group},
};

use crate::Result;

pub const SOCKET: &str = "wayland-0";
const LOG: &str = "log";

// When the screen is gone, every step that waits for it ends too.
const SECONDS_TO_LIVE: &str = "25";

const WAIT_FOR_A_LINE_THEN_START: &str = r#"read -r line; exec "$0""#;

pub struct Screen {
    process: Child,
    keyboard: Option<Child>,
    folder: PathBuf,
}

impl Screen {
    pub fn open(files: &[(&str, &str)]) -> Result<Self> {
        let folder = env::temp_dir().join(format!("real-terminal-{}", process::id()));
        fs::create_dir(&folder)?;
        fs::write(folder.join("config.toml"), "[shell]\nprogram = \"sh\"\n")?;
        for (name, text) in files {
            fs::write(folder.join(name), text)?;
        }
        let log = File::create(folder.join(LOG))?;
        let process = Command::new("timeout")
            .args(["--signal=KILL", SECONDS_TO_LIVE, "hidden"])
            .args(["sh", "-c", WAIT_FOR_A_LINE_THEN_START])
            .arg(env!("CARGO_BIN_EXE_terminal"))
            .current_dir(&folder)
            .env("HOME", &folder)
            .env("XDG_RUNTIME_DIR", &folder)
            .env("TERMINAL_CONFIG", folder.join("config.toml"))
            .env("WLR_RENDERER", "pixman")
            .env("VK_DRIVER_FILES", env::var("SOFTWARE_VULKAN_DRIVER")?)
            .env_remove("DBUS_SESSION_BUS_ADDRESS")
            .process_group(0)
            .stdin(Stdio::piped())
            .stdout(log.try_clone()?)
            .stderr(log)
            .spawn()?;
        Ok(Self {
            process,
            keyboard: None,
            folder,
        })
    }

    // Each run of `wtype` is a new keyboard. A terminal without any keyboard misses the first keys
    // of a new one, so this one stays from before the terminal starts.
    pub fn plug_in_keyboard(&mut self) -> Result {
        let keyboard = self
            .command("wtype")
            .args(["-s", "30000"])
            .process_group(self.process.id().try_into()?)
            .spawn()?;
        self.keyboard = Some(keyboard);
        Ok(())
    }

    pub fn start_terminal(&mut self) -> Result {
        let mut input = self.process.stdin.take().ok_or("already started")?;
        Ok(input.write_all(b"\n")?)
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.folder.join(name)
    }

    pub fn wait_for_file(&mut self, name: &str) -> Result {
        while !self.path(name).exists() {
            if let Some(status) = self.process.try_wait()? {
                return Err(format!("no file `{name}`, and the screen ended with {status}").into());
            }
            sleep(Duration::from_millis(20));
        }
        Ok(())
    }

    pub fn type_line(&self, text: &str) -> Result {
        self.press(&[text, "-k", "Return"])
    }

    pub fn press_ctrl_shift(&self, key: &str) -> Result {
        self.press(&["-M", "ctrl", "-M", "shift", "-k", key])
    }

    fn press(&self, keys: &[&str]) -> Result {
        self.run("wtype", keys)?;
        Ok(())
    }

    pub fn clipboard(&self) -> Result<String> {
        self.run("wl-paste", &["--no-newline"])
    }

    fn run(&self, program: &str, arguments: &[&str]) -> Result<String> {
        let output = self.command(program).args(arguments).output()?;
        if !output.status.success() {
            let error = String::from_utf8_lossy(&output.stderr);
            return Err(format!("{program}: {}", error.trim()).into());
        }
        Ok(String::from_utf8(output.stdout)?)
    }

    fn command(&self, program: &str) -> Command {
        let mut command = Command::new(program);
        command
            .env("XDG_RUNTIME_DIR", &self.folder)
            .env("WAYLAND_DISPLAY", SOCKET);
        command
    }

    pub fn wait_until_closed(&mut self) -> Result<ExitStatus> {
        Ok(self.process.wait()?)
    }

    fn clean_up(&mut self) -> Result {
        match kill_process_group(Pid::from_child(&self.process), Signal::KILL) {
            Ok(()) | Err(Errno::SRCH) => {}
            Err(error) => return Err(error.into()),
        }
        self.process.wait()?;
        if let Some(keyboard) = &mut self.keyboard {
            keyboard.wait()?;
        }
        // The test only shows what is printed when it fails.
        println!("{}", fs::read_to_string(self.path(LOG))?);
        Ok(fs::remove_dir_all(&self.folder)?)
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        if let Err(error) = self.clean_up() {
            println!("clean up: {error}");
        }
    }
}
