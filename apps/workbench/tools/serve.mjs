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

const port = Number(words[0] ?? 4500);
if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('端口要写 0 到 65535 的整数 / The port is a whole number from 0 to 65535'); process.exit(2); }

const trouble = build();
if (trouble) { console.error(trouble); process.exit(1); }

// Each link opens one browser, once. Whoever holds it may move the motor, so it goes to this window only.
const host = await serve(port, { board, invited: (link) => console.log(`再开一个浏览器用 / for another browser: ${link}`) }).catch((error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`端口 ${port} 已被占用，工作台可能已经开着。用那个窗口里的链接，或换一个端口：node tools/serve.mjs ${port + 1}\nPort ${port} is taken; the workbench may be running already. Use the link in that window, or another port.`);
  process.exit(1);
});
console.log(host.link());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await host.close(); process.exit(0); });
