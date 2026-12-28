//! Reads a FalconFOC motor controller over its UART V1 protocol, and drives a virtual one.
//!
//! A real device can only be read: [`link::Link`], which serves serial ports, has no way to send a
//! message that moves the motor or writes. [`drive::Drive`] has, and is made from a
//! [`virtual_motor::VirtualMotor`] and from nothing else. Connecting is not without effect, though.
//! HELLO opens a new session, and the device then drops the motion command of the session before.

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
pub mod virtual_motor;
pub mod wire;

