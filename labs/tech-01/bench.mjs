import { performance } from 'node:perf_hooks';
import { cpus, platform, release, arch } from 'node:os';
import { history, geometry } from './core.mjs';
const results = [];
for (const id of process.argv.slice(2)) {
  const data = history(id), size = data.hz * 2, durations = [];
  let segments = 0;
  for (let i=-10; i<120; i++) {
    const start = Math.floor((data.rows-size)*(i+10)/129);
    const t = performance.now();
    const g = geometry(data,start,start+size,960);
    const ms = performance.now()-t;
    if(i>=0){durations.push(ms);segments+=g.vertices.length/10;}
  }
  const sorted=[...durations].sort((a,b)=>a-b);
  const at=p=>sorted[Math.ceil(sorted.length*p)-1];
  results.push({id,channels:data.values.length,hz:data.hz,rows:data.rows,rawBytes:data.values.reduce((n,v)=>n+v.byteLength,0),viewportSeconds:2,buckets:960,frames:120,segments,geometryMs:{p50:at(.5),p95:at(.95),p99:at(.99)},durations});
}
console.log(JSON.stringify({environment:{node:process.version,platform:platform(),release:release(),arch:arch(),cpu:cpus()[0]?.model,visibleCpus:cpus().length},scope:'CPU geometry only; no renderer, acquisition, recording or IPC',results},null,2));
