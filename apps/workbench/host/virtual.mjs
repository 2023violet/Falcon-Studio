/**
 * The virtual motor: the firmware's own board simulator, run as a child process. It executes the
 * board's control code against a motor model and speaks the same serial bytes as the board.
 * Nothing it reports is evidence about a physical motor.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * 2804 figures were identified on Board1 (2026-12-17); its cogging and encoder error are the strongest terms measured there.
 * The inertia and the encoder's error 36 times a turn are those of 2026-12-24 and 12-26, the friction is the one the
 * firmware's own tests give this rotor: the same at every speed, as its inertia step takes it to be.
 */
const M2804 = ['--motor-rs-ohm', '3.255', '--motor-ld-h', '0.000897', '--motor-lq-h', '0.000967', '--motor-psi-f-wb', '0.00341', '--motor-pole-pairs', '7', '--motor-offset-rad', '1.1', '--motor-damping', '0.00001', '--friction-nm', '0.00115', '--adc-offset', '2061,2040,2052', '--adc-noise', '1.2', '--encoder-noise', '3', '--cogging-nm', '0.00034,7,0.3', '--encoder-error-rad', '0.014,0.4,0.0236,1.2', '--encoder-harmonic', '36,0.0019,1.4', '--encoder-harmonic-lag-hz', '220'];
export const MOTORS = [
  { id: '2804', zh: '2804 空转子', en: '2804, bare rotor', args: [...M2804, '--motor-inertia', '0.00000278'] },
  { id: '2804-load', zh: '2804 带一个小云台', en: '2804 with a small gimbal', args: [...M2804, '--motor-inertia', '0.00002'] },
  { id: 'unknown', zh: '一台没见过的电机', en: 'A motor nobody has seen', args: ['--motor-rs-ohm', '0.45', '--motor-ld-h', '0.0009', '--motor-lq-h', '0.0013', '--motor-psi-f-wb', '0.008', '--motor-pole-pairs', '11', '--motor-offset-rad', '2.3', '--motor-inertia', '0.0002', '--motor-damping', '0.0001', '--friction-nm', '0.006', '--adc-offset', '2078,2030,2060', '--adc-noise', '1', '--encoder-noise', '3'] },
];

/** What happens to the virtual motor a while after it is switched on, for practising diagnosis. */
export const EVENTS = [
  { id: 'none', zh: '一切正常', en: 'Nothing goes wrong', args: () => [] },
  { id: 'encoder', zh: '编码器卡住', en: 'The encoder freezes', args: (us) => ['--encoder-stuck-us', us] },
  { id: 'driver', zh: '驱动芯片报故障，三秒后解除', en: 'The driver chip reports a fault for three seconds', args: (us) => ['--driver-fault-us', `${us},${Number(us) + 3e6}`] },
  { id: 'load', zh: '突然被大力拖动', en: 'Something drags the rotor hard', args: (us, motor) => ['--load-torque-nm', `${motor === 'unknown' ? 0.4 : 0.06},${us}`] },
];

export const simulatorPath = (home) => process.env.FALCON_SIMULATOR ?? join(home, 'virtual', 'falconfoc-board1-sil.exe');

/** `factory` is the firmware a new one comes with; without a boot loader in it there is none. */
export function simulator(home) {
  const path = simulatorPath(home);
  if (!existsSync(path)) return null;
  const [note, factory] = ['build.json', 'factory.bin'].map((name) => join(dirname(path), name));
  return { path, factory: existsSync(factory) ? factory : null, ...(existsSync(note) ? JSON.parse(readFileSync(note, 'utf8')) : {}) };
}

/** What `falcon host` needs to switch one on. `flash` keeps what the device saved, and the file beside it its firmware. */
export function virtualMotor({ path, factory = null, motor, event = 'none', after = 20, flash }) {
  const chosen = MOTORS.find((m) => m.id === motor);
  const mishap = EVENTS.find((e) => e.id === event);
  if (!chosen || !mishap || !(after >= 1 && after <= 600)) throw new Error('unknown virtual motor');
  const program = flash.replace(/\.flash$/, '.firmware');
  // Only a motor that never had one: after an update that broke off it stays without.
  if (factory && !existsSync(program)) copyFileSync(factory, program);
  return { simulator: path, arguments: ['--trace-us', '1000000', '--flash', flash, ...(factory ? ['--program', program] : []), ...chosen.args, ...mishap.args(String(Math.round(after * 1e6)), motor)] };
}

/** Opens a byte pipe to a fresh power-up. */
export function openVirtual({ path, motor, event = 'none', after = 20, flash }, { data, closed }) {
  const chosen = MOTORS.find((m) => m.id === motor);
  const mishap = EVENTS.find((e) => e.id === event);
  if (!chosen || !mishap || !(after >= 1 && after <= 600)) throw new Error('unknown virtual motor');
  const child = spawn(path, ['--speed', '1', '--trace-us', '1000000', '--flash', flash, ...chosen.args, ...mishap.args(String(Math.round(after * 1e6)), motor)], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    closed();
  };
  child.stdout.on('data', data);
  child.stdin.on('error', end);
  child.on('error', end);
  child.on('exit', end);
  return {
    write: (bytes) => { if (!over) child.stdin.write(bytes); },
    // End of input is the simulator's power switch; it is ended by force only if it does not follow.
    close: () => {
      if (over) return;
      over = true;
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 1500);
      child.once('exit', () => clearTimeout(timer));
    },
  };
}
