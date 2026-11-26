// Lab-only framing, not FalconFOC wire protocol, Tauri IPC or a recording format.
const HEADER=32, MAX_ROWS=4096, MAX_CHANNELS=64;
function inspect(h){
  const channels=h.readUInt16LE(6), rows=h.readUInt32LE(8), step=h.readUInt32LE(24), bytes=h.readUInt32LE(28);
  if(h.toString('ascii',0,4)!=='FSL1'||h.readUInt16LE(4)!==1||channels<1||channels>MAX_CHANNELS||rows<1||rows>MAX_ROWS||step<1||step>=0x80000000||step*(rows-1)>=0x80000000||bytes!==4*rows*channels)throw new Error('invalid lab frame header');
  return {channels,rows,bytes};
}
export async function* decodeFrames(source){
  const header=Buffer.alloc(HEADER);let used=0,raw=null,meta;
  for await(const chunk of source){
    if(!Buffer.isBuffer(chunk))throw new TypeError('expected Buffer');
    for(let offset=0;offset<chunk.length;){
      if(!raw){
        const n=Math.min(HEADER-used,chunk.length-offset);chunk.copy(header,used,offset,offset+n);used+=n;offset+=n;
        if(used!==HEADER)continue;
        meta=inspect(header);raw=Buffer.alloc(HEADER+meta.bytes);header.copy(raw);
      }
      const n=Math.min(raw.length-used,chunk.length-offset);chunk.copy(raw,used,offset,offset+n);used+=n;offset+=n;
      if(used===raw.length){
        const {channels,rows}=meta,columns=Array.from({length:channels},(_,ch)=>{
          const a=new Float32Array(rows);for(let i=0;i<rows;i++)a[i]=raw.readFloatLE(HEADER+4*(ch*rows+i));return a;
        });
        const frame={epoch:raw.readUInt32LE(12),seq:raw.readUInt32LE(16),tick:raw.readUInt32LE(20),step:raw.readUInt32LE(24),columns,raw};
        raw=null;used=0;yield frame;
      }
    }
  }
  if(used!==0)throw new Error('truncated lab frame');
}
export async function capture(source,ring,write){
  let frames=0,rows=0,bytes=0;
  for await(const frame of decodeFrames(source)){
    const result=ring.append(frame);
    if(result.kind!=='accepted')throw new Error('ingress rejected: '+result.kind);
    await write(frame.raw);
    frames++;rows+=result.count;bytes+=frame.raw.length;
  }
  return {frames,rows,bytes};
}
