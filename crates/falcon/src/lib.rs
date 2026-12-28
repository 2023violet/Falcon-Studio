//! Reads a FalconFOC motor controller over its UART V1 protocol.
//!
//! There is no way to move the motor or to write to the device through this library: it does not
//! know those messages. Connecting is not without effect, though. HELLO opens a new session, and the
//! device then drops the motion command of the session before.

pub mod device;
mod generated;
pub mod link;
pub mod messages;
pub mod parameters;
pub mod serial;
pub mod virtual_motor;
pub mod wire;

