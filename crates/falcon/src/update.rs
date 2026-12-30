//! Puts another firmware into a motor controller through its boot loader. The rules on the wire are the
//! firmware's: docs/superpowers/specs/2026-12-29-serial-upgrade-design.md there, commit 214c734.
//!
//! The old firmware is gone as soon as the first kilobyte of the new one is accepted. From then on the
//! device has none until the whole of it is in; it waits, also after a power cut, for somebody to begin
//! again. Nothing here moves the motor.
//!
//! Only a virtual motor fits, like in [`crate::drive`]. A real board needs more than another type: its
//! boot loader answers at 115200 only, whatever the firmware was set to.
//!
//! ```compile_fail,E0308
//! # fn no(port: falcon::serial::SerialPort) {
//! falcon::update::Update::new(port);
//! # }
//! ```

use std::time::{Duration, Instant};

use crate::generated::{HELLO, REBOOT};
use crate::link::{AskError, Link, Port};
use crate::messages::{ACCEPTED, APPLIED, About, BAD_STATE, BUSY, INVALID_ARGUMENT, OK, UNKNOWN_COMMAND, result_name};
use crate::virtual_motor::VirtualMotor;

const INFO: u8 = 0x60;
const BEGIN: u8 = 0x61;
const DATA: u8 = 0x62;
const END: u8 = 0x63;
const START: u8 = 0x64;

const SECTOR: usize = 1024;
const DESCRIPTOR: usize = 0x170;
const MAGIC: u32 = 0x3155_4646;
const FORMAT: u16 = 1;
const BOARD1: u8 = 1;
const LOCKED: u8 = 1;
const DRIVE: u8 = 2;
const RAM: std::ops::RangeInclusive<u32> = 0x2000_0000..=0x2000_8000;

/// The boot loader checks the whole image at the end, which takes it about 0.1 s.
const REPLY_WAIT: Duration = Duration::from_millis(500);
const ATTEMPTS: u32 = 5;
/// After power-up the boot loader listens for 0.1 s before it starts the firmware.
const STARTING: Duration = Duration::from_secs(4);

/// How long a restart into the boot loader takes at most.
const RESTART: Duration = Duration::from_millis(500);

/// Why it did not work.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Trouble {
    pub reason: &'static str,
    pub detail: String,
    /// The device has no firmware now, or may have none.
    pub erased: bool,
}

impl Trouble {
    fn new(reason: &'static str, detail: impl Into<String>) -> Self {
        Trouble { reason, detail: detail.into(), erased: false }
    }
}

impl From<&'static str> for Trouble {
    fn from(reason: &'static str) -> Self {
        Trouble::new(reason, "")
    }
}

impl From<AskError> for Trouble {
    fn from(error: AskError) -> Self {
        let reason = match error { AskError::Closed(_) => "closed", AskError::Silent => "no-reply", AskError::Refused(_) | AskError::Short => "device" };
        Trouble::new(reason, error.to_string())
    }
}

/// What tells one firmware from another.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Identity {
    pub version: [u8; 3],
    /// It cannot drive a power stage.
    pub locked: bool,
    pub build: u32,
}

/// A firmware file that is whole and meant for this board.
#[derive(Clone, Debug)]
pub struct Image {
    bytes: Vec<u8>,
    pub identity: Identity,
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

/// As the AT32's own unit computes it: whole words, their highest bit first, starting from all ones.
fn crc32(bytes: &[u8]) -> u32 {
    bytes.as_chunks::<4>().0.iter().fold(u32::MAX, |crc, word| {
        (0..32).fold(crc ^ u32::from_le_bytes(*word), |crc, _| if crc >> 31 == 1 { (crc << 1) ^ 0x04c1_1db7 } else { crc << 1 })
    })
}

fn identity(descriptor: &[u8], build: u32) -> Identity {
    let version = u32_at(descriptor, 8);
    Identity { version: [(version >> 16) as u8, (version >> 8) as u8, version as u8], locked: descriptor[7] == LOCKED, build }
}

impl Image {
    pub fn read(bytes: Vec<u8>) -> Result<Self, Trouble> {
        if bytes.len() <= SECTOR + 4 || !bytes.len().is_multiple_of(4) { return Err("not-firmware".into()); }
        let descriptor = &bytes[DESCRIPTOR..DESCRIPTOR + 32];
        if u32_at(descriptor, 0) != MAGIC || u16::from_le_bytes([descriptor[4], descriptor[5]]) != FORMAT { return Err("not-firmware".into()); }
        if descriptor[6] != BOARD1 { return Err("other-board".into()); }
        // Told apart from a damaged file, so that nobody looks for a better copy of it.
        if descriptor[7] == DRIVE { return Err("drive-firmware".into()); }
        if descriptor[7] != LOCKED { return Err("not-firmware".into()); }
        let end = bytes.len() - 4;
        let build = u32_at(&bytes, end);
        if u32_at(descriptor, 12) as usize != end || crc32(&bytes[..end]) != build { return Err("damaged-firmware".into()); }
        let identity = identity(descriptor, build);
        Ok(Image { bytes, identity })
    }

