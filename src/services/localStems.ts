import { encodeWav } from '../editor/encoder'
import {STEM_NAMES,StemWavWriter,planStemWindows} from './stemChunks'
import {decodeStemAudioFallback} from './stemDecode'
export type LocalStem={name:string;blob:Blob;energy:number;mode:'ai'|'quick';peaks:number[]}
export type StemProgress={phase:string;message:string;progress:number;provider?:string}
type Pair={left:Float32Array;right:Float32Array}
type Four={vocals:Pair;drums:Pair;bass:Pair;other:Pair}
type WorkerEvent={phase:string;index?:number;result?:Four;stage?:string;message?:string;progress?:number;provider?:string}
function workerAttempt(decoded:AudioBuffer,provider:'auto'|'wasm',onProgress:(p:StemProgress)=>void,signal?:AbortSignal):Promise<LocalStem[]>{
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(new DOMException('Cancelled','AbortError'));return}
  const worker=new Worker(new URL('./stems.worker.ts',import.meta.url),{type:'module'})
  const windows=planStemWindows(decoded.length)
  const sourceL=decoded.getChannelData(0),sourceR=decoded.getChannelData(Math.min(1,decoded.numberOfChannels-1))
  const writers=STEM_NAMES.map(()=>new StemWavWriter(decoded.length))
  let settled=false,index=0,ready=false
  let startupTimer:ReturnType<typeof setTimeout>|undefined
  let overallTimer:ReturnType<typeof setTimeout>|undefined
  let chunkTimer:ReturnType<typeof setTimeout>|undefined
  const cleanup=()=>{clearTimeout(startupTimer);clearTimeout(overallTimer);clearTimeout(chunkTimer);worker.terminate();signal?.removeEventListener('abort',cancel)}
  const fail=(e:Error)=>{if(settled)return;settled=true;cleanup();reject(e)}
  const cancel=()=>fail(new DOMException('Cancelled','AbortError'))
  const armStartup=(ms:number,code:string)=>{clearTimeout(startupTimer);startupTimer=setTimeout(()=>fail(new Error(code)),ms)}
  const armChunk=()=>{clearTimeout(chunkTimer);chunkTimer=setTimeout(()=>fail(new Error('SEPARATION_TIMEOUT')),360_000)}
  overallTimer=setTimeout(()=>fail(new Error('SEPARATION_TIMEOUT')),Math.min(60*60_000,Math.max(15*60_000,decoded.duration*14_000)))
  armStartup(95_000,provider==='auto'?'GPU_START_TIMEOUT':'LOCAL_START_TIMEOUT')
  const sendNext=()=>{
   if(settled)return
   if(index>=windows.length)return
   const w=windows[index],left=sourceL.slice(w.readStart,w.readEnd),right=sourceR.slice(w.readStart,w.readEnd)
   armChunk()
   worker.postMessage({type:'chunk',index,left,right,cropStart:w.start-w.readStart,cropLength:w.end-w.start},[left.buffer,right.buffer])
  }
  signal?.addEventListener('abort',cancel,{once:true})
  worker.onerror=e=>fail(new Error(e.message||'AI worker crashed. The browser may not have enough available memory.'))
  worker.onmessage=({data}:{data:WorkerEvent})=>{
   if(settled)return
   if(data.phase==='error'){
    const error=new Error(data.message||'The real AI model failed.')
    ;(error as Error&{stage?:string}).stage=data.stage
    fail(error);return
   }
   if(data.phase==='ready'){
    if(ready)return
    ready=true;clearTimeout(startupTimer)
    onProgress({phase:'separate',message:'Model loaded · processing real AI stems in small windows…',progress:0,provider:data.provider})
    sendNext();return
   }
   if(data.phase==='part'){
    if(!ready||data.index!==index||!data.result){fail(new Error('AI output arrived out of order. Please retry.'));return}
    try{
     const r=data.result,v=r.vocals
     const d=suppressVocalBleed(r.drums.left,r.drums.right,v.left,v.right,.48)
     const b=suppressVocalBleed(r.bass.left,r.bass.right,v.left,v.right,.42)
     const o=suppressVocalBleed(r.other.left,r.other.right,v.left,v.right,.58)
     const n=v.left.length
     if(n!==windows[index].end-windows[index].start)throw Error('AI returned incorrect audio length.')
     const mL=new Float32Array(n),mR=new Float32Array(n)
     for(let i=0;i<n;i++){mL[i]=d.left[i]+b.left[i]+o.left[i];mR[i]=d.right[i]+b.right[i]+o.right[i]}
     const pairs=[v,{left:mL,right:mR},d,b,o]
     for(let i=0;i<pairs.length;i++)writers[i].push(pairs[i].left,pairs[i].right)
     clearTimeout(chunkTimer)
     index++
     onProgress({phase:'separate',message:'Separated '+index+' of '+windows.length+' real AI sections',progress:index/windows.length,provider:data.provider})
     if(index<windows.length)setTimeout(sendNext,0)
     else{
      const parts=writers.map((writer,i)=>writer.finish(STEM_NAMES[i]))
      const total=parts.reduce((s,p)=>s+p.energy,0)||1
      settled=true;cleanup();resolve(parts.map(p=>({...p,energy:Math.round(p.energy/total*100)})))
     }
    }catch(e){fail(e instanceof Error?e:new Error(String(e)))}
    return
   }
   if(data.phase==='model')armStartup(330_000,'MODEL_DOWNLOAD_TIMEOUT')
   else if(data.phase==='engine')armStartup(95_000,provider==='auto'?'GPU_START_TIMEOUT':'LOCAL_START_TIMEOUT')
   else if(data.phase==='init')armStartup(135_000,'LOCAL_START_TIMEOUT')
   // ONNX reports progress within each bounded section; never present it as
   // percentage of the entire song.
   onProgress({phase:data.phase,message:data.message||'Working on audio…',progress:data.phase==='separate'?(index+Math.max(0,Math.min(1,data.progress||0)))/windows.length:data.progress||0,provider:data.provider})
  }
  worker.postMessage({type:'init',provider})
 })
}

