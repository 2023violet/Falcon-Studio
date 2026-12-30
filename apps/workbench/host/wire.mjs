/** FalconFOC UART V1 framing: COBS, CRC-16/CCITT-FALSE, header. Bytes in, frames out; nothing else. */

export const ROLE = Object.freeze({ request: 1, response: 2, event: 4 });
const PAYLOAD_MAX = 192;
const WIRE_MAX = PAYLOAD_MAX + 20;

export function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function stuff(data) {
  const out = [0];
  let start = 0;
  for (const byte of data) {
    if (byte !== 0) out.push(byte);
    if (byte === 0 || out.length - start === 255) {
      out[start] = out.length - start;
      start = out.length;
      out.push(0);
    }
  }
  out[start] = out.length - start;
  return out;
}

function unstuff(data) {
  const out = [];
  for (let at = 0; at < data.length;) {
    const code = data[at];
    if (code === 0 || at + code > data.length) throw new Error('BAD_FRAME');
    for (let i = at + 1; i < at + code; i += 1) out.push(data[i]);
    at += code;
    if (code < 255 && at < data.length) out.push(0);
  }
  return Buffer.from(out);
}

export function encode({ type, role = ROLE.request, sequence, session, payload = Buffer.alloc(0) }) {
  if (payload.length > PAYLOAD_MAX) throw new Error('BAD_FRAME');
  const raw = Buffer.alloc(18 + payload.length);
  raw.write('FF', 0, 'latin1');
  raw[2] = 1;
  raw[3] = type;
  raw[4] = role;
  raw.writeUInt32LE(sequence, 6);
  raw.writeUInt32LE(session, 10);
  raw.writeUInt16LE(payload.length, 14);
  payload.copy(raw, 16);
  raw.writeUInt16LE(crc16(raw.subarray(0, -2)), raw.length - 2);
  return Buffer.from([...stuff(raw), 0]);
}

export function decode(wire) {
  const raw = unstuff(wire);
  if (raw.length < 18 || raw.length > PAYLOAD_MAX + 18) throw new Error('BAD_FRAME');
  if (crc16(raw.subarray(0, -2)) !== raw.readUInt16LE(raw.length - 2)) throw new Error('BAD_CRC');
  const length = raw.readUInt16LE(14);
  const role = raw[4];
  if (raw.toString('latin1', 0, 2) !== 'FF' || raw[5] !== 0 || length !== raw.length - 18 || ![1, 2, 4].includes(role)) throw new Error('BAD_FRAME');
  if (raw[2] !== 1) throw new Error('UNSUPPORTED_VERSION');
  return { type: raw[3], role, sequence: raw.readUInt32LE(6), session: raw.readUInt32LE(10), payload: raw.subarray(16, -2) };
}

/** Splits a byte stream into frames. Damaged ones are counted and dropped, never guessed at. */
export class Framer {
  constructor() {
    this.bytes = [];
    this.oversize = false;
    this.damaged = 0;
  }

  feed(chunk) {
    const frames = [];
    for (const byte of chunk) {
      if (byte !== 0) {
        if (this.bytes.length === WIRE_MAX) this.oversize = true;
        else this.bytes.push(byte);
        continue;
      }
      if (this.bytes.length) {
        try {
          if (this.oversize) throw new Error('BAD_FRAME');
          frames.push(decode(this.bytes));
        } catch {
          this.damaged += 1;
        }
      }
      this.bytes = [];
      this.oversize = false;
    }
    return frames;
  }
}