    /// Whether it was linked to run where this boot loader starts it. The boot loader does not look.
    fn fits(&self, place: &Place) -> Result<(), Trouble> {
        if self.bytes.len() > place.room as usize { return Err("too-big".into()); }
        let (stack, entry) = (u32_at(&self.bytes, 0), u32_at(&self.bytes, 4));
        let end = place.address + self.bytes.len() as u32;
        if !RAM.contains(&stack) || entry & 1 == 0 || !(place.address..end).contains(&entry) { return Err("other-address".into()); }
        Ok(())
    }
}

/// Where the boot loader puts a firmware, and what it takes.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Place {
    kinds: u8,
    /// A firmware that can be started is there.
    valid: bool,
    chunk: usize,
    address: u32,
    room: u32,
}

fn about(body: &[u8]) -> Result<About, Trouble> {
    About::read(body).map_err(|_| Trouble::new("device", "short answer"))
}

impl Place {
    fn read(body: &[u8]) -> Result<Self, Trouble> {
        if body[0] != OK { return Err(Trouble::new("device", result_name(body[0]))); }
        if body.len() < 40 { return Err(Trouble::new("device", "short answer")); }
        // Another protocol or board than this program knows is not experimented with.
        if body[1] != 1 || body[2] != BOARD1 { return Err("other-boot-loader".into()); }
        let place = Place { kinds: body[3], valid: body[4] == 1, chunk: u16::from_le_bytes([body[6], body[7]]).into(), address: u32_at(body, 8), room: u32_at(body, 12) };
        if place.chunk == 0 || place.chunk > 188 || !SECTOR.is_multiple_of(place.chunk) || !place.chunk.is_multiple_of(4) { return Err("other-boot-loader".into()); }
        Ok(place)
    }
}

/// What answers on the line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Found {
    Firmware(About),
    /// The boot loader, with no firmware that it could start.
    Nothing,
}

pub struct Update<P>(Link<P>);

impl Update<VirtualMotor> {
    pub fn new(motor: VirtualMotor) -> Self {
        Self::over(motor)
    }
}

impl<P: Port> Update<P> {
    fn over(port: P) -> Self {
        let mut link = Link::new(port);
        link.wait_for_answers(REPLY_WAIT);
        Update(link)
    }

    /// Says HELLO until the firmware answers. A boot loader that merely has not started it yet is left
    /// alone: asking it anything else would hold it there for half a minute.
    pub fn found(&mut self) -> Result<Found, Trouble> {
        let until = Instant::now() + STARTING;
        loop {
            let body = self.hello()?;
            match body[0] {
                OK => return about(&body).map(Found::Firmware),
                UNKNOWN_COMMAND if Instant::now() < until => std::thread::sleep(Duration::from_millis(100)),
                UNKNOWN_COMMAND => break,
                code => return Err(Trouble::new("device", result_name(code))),
            }
        }
        if !self.place()?.valid { return Ok(Found::Nothing); }
        // It is held there by somebody's question, not by a missing firmware.
        self.leave()?;
        self.firmware().map(Found::Firmware)
    }

    fn hello(&mut self) -> Result<Vec<u8>, AskError> {
        self.0.request(HELLO, &[], false, ATTEMPTS)
    }

    fn place(&mut self) -> Result<Place, Trouble> {
        Place::read(&self.0.request(INFO, &[], false, ATTEMPTS)?)
    }

    /// Back to the firmware that is there.
    fn leave(&mut self) -> Result<(), Trouble> {
        let body = self.0.request(START, &[], false, 1)?;
        if body[0] == APPLIED { Ok(()) } else { Err(Trouble::new("device", result_name(body[0]))) }
    }

