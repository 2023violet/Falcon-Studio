//! A real board: whether it still is what it was, its limits before a run, and the rehearsal.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::thread;
use std::time::Duration;

use serde_json::{Map, Value as Json, json};

use super::connect::{granted, tune};
use super::motion::Plan;
use super::{Permit, Refusal, Reply, RunPhase, Session, State};
use crate::board::{BOARD1, LONGEST, limit_of, limits, same};
use crate::drive::Drive;
use crate::generated::TABLES;
use crate::messages::{Mode, Question, many_values};
use crate::rules::Values;

/// How long a rehearsal keeps the command alive.
pub const REHEARSAL: Duration = Duration::from_secs(60);

/// What tells one board and one calibration from another, besides everything the device can save.
/// The counts of its storage are among them: whatever anybody saves shows.
const IDENTITY: [&str; 9] = [
    "pole-pairs", "electrical-offset", "commutation-valid", "encoder-cpr", "runtime-direction", "source-direction",
    "store-state", "store-loaded-sequence", "store-stored-sequence",
];

/// The board connected now.
#[derive(Clone)]
pub(super) struct Connected {
    /// Its firmware cannot drive the power stage.
    pub locked: bool,
}

/// What was found when a board was connected.
pub(super) struct Found<'a> {
    pub values: &'a Values,
    pub tables: &'a Map<String, Json>,
    pub firmware: &'a str,
    pub locked: bool,
    /// The device says that its memory differs from its storage.
    pub unsaved: bool,
}

/// Refuses a board that is not what it was when its firmware was locked. The first locked one is
/// kept as the measure; one that can move is never the first.
pub(super) fn known(kept: &Path, facts: &[(&str, f64)], found: &Found) -> Result<(), Refusal> {
    let mut differs: Vec<Json> = facts.iter()
        .map(|(name, wanted)| (*name, found.values.get(name).copied().flatten(), Some(*wanted)))
        .filter(|(_, now, wanted)| !agree(*now, *wanted))
        .map(|(name, now, wanted)| json!({ "name": name, "now": now, "kept": wanted }))
        .collect();
    let before: Option<Json> = match fs::read_to_string(kept) {
        Ok(text) => Some(serde_json::from_str(&text).map_err(|e| Refusal::from("board-record").with("detail", e.to_string()))?),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(Refusal::from("board-record").with("detail", e.to_string())),
    };
    // Whether what is not saved is explained by the limits of an earlier run.
    let mut limited = false;
    if let Some(before) = &before {
        if before["firmware"] != found.firmware { differs.push(json!({ "name": "firmware", "now": null, "kept": null })); }
        for p in TABLES[0].parameters.iter().filter(|p| p.saved || IDENTITY.contains(&p.name)) {
            let (now, then) = (found.values.get(p.name).copied().flatten(), before["values"][p.name].as_f64());
            if agree(now, then) { continue; }
            if limit_of(p.name).is_some_and(|limit| agree(now, Some(limit))) { limited = true; continue; }
            differs.push(json!({ "name": p.name, "now": now, "kept": then }));
        }
        for (name, now) in found.tables {
            let list = |v: &Json| v.as_array().map(|a| a.iter().map(Json::as_f64).collect::<Vec<_>>());
            let alike = match (list(now), list(&before["tables"][name])) {
                (Some(a), Some(b)) => a.len() == b.len() && a.iter().zip(&b).all(|(a, b)| agree(*a, *b)),
                (a, b) => a.is_none() && b.is_none(),
            };
            if !alike { differs.push(json!({ "name": name, "now": null, "kept": null })); }
        }
    }
    if !differs.is_empty() { return Err(Refusal::from("board-differs").with("differs", differs)); }
    if found.unsaved && !limited { return Err("board-unsaved".into()); }
    if before.is_some() { return Ok(()); }
    if !found.locked { return Err("board-unknown".into()); }
    keep(kept, found).map_err(|e| Refusal::from("board-record").with("detail", e.to_string()))
}

