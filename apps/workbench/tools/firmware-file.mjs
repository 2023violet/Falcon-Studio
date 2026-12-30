/**
 * A file that says it is firmware for Board1, sealed as the firmware's own upgrade/pack_image.py does it.
 * It holds no program: the virtual motor always runs its own and only takes over version and build. Never
 * for a real board.
 */
export function firmwareFile([major, minor, patch], { kind = 1, size = 40000 } = {}) {
  const bytes = Buffer.alloc(size + 4, 0x5a);
  bytes.writeUInt32LE(0x20008000, 0);
  bytes.writeUInt32LE(0x08001001, 4);
  bytes.set([0x46, 0x46, 0x55, 0x31, 1, 0, 1, kind, patch, minor, major, 0], 0x170);
  bytes.writeUInt32LE(size, 0x17c);
  let crc = 0xffffffff;
  for (let at = 0; at < size; at += 4) {
    crc = (crc ^ bytes.readUInt32LE(at)) >>> 0;
    for (let i = 0; i < 32; i += 1) crc = (crc & 0x80000000 ? (crc << 1) ^ 0x04c11db7 : crc << 1) >>> 0;
  }
  bytes.writeUInt32LE(crc, size);
  return bytes;
}
