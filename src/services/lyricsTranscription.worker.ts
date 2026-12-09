import type {RawWordCue,TranscriptionInput,TranscriptionProgress} from './lyricsTranscription'

import {env,pipeline} from '@huggingface/transformers'

env.allowLocalModels=true
env.allowRemoteModels=false
env.localModelPath=new URL('/lyrics-models/',self.location.origin).href
if(env.backends.onnx.wasm){
 env.backends.onnx.wasm.wasmPaths=new URL('/lyrics-runtime/',self.location.origin).href
 env.backends.onnx.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(4,navigator.hardwareConcurrency||1)):1
}
const model='whisper-base-64da572'
const notify=(progress:TranscriptionProgress)=>self.postMessage(progress)
self.onmessage=async(event:MessageEvent<TranscriptionInput>)=>{
 const {audio,language}=event.data
 let transcriber:any
 try{
  notify({phase:'loading',detail:'Loading the lyrics engine on this device…'})
  // Pin the CPU backend: a failed WebGPU init can poison the shared ONNX session.
  const init=async()=>{
   const files=new Map<string,{loaded:number;total:number}>()
   return pipeline('automatic-speech-recognition',model,{device:'wasm',dtype:'q8',progress_callback:(p:{status?:string;file?:string;loaded?:number;total?:number})=>{
    if(p.status!=='progress'||!p.file||!p.total)return
    files.set(p.file,{loaded:p.loaded||0,total:p.total})
    let loaded=0,total=0
    for(const file of files.values()){loaded+=file.loaded;total+=file.total}
    notify({phase:'loading',detail:'Downloading model assets on this device…',percent:Math.min(99,Math.round(loaded/total*100))})
   }})
  }
  transcriber=await init()
  notify({phase:'transcribing',detail:'Listening for vocals and identifying word timing…'})
  const settings={chunk_length_s:25,stride_length_s:4,task:'transcribe',language,max_new_tokens:300,no_repeat_ngram_size:4}
  const duration=audio.length/16000
  // Drop unaligned, silent, or visibly looping outputs rather than inventing
  // words to fill the gap. A segment fallback can provide real LINE cues.
  const candidates=(result:any,level:'word'|'line'):RawWordCue[]=>{
   const chunks:RawWordCue[]=Array.isArray(result?.chunks)?result.chunks:[]
   return chunks.filter(({text,timestamp})=>{
    const [start,end]=timestamp??[]
    const value=text?.trim()||''
    if(start==null||end==null||!Number.isFinite(start)||!Number.isFinite(end)||start<0||start>=duration||end<=start||!value||/(.)\1{5,}/u.test(value)||/(.{2,6})\1{4,}/u.test(value))return false
    const from=Math.max(0,Math.floor((start-.035)*16000)),to=Math.min(audio.length,Math.ceil((end+.035)*16000))
    for(let i=from;i<to;i+=4)if(Math.abs(audio[i])>.0006)return true
    return false
   }).map(c=>({...c,level}))
  }
  const result=await transcriber(audio,{...settings,return_timestamps:'word'})
  let timed=candidates(result,'word')
  if(!timed.length){
   notify({phase:'transcribing',detail:'Word timing was unavailable. Checking for reliable line timing…'})
   const phrases=await transcriber(audio,{...settings,return_timestamps:true})
   timed=candidates(phrases,'line')
  }
  self.postMessage({phase:'done',words:timed})
 }catch(error){console.warn('Local transcription failed:',error instanceof Error?error.message:'runtime error');self.postMessage({phase:'error',message:'The browser could not complete transcription. Check model access, free memory, and retry.'})}
 finally{try{await transcriber?.dispose?.()}catch{}}
}
