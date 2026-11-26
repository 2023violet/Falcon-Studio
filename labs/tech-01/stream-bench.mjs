import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { cpus, platform, release } from 'node:os';
import { history, envelope } from './core.mjs';
import { HistoryRing, IndexedEnvelope } from './stream.mjs';

function stats(samples){
  const sorted=[...samples].sort((a,b)=>a-b),at=p=>sorted[Math.ceil(sorted.length*p)-1];
  return {p50:at(.5),p95:at(.95),p99:at(.99),samples};
}
function queryAll(data,indices,start,end,indexed){
  return data.values.map((a,ch)=>indexed?indices[ch].query(start,end,960):envelope(a,start,end,960));
}
const results=[];
for(const id of process.argv.slice(2)){
  const data=history(id),t0=performance.now(),indices=data.values.map(a=>new IndexedEnvelope(a,64));
  const buildMs=performance.now()-t0, indexBytes=indices.reduce((n,i)=>n+i.bytes,0);
  const windows=[];
  for(const [kind,size,n] of [['2s',data.hz*2,30],['half-history',Math.floor(data.rows/2),8]]){
    const a=[],b=[];let segments=0;
    for(let round=0;round<3;round++)for(let j=-3;j<n;j++){
      const start=Math.floor((data.rows-size)*(j+3)/(n+2)), end=start+size;
      let scan,index;
      for(const indexed of ((j+round)%2===0?[false,true]:[true,false])){
        const t=performance.now(),output=queryAll(data,indices,start,end,indexed),ms=performance.now()-t;
        if(indexed)index=output;else scan=output;
        if(j>=0)(indexed?b:a).push(ms);
      }
      // Exact index-by-index equality on every paired window; outside timed regions.
      assert.deepEqual(index,scan);
      if(j>=0)segments+=scan.reduce((n,p)=>n+p.length/2,0);
    }
    windows.push({kind,rows:size,measuredPairs:a.length,segments,scanMs:stats(a),indexMs:stats(b)});
  }
  results.push({id,rawBytes:data.values.reduce((n,v)=>n+v.byteLength,0),indexBytes,buildMs,windows});
}
const capacity=20000,channels=16,n=1000,batches=600,ring=new HistoryRing(channels,capacity);
const columns=Array.from({length:channels},(_,ch)=>Float32Array.from({length:n},(_,i)=>ch+i));
const ingest=[];const t=performance.now();
for(let k=0;k<batches;k++){
  const start=performance.now();
  const r=ring.append({epoch:1,seq:k*n,tick:k*n*100,step:100,columns});
  ingest.push(performance.now()-start);assert.equal(r.kind,'accepted');
}
const elapsedMs=performance.now()-t;
assert.deepEqual(ring.stats,{accepted:600000,evicted:580000,missing:0,rejected:0});
const s=ring.snapshot(ring.oldest,ring.next);
assert.equal(s.seqs[0],580000);assert.equal(s.seqs.at(-1),599999);
assert.equal(s.columns[15].at(-1),1014);
console.log(JSON.stringify({environment:{node:process.version,platform:platform(),release:release(),cpu:cpus()[0]?.model},scope:'CPU envelope queries only, paired alternating order; no geometry packing, render or IPC',results,ring:{channels,capacity,batches,batchRows:n,bytes:ring.bytes,stats:ring.stats,elapsedMs,appendMs:stats(ingest),scope:'accelerated in-memory synthetic ingestion, not real-time or recorder'}},null,2));
