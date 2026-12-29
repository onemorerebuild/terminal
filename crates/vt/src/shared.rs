use std::sync::Arc;

use parking_lot::{Mutex, MutexGuard};

use crate::Vt;

// SAFETY: libghostty-vt allows any thread, as long as only one uses the terminal at a time.
unsafe impl Send for Vt {}

#[derive(Clone)]
pub struct SharedVt(Arc<Mutex<Vt>>);

impl SharedVt {
    pub fn new(vt: Vt) -> Self {
        Self(Arc::new(Mutex::new(vt)))
    }

    pub fn write(&self, bytes: &[u8]) {
        let mut vt = self.0.lock();
        vt.write(bytes);
        MutexGuard::unlock_fair(vt);
    }

    pub fn lock(&self) -> MutexGuard<'_, Vt> {
        self.0.lock()
    }
}

#[cfg(test)]
mod tests {
    use std::{
        sync::{
            atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
            mpsc::channel,
        },
        thread,
        time::Duration,
    };

    use super::*;
    use crate::Colors;

    #[test]
    fn waiting_thread_gets_its_turn() {
        let colors = Colors {
            foreground: 0,
            background: 0,
        };
        let shared = SharedVt::new(Vt::new(24, 80, colors, channel().0).unwrap());
        let chunk = b"some output\r\n".repeat(1000);
        let written = AtomicUsize::new(0);
        let done = AtomicBool::new(false);

        let mut waits = Vec::new();
        thread::scope(|scope| {
            scope.spawn(|| {
                while !done.load(SeqCst) {
                    shared.write(&chunk);
                    written.fetch_add(1, SeqCst);
                }
            });
            for _ in 0..50 {
                thread::sleep(Duration::from_millis(1));
                let before = written.load(SeqCst);
                let vt = shared.lock();
                waits.push(written.load(SeqCst) - before);
                drop(vt);
            }
            done.store(true, SeqCst);
        });

        assert!(waits.iter().all(|&chunks| chunks <= 3), "{waits:?}");
    }
}
