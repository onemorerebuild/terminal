use std::sync::Arc;

use parking_lot::{Mutex, MutexGuard};

use crate::{Vt, frame::Camera};

// SAFETY: libghostty-vt allows any thread, as long as only one uses the terminal at a time.
unsafe impl Send for Vt {}

// SAFETY: the same holds for the render state, which is only used behind its lock.
unsafe impl Send for Camera {}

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
