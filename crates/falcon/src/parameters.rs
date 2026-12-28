//! The parameter tables of the firmware versions this library knows, and the values read from them.

pub use crate::generated::TABLES;

#[derive(Debug)]
pub struct Table {
    /// The firmware computes it from every parameter's number, name, type, unit and range.
    pub fingerprint: u32,
    /// A firmware commit that has this table. Others may have it too.
    pub commit: &'static str,
    pub parameters: &'static [Parameter],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    U32,
    F32,
}

#[derive(Debug)]
pub struct Parameter {
    pub id: u16,
    pub name: &'static str,
    pub kind: Kind,
    pub unit: &'static str,
    pub writable: bool,
    /// The device keeps it over a restart once told to save.
    pub saved: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Value {
    U32(u32),
    F32(f32),
}

impl Table {
    pub fn parameter(&self, name: &str) -> Option<&'static Parameter> {
        self.parameters.iter().find(|p| p.name == name)
    }
}

impl Value {
    /// As a number a person reads. `None` for what is not one.
    pub fn number(self) -> Option<f64> {
        match self {
            Value::U32(v) => Some(v.into()),
            Value::F32(v) => v.is_finite().then(|| v.into()),
        }
    }
}

impl Kind {
    pub(crate) fn value(self, raw: [u8; 4]) -> Value {
        match self {
            Kind::U32 => Value::U32(u32::from_le_bytes(raw)),
            Kind::F32 => Value::F32(f32::from_le_bytes(raw)),
        }
    }
}
