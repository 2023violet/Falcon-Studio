//! UART V1 framing: COBS, CRC-16/CCITT-FALSE, header. Bytes in, frames out; nothing else.

const PAYLOAD_MAX: usize = 192;
/// Header and checksum.
const AROUND: usize = 18;
const WIRE_MAX: usize = PAYLOAD_MAX + 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    Request = 1,
    Response = 2,
    Event = 4,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Frame {
    pub message: u8,
    pub role: Role,
    pub sequence: u32,
    pub session: u32,
    pub payload: Vec<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Damage {
    Frame,
    Checksum,
    Version,
}

fn crc16(bytes: &[u8]) -> u16 {
    bytes.iter().fold(0xffff, |crc, &byte| {
        (0..8).fold(crc ^ (u16::from(byte) << 8), |crc, _| {
            if crc & 0x8000 != 0 { (crc << 1) ^ 0x1021 } else { crc << 1 }
        })
    })
}

fn stuff(data: &[u8]) -> Vec<u8> {
    let mut out = vec![0];
    let mut start = 0;
    for &byte in data {
        if byte != 0 {
            out.push(byte);
        }
        if byte == 0 || out.len() - start == 255 {
            out[start] = (out.len() - start) as u8;
            start = out.len();
            out.push(0);
        }
    }
    out[start] = (out.len() - start) as u8;
    out
}

fn unstuff(data: &[u8]) -> Result<Vec<u8>, Damage> {
    let mut out = Vec::with_capacity(data.len());
    let mut at = 0;
    while at < data.len() {
        let code = usize::from(data[at]);
        if code == 0 || at + code > data.len() {
            return Err(Damage::Frame);
        }
        out.extend_from_slice(&data[at + 1..at + code]);
        at += code;
        if code < 255 && at < data.len() {
            out.push(0);
        }
    }
    Ok(out)
}

/// The bytes of a frame, closing zero included. Kept inside the crate, so that no caller can put
/// together a message this library does not offer.
pub(crate) fn encode(frame: &Frame) -> Vec<u8> {
    assert!(frame.payload.len() <= PAYLOAD_MAX, "payload too long");
    let mut raw = Vec::with_capacity(AROUND + frame.payload.len());
    raw.extend_from_slice(b"FF");
    raw.extend_from_slice(&[1, frame.message, frame.role as u8, 0]);
    raw.extend_from_slice(&frame.sequence.to_le_bytes());
    raw.extend_from_slice(&frame.session.to_le_bytes());
    raw.extend_from_slice(&(frame.payload.len() as u16).to_le_bytes());
    raw.extend_from_slice(&frame.payload);
    raw.extend_from_slice(&crc16(&raw).to_le_bytes());
    let mut out = stuff(&raw);
    out.push(0);
    out
}

/// `wire` is one frame without its closing zero.
pub fn decode(wire: &[u8]) -> Result<Frame, Damage> {
    let raw = unstuff(wire)?;
    if raw.len() < AROUND || raw.len() > PAYLOAD_MAX + AROUND {
        return Err(Damage::Frame);
    }
    let (body, sum) = raw.split_at(raw.len() - 2);
    if crc16(body).to_le_bytes() != sum {
        return Err(Damage::Checksum);
    }
    let u32_at = |at: usize| u32::from_le_bytes([body[at], body[at + 1], body[at + 2], body[at + 3]]);
    let role = match body[4] {
        1 => Role::Request,
        2 => Role::Response,
        4 => Role::Event,
        _ => return Err(Damage::Frame),
    };
    let length = usize::from(u16::from_le_bytes([body[14], body[15]]));
    if &body[..2] != b"FF" || body[5] != 0 || length != body.len() - 16 {
        return Err(Damage::Frame);
    }
    if body[2] != 1 {
        return Err(Damage::Version);
    }
    Ok(Frame { message: body[3], role, sequence: u32_at(6), session: u32_at(10), payload: body[16..].to_vec() })
}

/// Splits a byte stream into frames. Damaged ones are counted and dropped, never guessed at.
#[derive(Default)]
pub struct Framer {
    bytes: Vec<u8>,
    oversize: bool,
    pub damaged: u64,
}

impl Framer {
    pub fn feed(&mut self, chunk: &[u8]) -> Vec<Frame> {
        let mut frames = Vec::new();
        for &byte in chunk {
            if byte != 0 {
                if self.bytes.len() == WIRE_MAX { self.oversize = true } else { self.bytes.push(byte) }
                continue;
            }
            if !self.bytes.is_empty() {
                match decode(&self.bytes) {
                    Ok(frame) if !self.oversize => frames.push(frame),
                    _ => self.damaged += 1,
                }
            }
            self.bytes.clear();
            self.oversize = false;
        }
        frames
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes(hex: &str) -> Vec<u8> {
        (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap()).collect()
    }

    fn official() -> Vec<(Frame, Vec<u8>)> {
        include_str!("../tests/official_frames.tsv")
            .lines()
            .map(|line| {
                let cell: Vec<&str> = line.split('\t').collect();
                let number = |i: usize| u32::from_str_radix(cell[i], 16).unwrap();
                let role = match number(1) { 1 => Role::Request, 2 => Role::Response, 4 => Role::Event, r => panic!("role {r}") };
                (Frame { message: number(0) as u8, role, sequence: number(2), session: number(3), payload: bytes(cell[4]) }, bytes(cell[5]))
            })
            .collect()
    }

    #[test]
    fn every_official_frame_encodes_and_decodes_to_the_same_bytes() {
        let frames = official();
        assert!(frames.len() >= 40);
        for (frame, wire) in frames {
            assert_eq!(encode(&frame), wire);
            assert_eq!(decode(&wire[..wire.len() - 1]), Ok(frame));
        }
    }

    #[test]
    fn a_stream_cut_anywhere_gives_the_same_frames_and_counts_the_damaged_one() {
        let (_, good) = &official()[0];
        let mut bad = good.clone();
        bad[3] ^= 0x40;
        let stream = [&good[..], &bad, good].concat();
        for cut in 0..=stream.len() {
            let mut framer = Framer::default();
            let count = framer.feed(&stream[..cut]).len() + framer.feed(&stream[cut..]).len();
            assert_eq!((count, framer.damaged), (2, 1), "cut at {cut}");
        }
    }

    #[test]
    fn any_payload_survives_and_no_single_flipped_bit_does() {
        for length in [0, 1, 2, 100, PAYLOAD_MAX] {
            for fill in [0, 1, 255] {
                let frame = Frame { message: 7, role: Role::Event, sequence: 0, session: u32::MAX, payload: vec![fill; length] };
                let wire = encode(&frame);
                assert!(!wire[..wire.len() - 1].contains(&0));
                assert_eq!(decode(&wire[..wire.len() - 1]), Ok(frame));
                for bit in 0..(wire.len() - 1) * 8 {
                    let mut hurt = wire[..wire.len() - 1].to_vec();
                    hurt[bit / 8] ^= 1 << (bit % 8);
                    assert!(decode(&hurt).is_err(), "length {length}, bit {bit}");
                }
            }
        }
    }

    #[test]
    fn noise_and_endless_bytes_neither_crash_nor_pile_up() {
        let mut framer = Framer::default();
        let mut x = 1u32;
        for _ in 0..200_000 {
            x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            framer.feed(&[(x >> 24) as u8]);
            assert!(framer.bytes.len() <= WIRE_MAX);
        }
        framer.feed(&[7; 5000]);
        assert!(framer.bytes.len() <= WIRE_MAX);
        framer.feed(&[0]);
        assert_eq!(framer.feed(&official()[0].1).len(), 1, "the next good frame is read");
    }
}
