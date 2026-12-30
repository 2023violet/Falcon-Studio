//! Another firmware for the motor: what is asked before, kept before, and compared after.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde_json::{Map, Value as Json, json};

use super::board::agree;
use super::{Phase, Refusal, Reply, Session, Source, State, To, few_letters, now_ms, stamp};
use crate::generated::TABLES;
use crate::messages::About;
use crate::rules::Values;
use crate::update::{Found, Identity, Image, Trouble, Update};
use crate::virtual_motor::VirtualMotor;

/// How often the progress is told.
const TELL: Duration = Duration::from_millis(100);

/// A firmware to put in.
pub struct Install {
    pub image: Vec<u8>,
    /// Somebody has said that it may be an older one.
    pub older: bool,
    /// The folder for what the device had before.
    pub kept: PathBuf,
    /// Which motor, when none is connected: one that waits for a firmware.
    pub source: Option<Source>,
}

impl From<Trouble> for Refusal {
    fn from(why: Trouble) -> Self {
        let mut refusal = Refusal::from(why.reason).with("erased", why.erased);
        if !why.detail.is_empty() { refusal = refusal.with(if why.reason == "device" { "result" } else { "detail" }, why.detail); }
        refusal
    }
}

/// What a firmware must leave as it was.
struct Settings {
    values: Values,
    tables: Map<String, Json>,
}

impl Settings {
    fn of(s: &State) -> Self {
        let mut values: Values = TABLES[0].parameters.iter().filter(|p| p.saved).map(|p| (p.name, s.values.get(p.name).copied().flatten())).collect();
        // Widened by this host for a run, in memory only.
        if s.own_lease.is_some() { values.insert("command-lease-us", s.own_lease); }
        Settings { values, tables: s.tables.clone() }
    }

    /// The names of what is not the same any more.
    fn differs(&self, now: &Settings) -> Vec<String> {
        let values = self.values.iter().filter(|(name, was)| !agree(**was, now.values.get(*name).copied().flatten())).map(|(name, _)| name.to_string());
        let tables = self.tables.iter().filter(|(name, was)| now.tables.get(*name) != Some(*was)).map(|(name, _)| name.clone());
        values.chain(tables).collect()
    }

    fn keep(&self, folder: &Path, at: u64, device: &Json) -> std::io::Result<PathBuf> {
        fs::create_dir_all(folder)?;
        let path = folder.join(format!("{}-{}.json", stamp(at), few_letters()));
        let mut file = File::create_new(&path)?;
        file.write_all(serde_json::to_string_pretty(&json!({ "at": at, "device": device, "values": self.values, "tables": self.tables }))?.as_bytes())?;
        file.sync_all()?;
        Ok(path)
    }
}

fn told(identity: &Identity) -> Json {
    let [a, b, c] = identity.version;
    json!({ "firmware": format!("{a}.{b}.{c}"), "locked": identity.locked, "build": build(Some(identity.build)) })
}

/// As it is written down for people; null for firmware that has none.
pub(super) fn build(number: Option<u32>) -> Json {
    number.map_or(Json::Null, |n| format!("{n:08x}").into())
}

fn version(firmware: &str) -> Vec<u32> {
    firmware.split('.').map(|n| n.parse().unwrap_or(0)).collect()
}

/// Against the firmware of the motor connected now.
fn compare(s: &State, image: &Image) -> (bool, bool) {
    let Some(device) = s.device.as_ref().filter(|_| s.phase == Phase::Open) else { return (false, false) };
    let older = image.identity.version.map(u32::from).to_vec() < version(device["firmware"].as_str().unwrap_or_default());
    (older, device["build"] == build(Some(image.identity.build)))
}

impl Session {
    /// What a firmware file is, and how it stands to what the motor has. Nothing is sent.
    pub fn inspect(&self, bytes: Vec<u8>) -> Reply {
        let size = bytes.len();
        let image = Image::read(bytes)?;
        let (older, same) = compare(&self.lock(), &image);
        let Json::Object(mut facts) = told(&image.identity) else { unreachable!("it is an object") };
        facts.extend([("bytes".to_string(), size.into()), ("older".to_string(), older.into()), ("same".to_string(), same.into())]);
        Ok(facts)
    }