function normalizePair(left:Float32Array,right:Float32Array){let peak=0;for(let i=0;i<left.length;i+=32)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));if(peak<=.99)return;const k=.98/peak;for(let i=0;i<left.length;i++){left[i]*=k;right[i]*=k}}
function buildStem(name:string,left:Float32Array,right:Float32Array,mode:'ai'|'quick'){
 normalizePair(left,right);const buffer=new AudioBuffer({numberOfChannels:2,length:left.length,sampleRate:44100});buffer.copyToChannel(left,0);buffer.copyToChannel(right,1);let sum=0;for(let i=0;i<left.length;i+=16)sum+=left[i]*left[i]+right[i]*right[i];const columns=112,peaks=Array.from({length:columns},(_,i)=>{const a=Math.floor(i*left.length/columns),end=Math.min(left.length,Math.ceil((i+1)*left.length/columns)),step=Math.max(1,Math.floor((end-a)/28));let top=0;for(let j=a;j<end;j+=step)top=Math.max(top,Math.abs(left[j]||0),Math.abs(right[j]||0));return Math.min(1,top)});return {name,blob:encodeWav(buffer),energy:sum,mode,peaks}
}

function suppressVocalBleed(stemL:Float32Array,stemR:Float32Array,vocalL:Float32Array,vocalR:Float32Array,strength=.52){
 const outL=new Float32Array(stemL),outR=new Float32Array(stemR),window=4096
 const channel=(out:Float32Array,vocal:Float32Array)=>{for(let start=0;start<out.length;start+=window){const end=Math.min(out.length,start+window);let dot=0,vv=1e-9,ss=1e-9;for(let i=start;i<end;i+=2){const v=vocal[i]||0,x=out[i]||0;dot+=x*v;vv+=v*v;ss+=x*x}const corr=dot/Math.sqrt(vv*ss);if(corr<.12)continue;const projection=Math.max(0,Math.min(.58,dot/vv))*strength*Math.min(1,(corr-.08)/.35);for(let i=start;i<end;i++)out[i]-=(vocal[i]||0)*projection}}
 channel(outL,vocalL);channel(outR,vocalR);return {left:outL,right:outR}
}
function lowpass(src:Float32Array,cutoff:number,sampleRate=44100){const out=new Float32Array(src.length),dt=1/sampleRate,rc=1/(2*Math.PI*cutoff),a=dt/(rc+dt);let y=0;for(let i=0;i<src.length;i++){y+=a*(src[i]-y);out[i]=y}return out}
function highpass(src:Float32Array,cutoff:number,sampleRate=44100){const lp=lowpass(src,cutoff,sampleRate),out=new Float32Array(src.length);for(let i=0;i<src.length;i++)out[i]=src[i]-lp[i];return out}
function quickFallback(left:Float32Array,right:Float32Array,onProgress:(p:StemProgress)=>void):LocalStem[]{
 onProgress({phase:'quick',message:'Using fast device split · creating playable vocal and music layers…',progress:.2,provider:'quick'})
 const n=left.length,center=new Float32Array(n),side=new Float32Array(n)
 for(let i=0;i<n;i++){center[i]=(left[i]+right[i])*.5;side[i]=(left[i]-right[i])*.5}
 const vocalBand=lowpass(highpass(center,120),9000),vocL=new Float32Array(n),vocR=new Float32Array(n),musicL=new Float32Array(n),musicR=new Float32Array(n)
 for(let i=0;i<n;i++){const v=vocalBand[i]*.92;vocL[i]=v;vocR[i]=v;musicL[i]=left[i]-v*.72;musicR[i]=right[i]-v*.72}
 onProgress({phase:'quick',message:'Building drums, bass and instrument views…',progress:.58,provider:'quick'})
 const bassMono=lowpass(center,180),highL=highpass(musicL,2200),highR=highpass(musicR,2200),bassL=new Float32Array(n),bassR=new Float32Array(n),drumL=new Float32Array(n),drumR=new Float32Array(n),otherL=new Float32Array(n),otherR=new Float32Array(n)
 for(let i=0;i<n;i++){const b=bassMono[i]*.9;bassL[i]=b;bassR[i]=b;drumL[i]=highL[i]*.55;drumR[i]=highR[i]*.55;otherL[i]=musicL[i]-bassL[i]-.55*highL[i];otherR[i]=musicR[i]-bassR[i]-.55*highR[i]}
 const parts=[buildStem('Lyrics / Vocals',vocL,vocR,'quick'),buildStem('Music',musicL,musicR,'quick'),buildStem('Drums',drumL,drumR,'quick'),buildStem('Bass',bassL,bassR,'quick'),buildStem('Other instruments',otherL,otherR,'quick')]
 const total=parts.reduce((sum,p)=>sum+p.energy,0)||1;onProgress({phase:'done',message:'Fast device split complete.',progress:1,provider:'quick'});return parts.map(p=>({...p,energy:Math.round(p.energy/total*100)}))
}

