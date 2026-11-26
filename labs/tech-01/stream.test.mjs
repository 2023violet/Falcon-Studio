import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HistoryRing, IndexedEnvelope } from './stream.mjs';
import { envelope, history, ingressFixture } from './core.mjs';

const batch = (epoch, seq, tick, values, step = 1) => ({
  epoch, seq, tick, step, columns: [Float32Array.from(values)],
});

test('bounded history owns samples and counts eviction, not ingress loss', () => {
  const ring = new HistoryRing(1, 5);
  const first = batch(1, 0, 10, [1, 2, 3]);
  ring.append(first);
  first.columns[0][0] = 99;
  assert.equal(ring.read(0).values[0], 1);
  ring.append(batch(1, 3, 13, [4, 5, 6, 7]));
  assert.equal(ring.oldest, 2);
  assert.equal(ring.next, 7);
  assert.equal(ring.read(2).values[0], 3);
  assert.equal(ring.read(6).values[0], 7);
  assert.throws(() => ring.read(1), RangeError);
  assert.deepEqual(ring.stats, { accepted: 7, evicted: 2, missing: 0, rejected: 0 });
  assert.equal(ring.bytes, 5 * 21);
});

test('wrap, duplicate, gap, late, restart, stale epoch from independent fixture', () => {
  const ring = new HistoryRing(1, 8);
  const results = ingressFixture.map(e => ring.append(batch(e.epoch, e.seq, e.tick, [e.seq])).kind);
  assert.deepEqual(results, ['accepted', 'accepted', 'duplicate', 'accepted', 'late', 'accepted']);
  assert.deepEqual([0,1,2,3].map(i=>ring.read(i).time), [0,3,6,0]);
  assert.deepEqual([0,1,2,3].map(i=>ring.read(i).breakBefore), [true,false,true,true]);
  assert.equal(ring.append(batch(1, 11, 5, [0])).kind, 'stale-epoch');
  assert.deepEqual(ring.stats, { accepted: 4, evicted: 0, missing: 1, rejected: 3 });
});

test('sequence wrap, overlap, ambiguous tick, invalid batch leave accepted history unchanged', () => {
  const ring = new HistoryRing(1, 4);
  ring.append(batch(1, 0xfffffffe, 0xfffffffe, [1,2,3]));
  assert.deepEqual([0,1,2].map(i=>ring.read(i).seq), [0xfffffffe,0xffffffff,0]);
  assert.equal(ring.append(batch(1,0,0,[9,10])).kind,'overlap');
  assert.equal(ring.append(batch(1,1,0x80000000,[9])).kind,'ambiguous-time');
  assert.throws(()=>ring.append(batch(1,1,1,[1,2,3,4,5])),RangeError);
  assert.throws(()=>ring.append(batch(1,1,1,[1],0)),RangeError);
  assert.throws(()=>ring.append({...batch(1,1,1,[1]),columns:[new Float32Array(0)]}),RangeError);
  assert.equal(ring.next,3);
  assert.equal(ring.append(batch(1,1,1,[4])).kind,'accepted');
  assert.equal(ring.read(3).time,3);
});

test('snapshot copies retained data and preserves explicit break markers', () => {
  const ring = new HistoryRing(1, 4);
  ring.append(batch(1,0,0,[1,2,3]));
  ring.append(batch(1,5,5,[4,NaN]));
  const s = ring.snapshot(1,5);
  assert.deepEqual([...s.columns[0]], [2,3,4,NaN]);
  assert.deepEqual([...s.breaks], [1,0,1,0]);
  assert.deepEqual([...s.times], [1,2,5,6]);
  s.columns[0][0]=99;
  assert.equal(ring.read(1).values[0],2);
  assert.throws(()=>ring.snapshot(0,5),RangeError);
});

test('indexed envelope exactly matches prior scan, including gaps and tied extrema', () => {
  const values = [-2,0,3,NaN,Infinity];
  for(let code=0;code<values.length**5;code++) {
    const a=Float32Array.from({length:5},(_,i)=>values[Math.floor(code/values.length**i)%values.length]);
    const index=new IndexedEnvelope(a,2);
    for(let lo=0;lo<5;lo++) for(let hi=lo+1;hi<=5;hi++) for(let b=1;b<=5;b++) {
      assert.deepEqual([...index.query(lo,hi,b)],envelope(a,lo,hi,b));
    }
  }
});

test('index equals scan on long windows and rejects overflow without partial output', () => {
  const data=history('D01');
  for(const a of data.values) {
    const index=new IndexedEnvelope(a,64);
    for(const [lo,hi,b] of [[0,10000,960],[12,5005,7],[4988,5020,3],[15,41,1]]) {
      assert.deepEqual([...index.query(lo,hi,b)],envelope(a,lo,hi,b));
    }
  }
  const a=Float32Array.from([1,NaN,2,NaN,3]);
  const index=new IndexedEnvelope(a,2);
  assert.throws(()=>index.query(0,5,1,2),RangeError);
  assert.deepEqual([...index.query(0,5,1)],[0,0,2,2,4,4]);
});

test('snapshot query cannot join sequence gaps or restart epochs even with finite values', () => {
  const ring=new HistoryRing(1,8);
  ring.append(batch(1,0,0,[1,2]));
  ring.append(batch(1,3,3,[3,4]));
  ring.append(batch(2,0,0,[5,6]));
  const s=ring.snapshot(0,6), index=new IndexedEnvelope(s.columns[0],2,s.breaks);
  assert.deepEqual(index.query(0,6,1),[0,1,2,3,4,5]);
  assert.deepEqual(index.query(0,6,3),[0,1,2,3,4,5]);
  assert.throws(()=>new IndexedEnvelope(s.columns[0],2,new Uint8Array(1)),RangeError);
});

test('ring matches an independent retained-array model across repeated wraps', () => {
  const ring=new HistoryRing(2,17), expected=[];
  let seq=0;
  for(let k=0;k<200;k++){
    const n=k%7+1, columns=[Float32Array.from({length:n},(_,i)=>seq+i),Float32Array.from({length:n},(_,i)=>-(seq+i))];
    ring.append({epoch:1,seq,tick:seq*2,step:2,columns});
    for(let i=0;i<n;i++)expected.push([seq+i,-(seq+i)]);
    seq+=n;
    const start=Math.max(0,seq-17), s=ring.snapshot(start,seq);
    assert.deepEqual([...s.columns[0]],expected.slice(start).map(v=>v[0]));
    assert.deepEqual([...s.columns[1]],expected.slice(start).map(v=>v[1]));
    assert.deepEqual([...s.times],expected.slice(start).map(v=>v[0]*2));
    assert.equal(ring.stats.evicted,start);
  }
});
