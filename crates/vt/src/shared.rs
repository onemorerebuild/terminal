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