export async function separateLocally(file:Blob,onProgress:(p:StemProgress)=>void,signal?:AbortSignal,mode:'studio'|'fast'='studio'):Promise<LocalStem[]>{
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 if(file.size>120*1048576)throw Error('Select a file smaller than 120 MB. Large compressed files require too much memory to decode in a browser.')
 const memory=Number((navigator as Navigator&{deviceMemory?:number}).deviceMemory||0)
 if(mode==='studio'&&memory>0&&memory<=4)throw Error('This browser reports '+memory+' GB of device RAM. The real Demucs AI model needs more free memory than is safe here. Please use a desktop with at least 8 GB RAM; no fake stems will be generated.')
 const Context=window.AudioContext||(window as typeof window&{webkitAudioContext:typeof AudioContext}).webkitAudioContext
 // Let the browser decode at its native context rate. Forcing 44.1 kHz here
 // can make otherwise playable sources fail on some device/browser pipelines;
 // the decoded buffer is resampled to the model's 44.1 kHz rate below.
 const ctx=new Context()
 let decoded:AudioBuffer
 onProgress({phase:'read',message:'Decoding source audio locally…',progress:0})
 try{
  try{
   decoded=await ctx.decodeAudioData(await file.arrayBuffer())
  }catch(nativeError){
   if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
   onProgress({phase:'read',message:'Browser decoder could not read this file · trying a compatible local codec decoder…',progress:0})
   try{
    const pcm=await decodeStemAudioFallback(file,signal)
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
    const left=pcm.channelData[0],right=pcm.channelData[1]||left
    if(!left?.length||right.length!==left.length)throw Error('The alternate decoder returned incomplete or misaligned audio channels.')
    const recovered=ctx.createBuffer(2,left.length,pcm.sampleRate)
    recovered.copyToChannel(left,0);recovered.copyToChannel(right,1)
    decoded=recovered
   }catch(fallbackError){
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
    const name=(file as File).name||'audio file'
    const nativeMessage=nativeError instanceof Error?nativeError.message:String(nativeError)
    const fallbackMessage=fallbackError instanceof Error?fallbackError.message:String(fallbackError)
    throw new Error('Unable to decode '+name+'. Browser decoder: '+nativeMessage+'. Local codec fallback: '+fallbackMessage)
   }
  }
 }finally{try{await ctx.close()}catch{}}
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 if(decoded.duration>300)throw Error('Real AI separation supports up to five minutes per run. Trim a shorter selection first.')
 if(decoded.sampleRate!==44100){
  onProgress({phase:'read',message:'Resampling audio to 44.1 kHz…',progress:0})
  const offline=new OfflineAudioContext(2,Math.ceil(decoded.duration*44100),44100),node=offline.createBufferSource()
  node.buffer=decoded;node.connect(offline.destination);node.start();decoded=await offline.startRendering()
 }
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 if(mode==='fast')return quickFallback(decoded.getChannelData(0),decoded.getChannelData(Math.min(1,decoded.numberOfChannels-1)),onProgress)
 // Prefer a real GPU. Initialization-only failure may restart safely on WASM.
 // Never repeat failed inference with another large model allocation.
 const preferGpu=Boolean((navigator as Navigator&{gpu?:unknown}).gpu)
 try{
  if(preferGpu){
   try{return await workerAttempt(decoded,'auto',onProgress,signal)}
   catch(error){
    if(signal?.aborted||(error instanceof DOMException&&error.name==='AbortError'))throw error
    const stage=(error as Error&{stage?:string}).stage
    const detail=error instanceof Error?error.message:String(error)
    if((stage!=='init'&&stage!=='engine')||/bad_alloc|out.of.memory|memory|oom/i.test(detail))throw error
    onProgress({phase:'fallback',message:'GPU initialization failed · safely switching to CPU…',progress:0,provider:'wasm'})
    return await workerAttempt(decoded,'wasm',onProgress,signal)
   }
  }
  return await workerAttempt(decoded,'wasm',onProgress,signal)
 }catch(error){
  if(signal?.aborted||(error instanceof DOMException&&error.name==='AbortError'))throw error
  const detail=error instanceof Error?error.message:String(error)
  if(/bad_alloc|out.of.memory|memory allocation|allocation failed|oom/i.test(detail))
   throw Error('AI_MODEL_OUT_OF_MEMORY: The Demucs model exhausted available browser memory. This is a device/browser limitation, not a successful extraction. Close heavy tabs, try a shorter audio selection, or use a desktop with a supported GPU and more RAM.')
  throw error
 }
}
