use libghostty_vt::{
    Terminal,
    effect::{DesktopNotification, OnBell, OnDesktopNotification},
};

use crate::Effects;

/// What a program wants the user to notice.
#[derive(Debug, PartialEq)]
pub enum Alert {
    Bell,
    /// The title is empty when the program gives none.
    Notification {
        title: String,
        body: String,
    },
}

impl OnBell for Effects {
    fn on_bell(&mut self, _: &Terminal<'_>) {
        #[expect(clippy::let_underscore_must_use, reason = "#134")]
        let _ = self.alerts.try_send(Alert::Bell);
    }
}

impl OnDesktopNotification for Effects {
    fn on_desktop_notification<'t>(
        &mut self,
        _: &'t Terminal<'_>,
        notification: DesktopNotification<'t>,
    ) {
        let text = |bytes| String::from_utf8_lossy(bytes).into_owned();
        #[expect(clippy::let_underscore_must_use, reason = "#134")]
        let _ = self.alerts.try_send(Alert::Notification {
            title: text(notification.title()),
            body: text(notification.body()),
        });
    }
}
