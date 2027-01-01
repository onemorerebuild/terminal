use std::{os::unix::net::UnixStream, path::Path};

use wayland_client::{
    Connection, Dispatch, EventQueue, Proxy, QueueHandle, WEnum, delegate_noop,
    event_created_child,
    globals::{GlobalListContents, registry_queue_init},
    protocol::{
        wl_pointer::ButtonState,
        wl_registry::WlRegistry,
        wl_seat::{self, Capability, WlSeat},
    },
};
use wayland_protocols_wlr::{
    foreign_toplevel::v1::client::{
        zwlr_foreign_toplevel_handle_v1::{self, State, ZwlrForeignToplevelHandleV1},
        zwlr_foreign_toplevel_manager_v1::{self, ZwlrForeignToplevelManagerV1},
    },
    virtual_pointer::v1::client::{
        zwlr_virtual_pointer_manager_v1::ZwlrVirtualPointerManagerV1,
        zwlr_virtual_pointer_v1::ZwlrVirtualPointerV1,
    },
};

use crate::Result;

const WIDTH: u32 = 1280;
const HEIGHT: u32 = 720;
const INSIDE_FIRST_LINE: u32 = 10;
const LEFT_BUTTON: u32 = 0x110;

pub struct Desktop {
    events: EventQueue<Seen>,
    seen: Seen,
    mouse: ZwlrVirtualPointerV1,
}

#[derive(Default)]
struct Seen {
    keyboard: bool,
    active_window: bool,
}

impl Desktop {
    pub fn connect(socket: &Path) -> Result<Self> {
        let connection = Connection::from_socket(UnixStream::connect(socket)?)?;
        let (globals, events) = registry_queue_init(&connection)?;
        let handle = events.handle();
        let _seat: WlSeat = globals.bind(&handle, 1..=1, ())?;
        let _windows: ZwlrForeignToplevelManagerV1 = globals.bind(&handle, 1..=1, ())?;
        let mice: ZwlrVirtualPointerManagerV1 = globals.bind(&handle, 1..=1, ())?;
        let mouse = mice.create_virtual_pointer(None, &handle, ());
        Ok(Self {
            events,
            seen: Seen::default(),
            mouse,
        })
    }

    pub fn wait_for_keyboard(&mut self) -> Result {
        while !self.seen.keyboard {
            self.events.blocking_dispatch(&mut self.seen)?;
        }
        Ok(())
    }

    pub fn wait_for_active_window(&mut self) -> Result {
        while !self.seen.active_window {
            self.events.blocking_dispatch(&mut self.seen)?;
        }
        Ok(())
    }

    pub fn drag_over_first_line(&mut self) -> Result {
        move_to(&self.mouse, 1);
        button(&self.mouse, ButtonState::Pressed);
        move_to(&self.mouse, WIDTH - 1);
        button(&self.mouse, ButtonState::Released);
        self.events.roundtrip(&mut self.seen)?;
        Ok(())
    }
}

fn move_to(mouse: &ZwlrVirtualPointerV1, x: u32) {
    mouse.motion_absolute(0, x, INSIDE_FIRST_LINE, WIDTH, HEIGHT);
    mouse.frame();
}

fn button(mouse: &ZwlrVirtualPointerV1, state: ButtonState) {
    mouse.button(0, LEFT_BUTTON, state);
    mouse.frame();
}

impl Dispatch<WlSeat, ()> for Seen {
    fn event(
        seen: &mut Self,
        _: &WlSeat,
        event: wl_seat::Event,
        (): &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_seat::Event::Capabilities {
            capabilities: WEnum::Value(devices),
        } = event
        {
            seen.keyboard = devices.contains(Capability::Keyboard);
        }
    }
}

impl Dispatch<ZwlrForeignToplevelHandleV1, ()> for Seen {
    fn event(
        seen: &mut Self,
        _: &ZwlrForeignToplevelHandleV1,
        event: zwlr_foreign_toplevel_handle_v1::Event,
        (): &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let zwlr_foreign_toplevel_handle_v1::Event::State { state } = event {
            let active = u32::from(State::Activated).to_ne_bytes();
            seen.active_window = state.chunks(4).any(|one| one == active);
        }
    }
}

impl Dispatch<ZwlrForeignToplevelManagerV1, ()> for Seen {
    fn event(
        _: &mut Self,
        _: &ZwlrForeignToplevelManagerV1,
        _: zwlr_foreign_toplevel_manager_v1::Event,
        (): &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }

    event_created_child!(Self, ZwlrForeignToplevelManagerV1, [
        zwlr_foreign_toplevel_manager_v1::EVT_TOPLEVEL_OPCODE => (ZwlrForeignToplevelHandleV1, ()),
    ]);
}

impl Dispatch<WlRegistry, GlobalListContents> for Seen {
    fn event(
        _: &mut Self,
        _: &WlRegistry,
        _: <WlRegistry as Proxy>::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

delegate_noop!(Seen: ZwlrVirtualPointerManagerV1);
delegate_noop!(Seen: ZwlrVirtualPointerV1);
