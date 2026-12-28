#!/usr/bin/env node
/** Starts the workbench for this computer: node tools/serve.mjs [port] */
import { build } from '../host/motor.mjs';
import { serve } from '../host/server.mjs';

const trouble = build();
if (trouble) { console.error(trouble); process.exit(1); }

// Each link opens one browser, once. Whoever holds it may move the motor, so it goes to this window only.
const host = await serve(Number(process.argv[2] ?? 4500), { invited: (link) => console.log(`再开一个浏览器用 / for another browser: ${link}`) });
console.log(host.link());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await host.close(); process.exit(0); });
