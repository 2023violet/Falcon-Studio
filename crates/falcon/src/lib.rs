//! Reads a FalconFOC motor controller over its UART V1 protocol, and drives one.
//!
//! [`link::Link`] only reads: it has no way to send a message that moves the motor or writes.
//! [`drive::Drive`] has. A virtual motor can be told anything; a real board only what [`board`] fixes,
//! to turn slowly for a few seconds. Connecting is not without effect either. HELLO opens a new
//! session, and the device then drops the motion command of the session before.

pub mod board;
pub mod device;
pub mod drive;
mod generated;
pub mod host;
pub mod link;
pub mod messages;
pub mod parameters;
mod priority;
mod rules;
pub mod serial;
pub mod session;
pub mod update;
pub mod virtual_motor;
pub mod wire;