    /// Puts another firmware in, connects anew and compares. The motor stands before and after.
    pub fn update(&self, install: Install) -> Reply {
        let image = Image::read(install.image)?;
        let at = now_ms();
        let (source, before, drive) = {
            let mut s = self.lock();
            let source = match s.phase {
                Phase::Open => s.source.clone(),
                Phase::Closed | Phase::Lost => install.source,
                Phase::Opening => return Err("already-open".into()),
                Phase::Updating => return Err("updating".into()),
            }.ok_or("closed")?;
            // A board is another matter: src/update.rs says what is missing for it.
            if !matches!(source.to, To::Virtual { .. }) { return Err("not-on-a-board".into()); }
            let mut before = None;
            if s.phase == Phase::Open {
                if let Some(why) = s.busy(true) { return Err(why); }
                if s.unsaved() { return Err("unsaved".into()); }
                let (older, same) = compare(&s, &image);
                if same { return Err("same-firmware".into()); }
                if older && !install.older { return Err("older-firmware".into()); }
                let settings = Settings::of(&s);
                let device = s.device.clone().unwrap_or_default();
                let file = settings.keep(&install.kept, at, &device).map_err(|e| Refusal::from("not-kept").with("detail", e.to_string()))?;
                before = Some((settings, device, file));
            }
            s.generation += 1;
            let drive = self.shut(&mut s, Phase::Updating);
            s.source = Some(source.clone());
            s.device = None;
            s.update = Some(json!({
                "running": true, "at": at, "sent": 0, "bytes": 0, "to": told(&image.identity),
                "from": before.as_ref().map(|(_, device, _)| device), "kept": before.as_ref().map(|(_, _, file)| file.display().to_string()),
            }));
            self.event(&mut s, "updating", json!({ "to": told(&image.identity) }));
            self.changed(&s);
            (source, before, drive)
        };
        // Its storage must have been let go of before the next one takes it up.
        if let Some(drive) = drive { drive.end(); }
        let done = self.put(&source, &image).map_err(|why| if why.reason == "closed" { Trouble { reason: "interrupted", ..why } } else { why });
        {
            let mut s = self.lock();
            s.phase = Phase::Closed;
            if let Err(why) = done {
                self.over(&mut s, json!({ "failure": why.reason, "detail": why.detail, "erased": why.erased }));
                self.event(&mut s, "update-failed", json!({ "why": why.reason, "erased": why.erased }));
                self.changed(&s);
                return Err(why.into());
            }
            self.event(&mut s, "updated", json!({ "to": told(&image.identity) }));
        }
        // It is in, whatever comes of the connection.
        let connected = self.join(source);
        let mut s = self.lock();
        let differs = if s.phase == Phase::Open { before.map(|(was, ..)| was.differs(&Settings::of(&s))) } else { None };
        self.over(&mut s, json!({ "differs": differs }));
        self.changed(&s);
        drop(s);
        connected
    }

    fn put(&self, source: &Source, image: &Image) -> Result<About, Trouble> {
        let To::Virtual { simulator, arguments } = &source.to else { return Err("not-on-a-board".into()) };
        let motor = VirtualMotor::start(simulator, arguments).map_err(|e| Trouble { reason: "no-device", detail: e.to_string(), erased: false })?;
        let mut update = Update::new(motor);
        let found = update.found()?;
        let mut last = Instant::now();
        // Taken only once it is known that somebody has seen what the device has now.
        let had = matches!(found, Found::Firmware(_));
        if had && self.lock().update.as_ref().is_some_and(|u| u["from"].is_null()) { return Err("has-firmware".into()); }
        update.install(&found, image, |sent, bytes| {
            if last.elapsed() < TELL && sent != bytes { return; }
            last = Instant::now();
            let mut s = self.lock();
            if let Some(update) = &mut s.update { update["sent"] = sent.into(); update["bytes"] = bytes.into(); }
            self.changed(&s);
        })
    }

    fn over(&self, s: &mut State, more: Json) {
        let Some(Json::Object(update)) = &mut s.update else { return };
        update.insert("running".into(), false.into());
        if let Json::Object(more) = more { update.extend(more); }
    }
}