    /// The firmware that has just been started. HELLO only: nothing else can hold up its start.
    fn firmware(&mut self) -> Result<About, Trouble> {
        let until = Instant::now() + STARTING;
        loop {
            match self.hello() {
                Ok(body) if body[0] == OK => return about(&body),
                Err(AskError::Closed(e)) => return Err(AskError::Closed(e).into()),
                _ if Instant::now() > until => return Err("does-not-start".into()),
                _ => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    }

    /// Replaces the firmware, and returns what the new one says about itself. `found` is what
    /// [`Update::found`] gave. `told` hears how many bytes are in.
    pub fn install(&mut self, found: &Found, image: &Image, mut told: impl FnMut(usize, usize)) -> Result<About, Trouble> {
        let place = if matches!(found, Found::Firmware(_)) { self.enter()? } else { self.boot_loader(STARTING)? };
        // Nothing is erased up to here, and a refusal leaves the old firmware running.
        let fits = if place.kinds >> LOCKED & 1 == 1 { image.fits(&place) } else { Err("other-boot-loader".into()) };
        if let Err(why) = fits.and_then(|()| self.transfer(&place, image, &mut told)) {
            let erased = why.erased || !place.valid;
            if !erased { let _ = self.leave(); }
            return Err(Trouble { erased, ..why });
        }
        let now = self.firmware().map_err(|why| Trouble { erased: true, ..why })?;
        let Identity { version: [a, b, c], build, .. } = image.identity;
        if now.firmware != format!("{a}.{b}.{c}") || now.build != Some(build) { return Err(Trouble { erased: true, ..Trouble::new("other-firmware", now.firmware) }); }
        Ok(now)
    }

    /// Asks the firmware to restart into the boot loader, once its answer has left.
    fn enter(&mut self) -> Result<Place, Trouble> {
        let until = Instant::now() + STARTING;
        loop {
            match self.0.request(REBOOT, b"UPDT", true, 1) {
                Ok(body) if body[0] == ACCEPTED => return self.boot_loader(STARTING),
                Ok(body) if body[0] == INVALID_ARGUMENT => return Err("no-boot-loader".into()),
                // Right after power-up it measures its current zero, and a shaft may still run down.
                Ok(body) if [BUSY, BAD_STATE].contains(&body[0]) && Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
                // Its output is off, or nobody would have asked; then only a shaft that still turns is in the way.
                Ok(body) if body[0] == BAD_STATE => return Err("not-still".into()),
                Ok(body) => return Err(Trouble::new("device", result_name(body[0]))),
                // What was lost may have been a yes or a no. Asking a boot loader for it again does nothing.
                Err(AskError::Silent) => match self.boot_loader(RESTART) {
                    Err(why) if why.reason == "no-boot-loader" && Instant::now() < until => {}
                    other => return other,
                },
                Err(e) => return Err(e.into()),
            }
        }
    }

    fn boot_loader(&mut self, longest: Duration) -> Result<Place, Trouble> {
        let until = Instant::now() + longest;
        loop {
            match self.0.request(INFO, &[], false, 1) {
                Ok(body) if body[0] == OK => return Place::read(&body),
                Err(AskError::Closed(e)) => return Err(AskError::Closed(e).into()),
                _ if Instant::now() > until => return Err("no-boot-loader".into()),
                _ => std::thread::sleep(Duration::from_millis(20)),
            }
        }
    }

    fn transfer(&mut self, place: &Place, image: &Image, told: &mut impl FnMut(usize, usize)) -> Result<(), Trouble> {
        let total = image.bytes.len();
        self.step(BEGIN, &[], 0)?;
        told(0, total);
        for (n, part) in image.bytes.chunks(place.chunk).enumerate() {
            let at = n * place.chunk;
            let payload = [&(at as u32).to_le_bytes()[..], part].concat();
            self.step(DATA, &payload, at + part.len()).map_err(|why| {
                // The old firmware goes with the end of the first sector, whether or not that is answered,
                // unless the boot loader says that it does not want the new one.
                let erased = at >= SECTOR || (at + part.len() == SECTOR && why.reason != "firmware-refused");
                Trouble { erased, ..why }
            })?;
            told(at + part.len(), total);
        }
        match self.step(END, &[], total) {
            // It restarts right after its answer: that it then no longer knows END says nothing. The
            // firmware that comes up is asked what it is.
            Err(why) if !["firmware-refused", "flash", "closed"].contains(&why.reason) => Ok(()),
            other => other.map_err(|why| Trouble { erased: true, ..why }),
        }
    }

    /// May be sent again: the boot loader does not write the same part twice.
    fn step(&mut self, message: u8, payload: &[u8], next: usize) -> Result<(), Trouble> {
        let body = self.0.request(message, payload, false, ATTEMPTS)?;
        let reason = body.get(1).copied().unwrap_or(0);
        if body[0] == APPLIED {
            if body.len() < 6 || u32_at(&body, 2) as usize != next { return Err(Trouble::new("device", "another place than expected")); }
            return Ok(());
        }
        Err(match reason {
            7 => Trouble::new("flash", result_name(body[0])),
            1..=6 => Trouble::new("firmware-refused", format!("reason {reason}")),
            _ => Trouble::new("device", result_name(body[0])),
        })
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::VecDeque;
    use std::io;

    use super::*;
    use crate::wire::{Framer, Role, encode};

    const ADDRESS: u32 = 0x0800_0c00;
    const ROOM: usize = 0x0801_f000 - ADDRESS as usize;

    /// A made-up firmware as the firmware's own upgrade/pack_image.py seals one.
    fn sealed(length: usize, patch: u8, change: impl FnOnce(&mut Vec<u8>)) -> Vec<u8> {
        let mut b: Vec<u8> = (0..length).map(|i| (i * 7 + i / 256) as u8 ^ patch).collect();
        b[..4].copy_from_slice(&0x2000_8000u32.to_le_bytes());
        b[4..8].copy_from_slice(&(ADDRESS + 0x401).to_le_bytes());
        b[DESCRIPTOR..DESCRIPTOR + 16].copy_from_slice(&[0x46, 0x46, 0x55, 0x31, 1, 0, BOARD1, LOCKED, patch, 1, 2, 0, 0, 0, 0, 0]);
        b[DESCRIPTOR + 12..DESCRIPTOR + 16].copy_from_slice(&(length as u32).to_le_bytes());
        change(&mut b);
        let crc = crc32(&b);
        b.extend(crc.to_le_bytes());
        b
    }

    /// Stands in for the device: a boot loader by the rules named above, and a firmware that only says
    /// who it is. Written here from those rules, so it proves nothing about the firmware's own.
    struct Device {
        flash: Vec<u8>,
        boot: bool,
        head: Vec<u8>,
        next: usize,
        begun: bool,
        framer: Framer,
        waiting: VecDeque<Vec<u8>>,
        /// Which answers are lost, counted from the first frame that comes in.
        lose: fn(usize) -> bool,
        /// Power is cut before this frame.
        cut: Option<usize>,
        frames: usize,
        erased: bool,
        has_boot_loader: bool,
        /// So many requests to restart are put off.
        busy: usize,
        turning: bool,
    }

    impl Device {
        fn new(firmware: &[u8]) -> RefCell<Self> {
            let mut flash = firmware.to_vec();
            flash.resize(ROOM, 0xff);
            RefCell::new(Device { flash, boot: false, head: Vec::new(), next: 0, begun: false, framer: Framer::default(), waiting: VecDeque::new(), lose: |_| false, cut: None, frames: 0, erased: false, has_boot_loader: true, busy: 2, turning: false })
        }

        fn image(&self) -> Option<Image> {
            let end = u32_at(&self.flash, DESCRIPTOR + 12) as usize;
            Image::read(self.flash.get(..end.checked_add(4)?)?.to_vec()).ok()
        }

        fn data(&mut self, body: &[u8]) -> (u8, u8) {
            let (at, part) = (u32_at(body, 0) as usize, &body[4..]);
            if at + part.len() == self.next { return (APPLIED, 0); }
            if at != self.next { return (INVALID_ARGUMENT, 5); }
            if at < SECTOR {
                self.head.extend(part);
                if self.head.len() == SECTOR {
                    if self.head[DESCRIPTOR + 7] != LOCKED { self.begun = false; return (INVALID_ARGUMENT, 3); }
                    self.flash[..SECTOR].fill(0xff);
                    self.erased = true;
                }
            } else {
                if at % SECTOR == 0 { self.flash[at..at + SECTOR].fill(0xff); }
                self.flash[at..at + part.len()].copy_from_slice(part);
            }
            self.next += part.len();
            (APPLIED, 0)
        }

        fn answer(&mut self, message: u8, body: &[u8]) -> Vec<u8> {
            if !self.boot {
                let Identity { version: [a, b, c], build, .. } = self.image().expect("it runs").identity;
                return match message {
                    HELLO => [&[OK, 1, a, b, c, 15, 0, 1, 0, 0, 0, 0, 0][..], &build.to_le_bytes()].concat(),
                    REBOOT if self.turning => vec![BAD_STATE],
                    REBOOT if self.busy > 0 => { self.busy -= 1; vec![[BUSY, BAD_STATE][self.busy % 2]] }
                    REBOOT if body == b"UPDT" && self.has_boot_loader => { self.boot = true; vec![ACCEPTED] }
                    REBOOT => vec![INVALID_ARGUMENT],
                    _ => vec![UNKNOWN_COMMAND],
                };
            }
            let step = |device: &Self, (result, reason): (u8, u8)| [&[result, reason][..], &(device.next as u32).to_le_bytes()].concat();
            match message {
                INFO => [&[OK, 1, BOARD1, 1 << LOCKED, u8::from(self.image().is_some()), 0, 128, 0][..], &ADDRESS.to_le_bytes(), &(ROOM as u32).to_le_bytes(), &[0; 24]].concat(),
                BEGIN => { self.head.clear(); self.next = 0; self.begun = true; step(self, (APPLIED, 0)) }
                DATA if self.begun => { let result = self.data(body); step(self, result) }
                END if self.begun => {
                    let head = self.head.clone();
                    self.flash[..SECTOR].copy_from_slice(&head);
                    let good = self.image().is_some();
                    if good { self.boot = false; } else { self.flash[..SECTOR].fill(0xff); }
                    self.begun = false;
                    step(self, if good { (APPLIED, 0) } else { (INVALID_ARGUMENT, 6) })
                }
                START if self.image().is_some() => { self.boot = false; step(self, (APPLIED, 0)) }
                DATA | END | START => vec![BAD_STATE, 0],
                _ => vec![UNKNOWN_COMMAND, 0],
            }
        }
    }

    impl Port for &RefCell<Device> {
        fn write(&mut self, bytes: &[u8]) -> io::Result<()> {
            let mut device = self.borrow_mut();
            for frame in device.framer.feed(bytes) {
                if device.cut == Some(device.frames) { return Err(io::ErrorKind::BrokenPipe.into()); }
                let payload = device.answer(frame.message, &frame.payload);
                if !(device.lose)(device.frames) { device.waiting.push_back(encode(&crate::wire::Frame { role: Role::Response, payload, ..frame })); }
                device.frames += 1;
            }
            Ok(())
        }
        fn read(&mut self, wait: Duration) -> io::Result<Vec<u8>> {
            let next = self.borrow_mut().waiting.pop_front();
            Ok(next.unwrap_or_else(|| { std::thread::sleep(wait); Vec::new() }))
        }
    }

    fn quick(device: &RefCell<Device>) -> Update<&RefCell<Device>> {
        let mut update = Update::over(device);
        update.0.wait_for_answers(Duration::from_millis(2));
        update
    }

    fn put(device: &RefCell<Device>, image: &[u8]) -> Result<About, Trouble> {
        let image = Image::read(image.to_vec())?;
        let mut update = quick(device);
        let found = update.found()?;
        let mut last = 0;
        let done = update.install(&found, &image, |now, total| { assert!(now >= last && now <= total); last = now; });
        if done.is_ok() { assert_eq!(last, image.bytes.len()); }
        done
    }

    #[test]
    fn a_file_that_does_not_belong_here_is_named_before_anything_is_sent() {
        let good = sealed(4096, 1, |_| {});
        let image = Image::read(good.clone()).unwrap();
        assert_eq!((image.identity.version, image.identity.locked), ([2, 1, 1], true));
        let why = |bytes: Vec<u8>| Image::read(bytes).unwrap_err().reason;
        assert_eq!(why(Vec::new()), "not-firmware");
        assert_eq!(why(vec![0xff; 5000]), "not-firmware");
        assert_eq!(why(sealed(4096, 1, |b| b[DESCRIPTOR + 4] = 2)), "not-firmware");
        assert_eq!(why(sealed(4096, 1, |b| b[DESCRIPTOR + 6] = 2)), "other-board");
        assert_eq!(why(sealed(4096, 1, |b| b[DESCRIPTOR + 7] = DRIVE)), "drive-firmware");
        assert_eq!(why(sealed(4096, 1, |b| b[DESCRIPTOR + 7] = 9)), "not-firmware");
        assert_eq!(why(good[..good.len() - 4].to_vec()), "damaged-firmware");
        for at in [0, 700, 1500, good.len() - 1] {
            let mut hurt = good.clone();
            hurt[at] ^= 1;
            assert_eq!(why(hurt), "damaged-firmware", "byte {at}");
        }
    }

    #[test]
    fn a_new_firmware_goes_in_whole_even_when_answers_are_lost() {
        let new = sealed(6000, 2, |_| {});
        // The last one also when a sector holds nothing but the closing checksum.
        for (new, lose) in [(new.clone(), (|_| false) as fn(usize) -> bool), (new, |n| n % 3 == 1), (sealed(5120, 3, |_| {}), |n| n % 5 == 2)] {
            let device = Device::new(&sealed(4096, 1, |_| {}));
            device.borrow_mut().lose = lose;
            let now = put(&device, &new).unwrap();
            assert_eq!(now.build, Some(u32_at(&new, new.len() - 4)));
            assert_eq!(device.borrow().flash[..new.len()], new[..]);
        }
    }

    #[test]
    fn what_would_not_run_there_leaves_the_old_firmware_running() {
        let old = sealed(4096, 1, |_| {});
        for (new, reason) in [
            (sealed(ROOM, 2, |_| {}), "too-big"),
            (sealed(4096, 2, |b| b[4..8].copy_from_slice(&0x0800_0401u32.to_le_bytes())), "other-address"),
            (sealed(4096, 2, |b| b[4] &= 0xfe), "other-address"),
        ] {
            let device = Device::new(&old);
            let why = put(&device, &new).unwrap_err();
            assert_eq!((why.reason, why.erased), (reason, false));
            assert!(!device.borrow().boot && !device.borrow().erased && device.borrow().flash[..old.len()] == old[..]);
        }
        let device = Device::new(&old);
        device.borrow_mut().has_boot_loader = false;
        assert_eq!(put(&device, &sealed(4096, 2, |_| {})).unwrap_err(), "no-boot-loader".into());
        let device = Device::new(&old);
        device.borrow_mut().turning = true;
        assert_eq!(put(&device, &sealed(4096, 2, |_| {})).unwrap_err(), "not-still".into());
    }

    #[test]
    fn a_connection_that_breaks_anywhere_is_told_truly_and_mended_by_a_second_try() {
        let (old, new) = (sealed(4096, 1, |_| {}), sealed(5000, 2, |_| {}));
        let device = Device::new(&old);
        put(&device, &new).unwrap();
        let all = device.borrow().frames;
        for cut in 0..all {
            let device = Device::new(&old);
            device.borrow_mut().cut = Some(cut);
            let why = put(&device, &new).unwrap_err();
            assert_eq!(why.reason, "closed", "cut {cut}");
            {
                let mut d = device.borrow_mut();
                assert!(why.erased || !d.erased, "cut {cut}: said to be whole, and is not");
                // The power comes back.
                d.cut = None;
                d.begun = false;
                d.waiting.clear();
                d.boot = d.image().is_none();
            }
            let mut update = quick(&device);
            if device.borrow().boot {
                // It waits a few seconds in case the firmware is still being started; here it is not.
                let done = update.install(&Found::Nothing, &Image::read(new.clone()).unwrap(), |_, _| {});
                assert_eq!(done.unwrap().build, Some(u32_at(&new, new.len() - 4)), "cut {cut}");
            } else {
                assert!(put(&device, &new).is_ok(), "cut {cut}");
            }
        }
    }

    #[test]
    fn a_device_without_firmware_is_known_as_such_and_one_that_was_only_held_up_is_let_go() {
        let device = Device::new(&vec![0xff; 4096]);
        device.borrow_mut().boot = true;
        assert_eq!(quick(&device).found().unwrap(), Found::Nothing);
        let device = Device::new(&sealed(4096, 1, |_| {}));
        device.borrow_mut().boot = true;
        assert!(matches!(quick(&device).found().unwrap(), Found::Firmware(_)));
        assert!(!device.borrow().boot);
    }
}
