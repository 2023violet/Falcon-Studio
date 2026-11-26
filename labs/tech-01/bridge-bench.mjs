import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { open, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { HistoryRing } from './stream.mjs';
import { capture } from './bridge.mjs';

const [path, c='16', r='600000']=process.argv.slice(2),channels=Number(c),rows=Number(r),batch=1000;
if(!path||!Number.isSafeInteger(rows)||rows<1||rows>10000000||!Number.isInteger(channels)||channels<1||channels>64)throw new Error('usage: node bridge-bench.mjs NEW_FILE [channels] [rows]');
const ring=new HistoryRing(channels,20000), replay=new HistoryRing(channels,20000);
const file=await open(path,'wx'); // Never overwrite existing data.
const hash=createHash('sha256'), t=performance.now();
let child,done,result;
try{
  child=spawn(process.env.PYTHON||'python3',[fileURLToPath(new URL('./producer.py',import.meta.url)),'--channels',c,'--rows',r,'--batch',String(batch)],{stdio:['ignore','pipe','inherit']});
  done=once(child,'close');done.catch(()=>{});
  result=await capture(child.stdout,ring,async raw=>{
    for(let offset=0;offset<raw.length;){
      const {bytesWritten}=await file.write(raw,offset,raw.length-offset,null);
      if(!bytesWritten)throw new Error('zero-byte write');offset+=bytesWritten;
    }
    hash.update(raw);
  });
  assert.deepEqual(await done,[0,null]);assert.equal(result.rows,rows);
  await file.sync();
}catch(error){child?.kill();if(done)await done.catch(()=>{});throw error;}finally{await file.close();}
const captureMs=performance.now()-t, digest=hash.digest('hex'), verify=createHash('sha256'), start=performance.now();
const restored=await capture(createReadStream(path),replay,async raw=>{verify.update(raw);});
const replayMs=performance.now()-start;
assert.deepEqual(restored,result);assert.equal(verify.digest('hex'),digest);assert.equal((await stat(path)).size,result.bytes);
assert.deepEqual(replay.stats,ring.stats);assert.deepEqual(replay.snapshot(replay.oldest,replay.next),ring.snapshot(ring.oldest,ring.next));
assert.equal(ring.read(rows-1).values.at(-1),channels-1+((rows-1)%1024)/1024);
console.log(JSON.stringify({node:process.version,platform:process.platform,channels,rows,batch,result,ringBytes:ring.bytes,ringStats:ring.stats,sha256:digest,captureMs,replayMs,scope:'Python child process -> Node pipe -> awaited file writes + fsync -> replay; accelerated synthetic input, not Tauri or MCAP; SHA256 compares captured and replayed bytes, not independent source checksum'},null,2));