pub(super) fn agree(now: Option<f64>, then: Option<f64>) -> bool {
    match (now, then) { (Some(a), Some(b)) => same(a, b), (a, b) => a.is_none() && b.is_none() }
}

/// Never over an earlier one: only a person takes that away.
fn keep(path: &Path, found: &Found) -> std::io::Result<()> {
    if let Some(folder) = path.parent() { fs::create_dir_all(folder)?; }
    let values: Map<String, Json> = TABLES[0].parameters.iter().filter(|p| p.saved || IDENTITY.contains(&p.name))
        .map(|p| (p.name.to_string(), json!(found.values.get(p.name).copied().flatten()))).collect();
    let text = serde_json::to_string_pretty(&json!({ "firmware": found.firmware, "values": values, "tables": found.tables }))?;
    let mut file = File::create_new(path)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()
}

/// The facts a real board must show even when it is seen for the first time.
pub(super) fn facts(real: bool) -> &'static [(&'static str, f64)] {
    if real { &BOARD1 } else { &BOARD1[..3] }
}

impl State {
    /// Why something other than running slowly is refused.
    pub(super) fn barred(&self) -> Option<Refusal> {
        self.board.is_some().then(|| "not-on-a-board".into())
    }
}

impl Session {
    /// Puts the fixed limits in force and reads them back from the device. Before every run: the board
    /// may have been restarted since the last one.
    pub(super) fn bound(&self, drive: &Drive) -> Result<(), Refusal> {
        let now = in_force(drive)?;
        for ((p, limit), now) in limits().zip(&now) {
            if *now == limit { continue; }
            let result = tune(drive, p, limit)?;
            if result != "APPLIED" { return Err(Refusal::from("device").with("result", result).with("name", p.name)); }
        }
        let after = in_force(drive)?;
        if let Some(((p, _), _)) = limits().zip(&after).find(|((_, limit), now)| limit != *now) {
            return Err(Refusal::from("limits-not-taken").with("name", p.name));
        }
        let mut s = self.lock();
        for (p, limit) in limits() { s.values.insert(p.name, limit.number()); }
        self.event(&mut s, "limited", json!({}));
        Ok(())
    }

    /// Everything of a run but switching on: the limits are written, and a command that asks for no
    /// motion is kept alive. Only with locked firmware.
    pub fn rehearse(&self, permit: Permit, owner: Option<String>) -> Reply {
        if !self.lock().board.as_ref().is_some_and(|b| b.locked) { return Err("not-locked".into()); }
        let plan = Plan { kind: "rehearsal", time: LONGEST, looped: None, mode: Mode::Velocity, size: None, from: None, values: vec![0.0], owner };
        let id = self.begin(permit, plan)?;
        let (session, rehearsal) = (self.clone(), id.clone());
        thread::spawn(move || {
            thread::sleep(REHEARSAL);
            if session.lock().running(&rehearsal).is_some_and(|r| r.phase == RunPhase::Running) { let _ = session.stop("finished"); }
        });
        Ok([("id".into(), id.into())].into_iter().collect())
    }

    /// For whoever hands on what the drive tells, and so must not wait for more of it. The stop goes out
    /// before this returns: later, it would also undo a start made after this run has ended.
    pub(super) fn confirm_later(&self, why: &str) {
        let halt = self.halt(why);
        thread::spawn(move || { let _ = halt.confirm(); });
    }

    /// The drive has told a board's motor to stop. That is repeated until the device reports it off.
    pub(super) fn halted(&self, generation: u64, why: &'static str) {
        let mut s = self.lock();
        if s.generation != generation { return; }
        s.stopping(why);
        self.event(&mut s, "halted", json!({ "why": why }));
        self.changed(&s);
        drop(s);
        self.confirm_later(why);
    }
}

