//! A connected device, and what can be read from it.

use crate::link::{AskError, Counts, Link, Port};
use crate::messages::{About, FaultSnapshot, Question, Telemetry, many_values, one_value};
use crate::parameters::{Parameter, TABLES, Table, Value};

#[derive(Debug)]
pub enum OpenError {
    Ask(AskError),
    /// The device may number its parameters differently, so their values could be read wrongly.
    UnknownParameterTable { device: u32 },
}

impl std::fmt::Display for OpenError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            OpenError::Ask(e) => e.fmt(f),
            OpenError::UnknownParameterTable { device } => write!(
                f,
                "this program does not know the device's parameter table 0x{device:08X}; import that firmware's table first"
            ),
        }
    }
}

impl std::error::Error for OpenError {}

pub struct Device<P> {
    link: Link<P>,
    about: About,
    table: &'static Table,
}

impl<P: Port> Device<P> {
    /// Says HELLO. If another program was driving the motor, the device drops that command.
    pub fn open(port: P) -> Result<Self, OpenError> {
        let mut link = Link::new(port);
        let answer = link.ask(&Question::Hello).map_err(OpenError::Ask)?;
        let about = About::read(&answer).map_err(|e| OpenError::Ask(e.into()))?;
        let table = TABLES
            .iter()
            .find(|t| t.fingerprint == about.parameter_table)
            .ok_or(OpenError::UnknownParameterTable { device: about.parameter_table })?;
        Ok(Device { link, about, table })
    }

    pub fn about(&self) -> &About {
        &self.about
    }

    pub fn table(&self) -> &'static Table {
        self.table
    }

    pub fn counts(&self) -> Counts {
        self.link.counts()
    }

    pub fn telemetry(&mut self) -> Result<Telemetry, AskError> {
        Ok(Telemetry::read(&self.link.ask(&Question::Telemetry)?)?)
    }

    /// `None` when the device keeps none.
    pub fn fault_snapshot(&mut self) -> Result<Option<FaultSnapshot>, AskError> {
        Ok(FaultSnapshot::read(&self.link.ask(&Question::FaultSnapshot)?)?)
    }

    /// Every parameter. `None` stands for one the device refuses to give.
    pub fn parameters(&mut self) -> Result<Vec<(&'static Parameter, Option<Value>)>, AskError> {
        let mut all = Vec::with_capacity(self.table.parameters.len());
        for part in self.table.parameters.chunks(32) {
            match self.link.ask(&Question::Parameters(part.iter().map(|p| p.id).collect())) {
                Ok(answer) => {
                    let raw = many_values(&answer, part.len())?;
                    all.extend(part.iter().zip(raw).map(|(p, raw)| (p, Some(p.kind.value(raw)))));
                }
                // One refused parameter fails the whole request, so they are asked one by one.
                Err(AskError::Refused(_)) => {
                    for p in part {
                        all.push((p, match self.link.ask(&Question::Parameter(p.id)) {
                            Ok(answer) => Some(p.kind.value(one_value(&answer)?)),
                            Err(AskError::Refused(_)) => None,
                            Err(e) => return Err(e),
                        }));
                    }
                }
                Err(e) => return Err(e),
            }
        }
        Ok(all)
    }
}
