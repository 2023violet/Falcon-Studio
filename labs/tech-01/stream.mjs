// TECH-01B laboratory only: no firmware protocol or production API.
const HALF = 0x80000000;
const u32 = x => Number.isInteger(x) && x >= 0 && x <= 0xffffffff;
const delta = (a,b) => (a-b) >>> 0;

export class HistoryRing {
  #columns; #epochs; #seqs; #times; #breaks;
  #next=0; #epoch; #seq; #tick; #time=0;
  #stats={accepted:0,evicted:0,missing:0,rejected:0};
  constructor(channels,capacity) {
    if(!Number.isInteger(channels)||channels<1||channels>64||
       !Number.isInteger(capacity)||capacity<1||capacity*(17+4*channels)>256*1024*1024) throw new RangeError('ring capacity');
    this.#columns=Array.from({length:channels},()=>new Float32Array(capacity));
    this.#epochs=new Uint32Array(capacity); this.#seqs=new Uint32Array(capacity);
    this.#times=new Float64Array(capacity); this.#breaks=new Uint8Array(capacity);
  }
  get capacity(){return this.#times.length;}
  get bytes(){return this.capacity*(17+4*this.#columns.length);}
  get next(){return this.#next;}
  get oldest(){return Math.max(0,this.#next-this.capacity);}
  get stats(){return {...this.#stats};}
  // epoch is a trusted, increasing connection generation supplied by the caller.
  // Within one batch ticks advance by step microseconds; no ambiguous half-range jumps.
  append({epoch,seq,tick,step,columns}) {
    const n=columns?.[0]?.length;
    if(!u32(epoch)||!u32(seq)||!u32(tick)||!u32(step)||step===0||
       !Number.isInteger(n)||n<1||n>this.capacity||step>=HALF||step*(n-1)>=HALF||
       !Array.isArray(columns)||columns.length!==this.#columns.length||
       !columns.every(c=>c instanceof Float32Array&&c.length===n)||!Number.isSafeInteger(this.#next+n)) throw new RangeError('batch');
    const reject=kind=>{this.#stats.rejected++;return {kind};};
    if(this.#epoch!==undefined&&epoch<this.#epoch)return reject('stale-epoch');
    const fresh=epoch!==this.#epoch;
    let time=0,missing=0;
    if(!fresh){
      const d=delta(seq,this.#seq);
      if(d===0)return reject(n===1?'duplicate':'overlap');
      if(d===HALF)return reject('ambiguous-sequence');
      if(d>HALF)return reject(n-1>=delta(this.#seq,seq)?'overlap':'late');
      const dt=delta(tick,this.#tick);
      if(dt===0||dt>=HALF)return reject('ambiguous-time');
      time=this.#time+dt; missing=d-1;
    }
    const lastTime=time+step*(n-1);
    if(!Number.isSafeInteger(lastTime)||!Number.isSafeInteger(this.#stats.missing+missing))throw new RangeError('time or count overflow');
    const before=this.oldest, slot=this.#next%this.capacity;
    const head=Math.min(n,this.capacity-slot);
    for(let ch=0;ch<columns.length;ch++){
      this.#columns[ch].set(columns[ch].subarray(0,head),slot);
      if(head<n)this.#columns[ch].set(columns[ch].subarray(head),0);
    }
    for(let i=0;i<n;i++){
      const k=(slot+i)%this.capacity;
      this.#epochs[k]=epoch;this.#seqs[k]=(seq+i)>>>0;
      this.#times[k]=time+i*step;this.#breaks[k]=i===0&&(fresh||missing>0)?1:0;
    }
    this.#next+=n;this.#epoch=epoch;this.#seq=(seq+n-1)>>>0;
    this.#tick=(tick+step*(n-1))>>>0;this.#time=lastTime;
    this.#stats.accepted+=n;this.#stats.evicted+=this.oldest-before;this.#stats.missing+=missing;
    return {kind:'accepted',count:n,missing};
  }
  #range(start,end){
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<this.oldest||end>this.next||start>=end)throw new RangeError('retained range');
  }
  read(i){
    this.#range(i,i+1);const k=i%this.capacity;
    return {epoch:this.#epochs[k],seq:this.#seqs[k],time:this.#times[k],breakBefore:i===this.oldest||!!this.#breaks[k],values:this.#columns.map(c=>c[k])};
  }
  snapshot(start,end){
    this.#range(start,end);const n=end-start,slot=start%this.capacity,head=Math.min(n,this.capacity-slot);
    const copy=a=>{const b=new a.constructor(n);b.set(a.subarray(slot,slot+head));if(head<n)b.set(a.subarray(0,n-head),head);return b;};
    const breaks=copy(this.#breaks);breaks[0]=1;
    return {columns:this.#columns.map(copy),epochs:copy(this.#epochs),seqs:copy(this.#seqs),times:copy(this.#times),breaks};
  }
}

// Static, borrowed immutable Float32Array. A complete finite block may be skipped;
// partial or invalid blocks are scanned, so gap and earliest-tie semantics match core.mjs.
export class IndexedEnvelope {
  #samples; #min; #max; #block; #breaks;
  constructor(samples,block=64,breaks=undefined){
    if(!(samples instanceof Float32Array)||samples.length>0x7fffffff||!Number.isSafeInteger(block)||block<1)throw new RangeError('index');
    if(breaks!==undefined&&(!(breaks instanceof Uint8Array)||breaks.length!==samples.length))throw new RangeError('breaks');
    this.#samples=samples;this.#block=block;this.#breaks=breaks;
    const count=Math.ceil(samples.length/block);
    this.#min=new Int32Array(count).fill(-1);this.#max=new Int32Array(count).fill(-1);
    for(let k=0;k<count;k++){
      const lo=k*block,hi=Math.min(lo+block,samples.length);let min=lo,max=lo,valid=true;
      for(let i=lo;i<hi;i++){
        if(!Number.isFinite(samples[i])||breaks?.[i]){valid=false;break;}
        if(samples[i]<samples[min])min=i;if(samples[i]>samples[max])max=i;
      }
      if(valid){this.#min[k]=min;this.#max[k]=max;}
    }
  }
  get bytes(){return this.#min.byteLength+this.#max.byteLength;}
  query(start,end,buckets,maxIndices=4*(end-start)){
    const a=this.#samples,block=this.#block,breaks=this.#breaks;
    if(![start,end,buckets,maxIndices].every(Number.isSafeInteger)||start<0||end>a.length||end<=start||buckets<1||maxIndices<0)throw new RangeError('viewport');
    const width=Math.ceil((end-start)/buckets),pairs=[];let previous=-1;
    const pair=(x,y)=>{if(pairs.length+2>maxIndices)throw new RangeError('geometry budget');pairs.push(x,y);};
    for(let lo=start;lo<end;lo+=width){
      const hi=Math.min(lo+width,end);
      for(let i=lo;i<hi;){
        if(!Number.isFinite(a[i])){previous=-1;i++;continue;}
        if(breaks?.[i])previous=-1;
        const first=i;let min=i,max=i;
        while(i<hi&&Number.isFinite(a[i])&&(i===first||!breaks?.[i])){
          const k=Math.floor(i/block);
          if(i%block===0&&i+block<=hi&&this.#min[k]>=0){
            const m=this.#min[k],x=this.#max[k];
            if(a[m]<a[min])min=m;if(a[x]>a[max])max=x;i+=block;
          }else{if(a[i]<a[min])min=i;if(a[i]>a[max])max=i;i++;}
        }
        const last=i-1,points=[first,Math.min(min,max),Math.max(min,max),last];
        if(previous>=0)pair(previous,first);
        if(first===last)pair(first,first);
        for(let j=1;j<points.length;j++)if(points[j]!==points[j-1])pair(points[j-1],points[j]);
        previous=last;
      }
    }
    return pairs;
  }
}
