/** Finished runs on this computer. One file each, never overwritten; a small head file serves the list. */
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const GAINS = {
  current: ['current-bandwidth', 'current-kp-d', 'current-ki-d'],
  velocity: ['velocity-bandwidth', 'velocity-kp', 'velocity-ki'],
  position: ['position-kp', 'velocity-bandwidth'],
};
const ID = /^[\w-]{1,64}$/;
const short = (v) => (typeof v === 'number' ? Number(v.toPrecision(7)) : v);

export class Records {
  constructor(folder) {
    this.folder = folder;
    mkdirSync(folder, { recursive: true });
    this.heads = readdirSync(folder).filter((f) => f.endsWith('.head.json')).flatMap((f) => {
      try { return [JSON.parse(readFileSync(join(folder, f), 'utf8'))]; } catch { return []; }
    }).sort((a, b) => a.at - b.at);
  }

  async keep(record) {
    const head = headOf(record);
    const body = JSON.stringify({ ...record, rows: record.rows.map((r) => r.map(short)) });
    await writeFile(join(this.folder, `${record.id}.json`), body, { flag: 'wx' });
    await writeFile(join(this.folder, `${record.id}.head.json`), JSON.stringify(head), { flag: 'wx' });
    this.heads.push(head);
    return head;
  }

  read(id) {
    if (!ID.test(id) || !this.heads.some((h) => h.id === id)) return null;
    return readFile(join(this.folder, `${id}.json`));
  }
}

function headOf(r) {
  // A current trial steps the d axis; everything else in current mode is torque.
  const lane = r.kind === 'trial' && r.loop === 'current' ? 5 : r.mode === 'current' ? 3 : r.mode === 'position' || r.mode === 'impedance' ? 2 : 1;
  const step = Math.max(1, Math.floor(r.rows.length / 60));
  const spark = [];
  // Lowest and highest of each stretch, so a short spike still shows in the list.
  for (let i = 0; i < r.rows.length; i += step) {
    const part = r.rows.slice(i, i + step).map((row) => row[lane]).filter((v) => v !== null);
    spark.push(part.length ? [short(Math.min(...part)), short(Math.max(...part))] : null);
  }
  const span = r.rows.length ? r.rows.at(-1)[0] - r.rows[0][0] : 0;
  return {
    id: r.id, kind: r.kind, loop: r.loop, size: r.size ?? null, mode: r.mode, at: r.at, ending: r.ending, source: r.source, seconds: short(span), samples: r.rows.length,
    // What a list of trials is told apart by.
    from: r.from ?? null, gains: r.kind === 'trial' ? Object.fromEntries(GAINS[r.loop].map((name) => [name, r.parameters[name]])) : null,
    target: r.targets.at(-1)?.slice(1) ?? null, fast: Boolean(r.fast), edge: Boolean(r.edge), faults: r.fault?.faults ?? null, spark,
  };
}
