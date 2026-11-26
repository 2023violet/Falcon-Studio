import { history, geometry } from './core.mjs';
const $ = id => document.getElementById(id);
const width = 960, height = 480;
let data, gpu, busy = false;
const ctx = $('canvas').getContext('2d');

function canvasDraw({vertices:v, groups}) {
  ctx.fillStyle = '#151e2b'; ctx.fillRect(0,0,width,height);
  ctx.lineWidth = 1;
  for (const {begin,end,color} of groups) {
    ctx.strokeStyle = `rgb(${color.map(c=>Math.round(c*255)).join(',')})`;
    ctx.beginPath();
    for (let i=begin*5; i<end*5; i+=10) {
      const x=(v[i]+1)*width/2, y=(1-v[i+1])*height/2;
      const x2=(v[i+5]+1)*width/2, y2=(1-v[i+6])*height/2;
      ctx.moveTo(x,y); ctx.lineTo(x2,y2);
    }
    ctx.stroke();
  }
}

async function initGpu() {
  if (!navigator.gpu) throw new Error('WebGPU unavailable in this context');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice();
  const context = $('gpu').getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({device,format,alphaMode:'opaque'});
  const shader = device.createShaderModule({code:`
    struct Out { @builtin(position) p: vec4f, @location(0) color: vec3f };
    @vertex fn vs(@location(0) p: vec2f, @location(1) color: vec3f) -> Out {
      var o: Out; o.p=vec4f(p,0,1); o.color=color; return o;
    }
    @fragment fn fs(o: Out) -> @location(0) vec4f { return vec4f(o.color,1); }
  `});
  const pipeline = await device.createRenderPipelineAsync({layout:'auto',
    vertex:{module:shader,entryPoint:'vs',buffers:[{arrayStride:20,attributes:[
      {shaderLocation:0,offset:0,format:'float32x2'}, {shaderLocation:1,offset:8,format:'float32x3'}]}]},
    fragment:{module:shader,entryPoint:'fs',targets:[{format}]},primitive:{topology:'line-list'}});
  const state = {device,context,pipeline,buffer:null,capacity:0,lost:false,
    adapter: {vendor:adapter.info.vendor,architecture:adapter.info.architecture,device:adapter.info.device,description:adapter.info.description,isFallbackAdapter:adapter.info.isFallbackAdapter}};
  device.lost.then(info=>{state.lost=true;$('status').textContent=`GPU lost: ${info.message}`;});
  return state;
}

function gpuDraw({vertices}) {
  if (gpu.lost) throw new Error('GPU device lost');
  const {device,context,pipeline}=gpu;
  if (vertices.byteLength>gpu.capacity || !gpu.buffer) {
    gpu.buffer?.destroy(); gpu.capacity=Math.max(20,vertices.byteLength);
    gpu.buffer=device.createBuffer({size:gpu.capacity,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
  }
  if(vertices.byteLength) device.queue.writeBuffer(gpu.buffer,0,vertices);
  const encoder=device.createCommandEncoder();
  const pass=encoder.beginRenderPass({colorAttachments:[{view:context.getCurrentTexture().createView(),clearValue:{r:21/255,g:30/255,b:43/255,a:1},loadOp:'clear',storeOp:'store'}]});
  pass.setPipeline(pipeline); pass.setVertexBuffer(0,gpu.buffer); pass.draw(vertices.length/5); pass.end();
  device.queue.submit([encoder.finish()]);
}

async function renderer(kind) {
  if(kind==='gpu'&&(!gpu||gpu.lost)) gpu=await initGpu();
  $('canvas').hidden=kind!=='canvas'; $('gpu').hidden=kind!=='gpu';
  return kind==='gpu'?gpuDraw:canvasDraw;
}
function windowAt(fraction) {
  const size=Math.min(data.rows,data.hz*2), start=Math.floor((data.rows-size)*fraction);
  return [start,start+size];
}
function ensureData(id) { if(data?.id!==id) data=history(id); }
function percentile(values,p) { const s=[...values].sort((a,b)=>a-b);return s[Math.ceil(s.length*p)-1]; }
function stats(a) { return {p50:percentile(a,.5),p95:percentile(a,.95),p99:percentile(a,.99)}; }
function raf(){return new Promise(requestAnimationFrame);}
async function redraw() {
  ensureData($('dataset').value); const draw=await renderer($('renderer').value);
  const [start,end]=windowAt(Number($('pan').value)/1000);
  const g=geometry(data,start,end,width); draw(g);
  $('status').textContent=`${data.id} · ${data.values.length} channels · ${data.hz} samples/s/channel · window ${start}–${end-1} · ${g.vertices.length/10} line segments`;
}
async function runProbe() {
  ensureData($('dataset').value); const kind=$('renderer').value, draw=await renderer(kind);
  const geometryMs=[], submitMs=[], intervalsMs=[];
  let prev, segments=0;
  for(let i=-10;i<120;i++) {
    const stamp=await raf(), [start,end]=windowAt((i+10)%130/129);
    const t0=performance.now(),g=geometry(data,start,end,width),t1=performance.now(); draw(g); const t2=performance.now();
    if(kind==='gpu') await gpu.device.queue.onSubmittedWorkDone();
    if(i>=0){geometryMs.push(t1-t0);submitMs.push(t2-t1);if(prev!==undefined)intervalsMs.push(stamp-prev);prev=stamp;segments+=g.vertices.length/10;}
  }
  const result={dataset:data.id,renderer:kind,channels:data.values.length,viewportSeconds:2,width,height,frames:120,
    segments,geometryMs:stats(geometryMs),submitMs:stats(submitMs),rafIntervalMs:stats(intervalsMs),
    samples:{geometryMs,submitMs,intervalsMs},gpu:kind==='gpu'?gpu.adapter:null,
    limitation:'CPU timings and requestAnimationFrame intervals; not scanout or equal GPU completion timings. GPU probe awaits queue; Canvas does not expose an equivalent fence.'};
  $('result').textContent=JSON.stringify(result,null,2);return result;
}
async function action(fn){if(busy)return;busy=true;for(const id of ['load','bench','dataset','renderer','pan'])$(id).disabled=true;
  try{await fn();}catch(e){$('status').textContent=String(e);$('result').textContent=String(e);}finally{busy=false;for(const id of ['load','bench','dataset','renderer','pan'])$(id).disabled=false;}}
$('load').onclick=()=>action(redraw);$('bench').onclick=()=>action(runProbe);$('pan').onchange=()=>action(redraw);
$('renderer').onchange=()=>action(redraw);$('dataset').onchange=()=>action(redraw);
action(redraw);