fn in_force(drive: &Drive) -> Result<Vec<crate::parameters::Value>, Refusal> {
    let asked: Vec<_> = limits().map(|(p, _)| p).collect();
    let body = granted(drive.ask(&Question::Parameters(asked.iter().map(|p| p.id).collect())))?;
    Ok(asked.iter().zip(many_values(&body, asked.len())?).map(|(p, raw)| p.kind.value(raw)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored() -> Values {
        let mut values: Values = TABLES[0].parameters.iter().map(|p| (p.name, Some(1.0))).collect();
        for (name, value) in BOARD1 { values.insert(name, Some(f64::from(value as f32))); }
        for (name, value) in [("velocity-limit", 12.0), ("command-lease-us", 2500.0), ("iq-limit", 2.5), ("remote-current-cap", 2.5), ("electrical-offset", 1.2345)] { values.insert(name, Some(value)); }
        values
    }

    fn with(more: &[(&'static str, f64)]) -> Values {
        let mut values = stored();
        for (name, value) in more { values.insert(name, Some(*value)); }
        values
    }

    #[test]
    fn a_board_must_be_what_it_was_when_it_was_locked() {
        let folder = std::env::temp_dir().join(format!("falcon-board-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let kept = folder.join("board.json");
        let tables = json!({ "cogging": [0.1, 0.2], "encoder": null }).as_object().cloned().unwrap();
        let ask = |values: &Values, tables: &Map<String, Json>, locked, unsaved| known(&kept, facts(true), &Found { values, tables, firmware: "1.0", locked, unsaved });
        let why = |answer: Result<(), Refusal>| answer.unwrap_err().reason;
        let named = |answer: Result<(), Refusal>| answer.unwrap_err().more["differs"].as_array().unwrap().iter().map(|d| d["name"].as_str().unwrap().to_string()).collect::<Vec<_>>();

        assert_eq!(why(ask(&stored(), &tables, false, false)), "board-unknown", "one that can move is never the first");
        assert_eq!(why(ask(&stored(), &tables, true, true)), "board-unsaved");
        assert_eq!(named(ask(&with(&[("velocity-kp", 0.0159)]), &tables, true, false)), ["velocity-kp"], "not as the firmware's records have it");
        assert!(!kept.exists(), "nothing of that was kept");
        ask(&stored(), &tables, true, false).unwrap();
        ask(&stored(), &tables, false, false).unwrap();

        assert_eq!(named(ask(&with(&[("electrical-offset", 1.2355)]), &tables, false, false)), ["electrical-offset"]);
        assert_eq!(named(ask(&with(&[("store-stored-sequence", 24.0)]), &tables, false, false)), ["store-stored-sequence"], "somebody has saved something");
        assert_eq!(named(ask(&stored(), json!({ "cogging": [0.1, 0.3], "encoder": null }).as_object().unwrap(), false, false)), ["cogging"]);
        assert_eq!(named(ask(&stored(), json!({ "cogging": [0.1, 0.2], "encoder": [1.0] }).as_object().unwrap(), false, false)), ["encoder"]);

        // The limits of an earlier run are still in its memory.
        let left = with(&[("velocity-limit", 10.0), ("command-lease-us", 100_000.0), ("iq-limit", f64::from(0.6f32)), ("remote-current-cap", f64::from(0.6f32))]);
        ask(&left, &tables, false, true).unwrap();
        assert_eq!(why(ask(&stored(), &tables, false, true)), "board-unsaved");
        assert_eq!(named(ask(&with(&[("iq-limit", 0.7)]), &tables, false, true)), ["iq-limit"], "neither the stored value nor ours");
        let newer = known(&kept, facts(true), &Found { values: &stored(), tables: &tables, firmware: "1.1", locked: false, unsaved: false });
        assert_eq!(named(newer), ["firmware"]);
        let mut unread = stored();
        unread.insert("velocity-limit", None);
        assert_eq!(named(ask(&unread, &tables, false, false)), ["velocity-limit"]);

        fs::write(&kept, "{").unwrap();
        assert_eq!(why(ask(&stored(), &tables, false, false)), "board-record");
        fs::remove_dir_all(&folder).unwrap();
    }
}
