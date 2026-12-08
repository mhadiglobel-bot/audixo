import type {RawWordCue,TranscriptionProgress} from './lyricsTranscription'

import {env,pipeline} from '@huggingface/transformers'

env.allowLocalModels=false
if(env.backends.onnx.wasm){
 env.backends.onnx.wasm.wasmPaths=new URL('/lyrics-runtime/',self.location.origin).href
 env.backends.onnx.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(4,navigator.hardwareConcurrency||1)):1
}
const model='Xenova/whisper-tiny'
const notify=(progress:TranscriptionProgress)=>self.postMessage(progress)
self.onmessage=async(event:MessageEvent<Float32Array>)=>{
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
  const result=await transcriber(event.data,{return_timestamps:'word',chunk_length_s:26,stride_length_s:4,task:'transcribe'})
  const words:RawWordCue[]=Array.isArray(result?.chunks)?result.chunks:[]
  self.postMessage({phase:'done',words})
 }catch(error){console.warn('Local transcription failed:',error instanceof Error?error.message:'runtime error');self.postMessage({phase:'error',message:'The browser could not complete transcription. Check model access, free memory, and retry.'})}
 finally{try{await transcriber?.dispose?.()}catch{}}
}
