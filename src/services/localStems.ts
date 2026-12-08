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

function fastWorkerAttempt(decoded:AudioBuffer,onProgress:(progress:StemProgress)=>void,signal?:AbortSignal):Promise<LocalStem[]>{
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(new DOMException('Cancelled','AbortError'));return}
  const worker=new Worker(new URL('./stems.fast.worker.ts',import.meta.url),{type:'module'})
  const windows=planStemWindows(decoded.length,44100*5,44100)
  const left=decoded.getChannelData(0),right=decoded.getChannelData(Math.min(1,decoded.numberOfChannels-1))
  const names=['Vocal focus (estimated)','Music blend (estimated)','Drum-frequency focus','Bass-frequency focus','Other-frequency focus'] as const
  const writers=names.map(()=>new StemWavWriter(decoded.length))
  let index=0,settled=false
  let watchdog:ReturnType<typeof setTimeout>|undefined
  const cleanup=()=>{clearTimeout(watchdog);worker.terminate();signal?.removeEventListener('abort',cancel)}
  const fail=(error:Error)=>{if(settled)return;settled=true;cleanup();reject(error)}
  const cancel=()=>fail(new DOMException('Cancelled','AbortError'))
  signal?.addEventListener('abort',cancel,{once:true})
  const next=()=>{
   if(settled||signal?.aborted)return
   const w=windows[index]
   if(!w)return
   const a=left.slice(w.readStart,w.readEnd),b=right.slice(w.readStart,w.readEnd)
   clearTimeout(watchdog);watchdog=setTimeout(()=>fail(new Error('Local audio processing took too long. Try a shorter clip.')),45000)
   worker.postMessage({type:'split',index,left:a,right:b,cropStart:w.start-w.readStart,cropLength:w.end-w.start},[a.buffer,b.buffer])
  }
  worker.onerror=e=>fail(new Error(e.message||'Local audio processing worker crashed.'))
  worker.onmessage=({data}:{data:{type:string;index?:number;tracks?:{left:Float32Array;right:Float32Array}[];message?:string}})=>{
   if(settled)return
   if(data.type==='error'){fail(new Error(data.message||'Browser DSP split failed.'));return}
   if(data.type!=='part'||data.index!==index||data.tracks?.length!==writers.length){fail(new Error('Browser DSP returned invalid audio chunks.'));return}
   try{
    const length=windows[index].end-windows[index].start
    for(let i=0;i<writers.length;i++){
     const pair=data.tracks[i]
     if(pair.left.length!==length||pair.right.length!==length)throw Error('A local audio channel was incomplete.')
     writers[i].push(pair.left,pair.right)
    }
    clearTimeout(watchdog);index++
    onProgress({phase:'quick',message:'Processing browser audio · '+index+'/'+windows.length+' parts',progress:index/windows.length,provider:'local-dsp'})
    if(index<windows.length)setTimeout(next,0)
    else{
     const parts=writers.map((writer,i)=>({...writer.finish(names[i]),mode:'quick' as const}))
     const sum=parts.reduce((s,p)=>s+p.energy,0)||1
     settled=true;cleanup()
     resolve(parts.map(p=>({...p,energy:Math.round(p.energy/sum*100)})))
    }
   }catch(error){fail(error instanceof Error?error:new Error(String(error)))}
  }
  onProgress({phase:'quick',message:'Starting fast browser DSP · no AI model download',progress:0,provider:'local-dsp'})
  next()
 })
}

function suppressVocalBleed(stemL:Float32Array,stemR:Float32Array,vocalL:Float32Array,vocalR:Float32Array,strength=.52){
 const outL=new Float32Array(stemL),outR=new Float32Array(stemR),window=4096
 const channel=(out:Float32Array,vocal:Float32Array)=>{for(let start=0;start<out.length;start+=window){const end=Math.min(out.length,start+window);let dot=0,vv=1e-9,ss=1e-9;for(let i=start;i<end;i+=2){const v=vocal[i]||0,x=out[i]||0;dot+=x*v;vv+=v*v;ss+=x*x}const corr=dot/Math.sqrt(vv*ss);if(corr<.12)continue;const projection=Math.max(0,Math.min(.58,dot/vv))*strength*Math.min(1,(corr-.08)/.35);for(let i=start;i<end;i++)out[i]-=(vocal[i]||0)*projection}}
 channel(outL,vocalL);channel(outR,vocalR);return {left:outL,right:outR}
}
export async function separateLocally(file:Blob,onProgress:(p:StemProgress)=>void,signal?:AbortSignal,mode:'studio'|'fast'='studio'):Promise<LocalStem[]>{
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 const mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
 const maxInputBytes=mode==='fast'&&mobile?32*1048576:120*1048576
 if(file.size>maxInputBytes)throw Error('This file exceeds the safe local processing limit ('+Math.floor(maxInputBytes/1048576)+' MB). Try a shorter file.')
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
 const fastLimit=mode==='fast'?(mobile?90:memory>0&&memory<=4?120:300):300
 if(decoded.duration>fastLimit)throw Error('This device can safely process up to '+Math.floor(fastLimit/60)+'m '+(fastLimit%60)+'s per run in the selected mode. Trim a shorter selection first.')
 if(decoded.sampleRate!==44100){
  onProgress({phase:'read',message:'Resampling audio to 44.1 kHz…',progress:0})
  const offline=new OfflineAudioContext(2,Math.ceil(decoded.duration*44100),44100),node=offline.createBufferSource()
  node.buffer=decoded;node.connect(offline.destination);node.start();decoded=await offline.startRendering()
 }
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 if(mode==='fast')return await fastWorkerAttempt(decoded,onProgress,signal)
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
