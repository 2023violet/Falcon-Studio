"""Lab-only binary producer; standard library, no physical device access."""
import argparse
import struct
import sys


def header(channels, rows, epoch, seq, tick, step):
    return struct.pack('<4sHH6I', b'FSL1', 1, channels, rows, epoch, seq, tick, step, 4 * channels * rows)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--golden', action='store_true')
    p.add_argument('--channels', type=int, default=16)
    p.add_argument('--rows', type=int, default=600000)
    p.add_argument('--batch', type=int, default=1000)
    args = p.parse_args()
    out = sys.stdout.buffer
    if args.golden:
        out.write(header(2, 2, 1, 7, 0xfffffffe, 3) + struct.pack('<3fI', 1, -2, .5, 0x7fc00000))
        return
    if not (1 <= args.channels <= 64 and 1 <= args.batch <= 4096 and 1 <= args.rows <= 0xffffffff):
        p.error('invalid dimensions')
    for seq in range(0, args.rows, args.batch):
        n = min(args.batch, args.rows - seq)
        out.write(header(args.channels, n, 1, seq, (seq * 100) & 0xffffffff, 100))
        for ch in range(args.channels):
            out.write(struct.pack(f'<{n}f', *(ch + ((seq + i) % 1024) / 1024 for i in range(n))))


if __name__ == '__main__':
    main()
