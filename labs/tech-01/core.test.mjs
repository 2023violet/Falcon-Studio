import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datasets, history, envelope, geometry, ingressFixture } from './core.mjs';

test('dataset dimensions and deterministic float32 history', () => {
  assert.deepEqual(Object.values(datasets).map(([c,h,s]) => c*h*s), [40000,2400000,9600000,38400000,76800000]);
  const a = history('D01'), b = history('D01');
  assert.equal(a.rows, 10000);
  assert.deepEqual(a.values, b.values);
  for (let ch = 0; ch < a.values.length; ch++) {
    assert.equal(a.values[ch][17+ch], 3.5);
    assert.equal(a.values[ch][37+ch], -3.5);
    assert.equal(a.values[ch].filter(Number.isNaN).length, 11);
  }
});

test('known spike, gap, singleton, chronological extrema and viewport', () => {
  const a = Float32Array.of(0,9,-8,1,NaN,3,NaN,5,-6,7);
  assert.deepEqual(envelope(a,0,10,1), [0,1,1,2,2,3,5,5,7,8,8,9]);
  assert.deepEqual(envelope(a,1,4,1), [1,2,2,3]);
  assert.deepEqual(envelope(a,4,5,1), []);
  assert.throws(() => envelope(a,0,11,2), RangeError);
  assert.throws(() => envelope(a,0,3,0), RangeError);
});

test('independent exhaustive oracle: each bucket/run retains extrema, no gap crossing', () => {
  const cases = [-2,0,3,NaN,Infinity];
  for (let code = 0; code < cases.length ** 5; code++) {
    const a = Float32Array.from({length:5}, (_,i) => cases[Math.floor(code / cases.length**i) % cases.length]);
    for (let start = 0; start < 5; start++) for (let end = start+1; end <= 5; end++) {
      for (let buckets = 1; buckets <= 5; buckets++) {
        const pairs = envelope(a,start,end,buckets), seen = new Set(pairs);
        for (let j = 0; j < pairs.length; j += 2) {
          const x = pairs[j], y = pairs[j+1];
          assert.ok(x >= start && y < end && x <= y);
          assert.ok(a.slice(x,y+1).every(Number.isFinite));
        }
        const width = Math.ceil((end-start)/buckets);
        for (let lo=start; lo<end; lo+=width) {
          const hi = Math.min(lo+width,end);
          const runs = [];
          for (let k=lo; k<hi; k++) if (Number.isFinite(a[k])) {
            if (k===lo || !Number.isFinite(a[k-1])) runs.push([]);
            runs.at(-1).push(k);
          }
          for (const run of runs) {
            const vals = run.map(k=>a[k]);
            for (const k of [run[0],run.at(-1),run[vals.indexOf(Math.min(...vals))],run[vals.indexOf(Math.max(...vals))]]) assert.ok(seen.has(k));
          }
        }
        assert.ok(pairs.length <= 4*(end-start));
      }
    }
  }
});

test('geometry finite and bounded, leaves original history unchanged', () => {
  const a = history('D01'), copy = a.values.map(v=>v.slice());
  const g = geometry(a,0,1000,960);
  assert.equal(g.groups.length,4);
  assert.equal(g.vertices.length % 10,0);
  assert.ok(g.vertices.every(Number.isFinite));
  assert.ok(g.vertices.length <= 4*1000*4*5);
  assert.deepEqual(a.values,copy);
});

test('ingress fixture contains explicit wrap, duplicate, gap, late and restart', () => {
  assert.deepEqual(ingressFixture.map(e=>e.kind), ['start','wrap','duplicate','gap','late','restart']);
  assert.equal((ingressFixture[1].tick-ingressFixture[0].tick)>>>0,3);
  assert.equal(ingressFixture[2].seq,ingressFixture[1].seq);
  assert.equal(ingressFixture[3].seq-ingressFixture[1].seq,2);
  assert.ok(ingressFixture[4].seq<ingressFixture[3].seq);
  assert.notEqual(ingressFixture[5].epoch,ingressFixture[4].epoch);
});

test('singleton geometry is visible and remains within the viewport', () => {
  const g = geometry({values:[Float32Array.of(NaN,2,NaN)]},0,3,960);
  assert.equal(g.vertices.length,10);
  assert.notEqual(g.vertices[0],g.vertices[5]);
  assert.equal(g.vertices[1],g.vertices[6]);
  assert.ok(Math.abs(g.vertices[5])<=1);
});
