import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../styles/base.css', import.meta.url), 'utf8');
const tokens = (selector) => Object.fromEntries([...css.slice(css.indexOf(`${selector} {`)).split('}')[0].matchAll(/--([\w-]+): (#[0-9a-f]{3,6});/g)].map((m) => [m[1], m[2]]));
const light = (hex) => {
  const full = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  const [r, g, b] = full.match(/../g).map((part) => {
    const v = parseInt(part, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

for (const [name, selector] of [['light', ':root'], ['dark', ':root[data-theme="dark"]']]) {
  test(`${name}: every ink reads on every surface, and marks stand out`, () => {
    const t = tokens(selector);
    const low = [];
    const need = (a, b, least) => { const c = contrast(t[a], t[b]); if (c < least) low.push(`${a} on ${b}: ${c.toFixed(2)} < ${least}`); };
    for (const surface of ['ground', 'plate']) {
      for (const ink of ['ink', 'ink-2', 'ink-3']) need(ink, surface, 4.5);
      for (const mark of ['fast', 'slow', 'edge']) need(mark, surface, mark === 'edge' || surface === 'ground' ? 2.6 : 3);
      need('hazard', surface, 4.5);
    }
    need('on-halt', 'halt', 4.5);
    need('ink-2', 'band', 4.5);
    // STOP at rest wears the rim.
    need('ink', 'rim', 4.5);
    assert.deepEqual(low, []);
    // A trace of green or brown in the greys spreads over the whole screen.
    const greys = ['ground', 'plate', 'plot', 'ink', 'ink-2', 'ink-3', 'line', 'grid', 'rim', 'edge', 'band'];
    assert.deepEqual(greys.filter((g) => !/^#(..)\1\1$/.test(t[g])), [], 'greys have no tint');
  });
}

const sheets = ['base', 'views'].map((name) => [name, readFileSync(new URL(`../styles/${name}.css`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);
const declared = (property) => sheets.flatMap(([name, text]) => [...text.matchAll(new RegExp(`(?:^|[;{\\s])(${property}):\\s*([^;}]+)`, 'g'))].map((m) => [`${name}: ${m[1]}: ${m[2].trim()}`, m[2]]));

test('type comes in five sizes, far enough apart to tell which matters', () => {
  const sizes = declared('font|font-size').flatMap(([where, value]) => [...value.matchAll(/([\d.]+)px/g)].slice(0, 1).map((m) => [where, Number(m[1])]));
  assert.ok(sizes.length > 20);
  assert.deepEqual(sizes.filter(([, px]) => ![12, 14, 20, 32, 44].includes(px)).map(([where]) => where), []);
});

test('space comes in steps of 8 px, with 4 between things that belong together', () => {
  // Up to 2 px is a line's own thickness, not a distance.
  const spaces = declared('(?:padding|margin|scroll-margin)(?:-\\w+)*|(?:row-|column-)?gap');
  assert.ok(spaces.length > 100);
  assert.deepEqual(spaces.filter(([, value]) => [...value.replace(/calc\(.*\)/, '').matchAll(/([\d.]+)px/g)].some((m) => { const px = Number(m[1]); return px > 2 && px !== 4 && px % 8; })).map(([where]) => where), []);
});
