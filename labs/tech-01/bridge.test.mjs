import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { decodeFrames, capture } from './bridge.mjs';
import { HistoryRing } from './stream.mjs';

// Independent fixed wire vector: 2 channels, 2 rows, epoch 1, seq 7,
// tick 4294967294, step 3, column-major [1,-2], [0.5,NaN].
const golden=Buffer.from('46534c3101000200020000000100000007000000feffffff03000000100000000000803f000000c00000003f0000c07f','hex');
async function collect(source){const a=[];for await(const f of decodeFrames(source))a.push(f);return a;}

test('golden vector, every split boundary, concatenated frames and one-byte chunks',async()=>{
  for(let i=0;i<=golden.length;i++){
    const [f]=await collect([golden.subarray(0,i),golden.subarray(i)]);
    assert.deepEqual([f.epoch,f.seq,f.tick,f.step],[1,7,0xfffffffe,3]);
    assert.deepEqual(f.columns.map(c=>[...c]),[[1,-2],[.5,NaN]]);
    assert.deepEqual(f.raw,golden);
  }
  assert.equal((await collect([...Buffer.concat([golden,golden])].map(x=>Buffer.of(x)))).length,2);
});

test('bad magic, version, channel, row, payload length and truncation reject',async()=>{
  for(const [offset,byte] of [[0,0],[4,2],[6,0],[8,0],[11,1],[24,0],[28,0],[28,17]]){
    const b=Buffer.from(golden);b[offset]=byte;
    await assert.rejects(collect([b]),/frame/);
  }
  for(const end of [1,31,32,47])await assert.rejects(collect([golden.subarray(0,end)]),/truncated/);
});

test('capture awaits sink, handles ingress rejection and never reports success after write failure',async()=>{
  let active=0, writes=0;
  const a=Buffer.from(golden), b=Buffer.from(golden);b.writeUInt32LE(9,16);b.writeUInt32LE(4,20);
  const ring=new HistoryRing(2,8);
  await assert.rejects(capture([Buffer.concat([a,b])],ring,async()=>{
    assert.equal(active++,0); await new Promise(r=>setImmediate(r));active--;writes++;
    if(writes===2)throw new Error('injected disk failure');
  }),/injected disk failure/);
  assert.equal(writes,2);
  const duplicate=new HistoryRing(2,8);
  await assert.rejects(capture([a,a],duplicate,async()=>{}),/ingress/);
});

test('real Python process produces the independent golden vector',async()=>{
  const child=spawn(process.env.PYTHON||'python3',[fileURLToPath(new URL('./producer.py',import.meta.url)),'--golden']);
  const done=once(child,'exit');const frames=await collect(child.stdout);
  assert.deepEqual(await done,[0,null]);assert.equal(frames.length,1);assert.deepEqual(frames[0].raw,golden);
});
