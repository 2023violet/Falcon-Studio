#!/usr/bin/env node
/**
 * Starts the workbench for this computer: node tools/serve.mjs [port] [--board COM3]
 * Only with --board can a real board be connected, and only the one on that serial port.
 */
import { build } from '../host/motor.mjs';
import { serve } from '../host/server.mjs';

const words = process.argv.slice(2);
const at = words.indexOf('--board');
const [, board = null] = at < 0 ? [] : words.splice(at, 2);
if (at >= 0 && !/^[\w./-]+$/.test(board ?? '')) { console.error('--board 后面要写串口名，例如 COM3 / --board needs the name of a serial port, such as COM3'); process.exit(2); }

const trouble = build();
if (trouble) { console.error(trouble); process.exit(1); }

// Each link opens one browser, once. Whoever holds it may move the motor, so it goes to this window only.
const host = await serve(Number(words[0] ?? 4500), { board, invited: (link) => console.log(`再开一个浏览器用 / for another browser: ${link}`) });
console.log(host.link());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await host.close(); process.exit(0); });
