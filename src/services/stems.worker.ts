import { DemucsProcessor } from 'demucs-web'

const model='https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx'
const checksum='e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077'
const post=(message:unknown,transfers:Transferable[]=[])=>
 (self as unknown as {postMessage:(data:unknown,transfer:Transferable[])=>void}).postMessage(message,transfers)
type Job={type:'init';provider:'auto'|'wasm'}|{type:'chunk';left:Float32Array;right:Float32Array;cropStart:number;cropLength:number;index:number}
type Pair={left:Float32Array;right:Float32Array}
type Four={vocals:Pair;drums:Pair;bass:Pair;other:Pair}
let processor:DemucsProcessor|null=null
let loading=false,processing=false
let backend:'webgpu'|'wasm'='wasm'

async function checkedBytes(bytes:ArrayBuffer){
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
 if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==checksum)throw Error('AI model checksum mismatch. The download may be incomplete; clear cached model data and retry.')
 return bytes
}
async function modelBytes():Promise<ArrayBuffer>{
 let cache:Cache|undefined
 try{
  cache=await caches.open('audixo-demucs-v33')
  const saved=await cache.match(model)
  if(saved){post({phase:'model',message:'Verifying cached AI model…',progress:0})
   try{return await checkedBytes(await saved.arrayBuffer())}catch{await cache.delete(model)}}
 }catch{}
 let last:unknown
 for(let attempt=0;attempt<2;attempt++){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),300_000)
  try{
   const response=await fetch(model,{signal:controller.signal,cache:attempt?'reload':'default'})
   if(!response.ok)throw Error('MODEL_HTTP_'+response.status)
   const total=Number(response.headers.get('Content-Length'))||180_000_000
   let received=0
   // Response(arrayBuffer) consumes the stream without retaining a second JS
   // array containing every network chunk.
   const stream=response.body?.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,control){received+=chunk.byteLength;post({phase:'model',message:'Downloading AI model · '+(received/1048576).toFixed(0)+' MB',progress:Math.min(.98,received/total)});control.enqueue(chunk)}
   }))
   const bytes=await (stream?new Response(stream).arrayBuffer():response.arrayBuffer())
   await checkedBytes(bytes)
   // Cache only verified model data; failure to cache must not block inference.
   try{await cache?.put(model,new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}}))}catch{}
   return bytes
  }catch(error){last=error;post({phase:'model',message:'Retrying AI model download…',progress:0})}
  finally{clearTimeout(timer)}
 }
 throw Error('The stem model could not download: '+(last instanceof Error?last.message:String(last)))
}
function issue(stage:'engine'|'model'|'init'|'separate',error:unknown){
 const e=new Error(error instanceof Error?error.message:String(error));(e as Error&{stage:string}).stage=stage;return e
}
async function loadOrt(provider:'webgpu'|'wasm'){
 const ort:any=provider==='webgpu'?await import('onnxruntime-web/webgpu'):await import('onnxruntime-web/wasm')
 const threaded=Boolean((self as any).crossOriginIsolated)
 const cores=Number((self.navigator as any).hardwareConcurrency||2)
 ort.env.wasm.wasmPaths=provider==='webgpu'
  ?{wasm:'/ort/ort-wasm-simd-threaded.jsep.wasm',mjs:'/ort/ort-wasm-simd-threaded.jsep.mjs'}
  :{wasm:'/ort/ort-wasm-simd-threaded.wasm',mjs:'/ort/ort-wasm-simd-threaded.mjs'}
 // More WASM threads require additional linear memory. Keep a conservative
 // bound so browser inference does not starve the UI or other tabs.
 ort.env.wasm.numThreads=provider==='wasm'&&threaded?Math.max(1,Math.min(2,cores-1)):1
 ort.env.wasm.proxy=false
 if(provider==='webgpu'&&ort.env.webgpu)ort.env.webgpu.powerPreference='high-performance'
 return {ort,threaded}
}
async function init(provider:'auto'|'wasm'){
 if(loading||processor)return
 loading=true
 try{
  let useGPU=false
  if(provider==='auto'&&(self.navigator as any).gpu){
   try{useGPU=!!(await (self.navigator as any).gpu.requestAdapter({powerPreference:'high-performance'}))}catch{}
  }
  backend=useGPU?'webgpu':'wasm'
  post({phase:'engine',message:useGPU?'Preparing GPU model…':'Preparing memory-conscious CPU engine…',progress:0,provider:backend})
  const ort=await loadOrt(backend).catch(error=>{throw issue('engine',error)})
  const bytes=await modelBytes().catch(error=>{throw issue('model',error)})
  post({phase:'init',message:'Initializing AI separator · first run may need extra memory…',progress:0,provider:backend})
  processor=new DemucsProcessor({
   ort:ort.ort,
   sessionOptions:{
    executionProviders:[backend],
    // HTDemucs constants are aggressively expanded by ORT 'basic'/'all' graph
    // optimizations. In WASM this can exhaust the 4GB linear-memory limit
    // during OrtRun (std::bad_alloc), even for a few seconds of audio.
    // Disabling optimization trades some speed for predictable model memory.
    graphOptimizationLevel:'disabled',
    enableCpuMemArena:false,
    enableMemPattern:false
   },
   onProgress:({progress,currentSegment,totalSegments}:any)=>{
    post({phase:'separate',message:'AI inference · segment '+currentSegment+'/'+totalSegments,progress:Number.isFinite(progress)?progress:0,provider:backend})
   }
  })
  await processor.loadModel(bytes).catch((error:unknown)=>{throw issue('init',error)})
  post({phase:'ready',message:'AI engine ready · streaming real stem windows…',progress:0,provider:backend})
 }catch(error){
  post({phase:'error',stage:(error as {stage?:string})?.stage||'init',message:error instanceof Error?error.message:String(error)})
  try{await processor?.session?.release?.()}catch{}
  processor=null
 }finally{loading=false}
}
async function separate(job:Extract<Job,{type:'chunk'}>){
 if(!processor||processing){post({phase:'error',stage:'separate',message:'The AI separator is not ready for another chunk.'});return}
 processing=true
 try{
  const result=await processor.separate(job.left,job.right) as Four
  const cropped={} as Four,transfers:Transferable[]=[]
  for(const name of ['vocals','drums','bass','other'] as const){
   const pair=result[name]
   if(!pair?.left||pair.left.length<job.cropStart+job.cropLength||pair.right.length<job.cropStart+job.cropLength)throw Error('Model returned incomplete '+name+' samples.')
   const left=pair.left.slice(job.cropStart,job.cropStart+job.cropLength),right=pair.right.slice(job.cropStart,job.cropStart+job.cropLength)
   cropped[name]={left,right};transfers.push(left.buffer,right.buffer)
  }
  post({phase:'part',index:job.index,result:cropped,provider:backend},transfers)
 }catch(error){
  post({phase:'error',stage:'separate',message:error instanceof Error?error.message:String(error)})
 }finally{processing=false}
}
self.onmessage=(e:MessageEvent<Job>)=>{
 if(e.data.type==='init')void init(e.data.provider)
 else if(e.data.type==='chunk')void separate(e.data)
}
