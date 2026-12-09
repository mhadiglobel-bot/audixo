import type {RawWordCue,SpokenLanguage,TranscriptionInput,TranscriptionProgress} from './lyricsTranscription'
import {cropModelCues,lyricLanguageNames,spokenLanguages} from './lyricsSignal'
import {env,pipeline,Tensor} from '@huggingface/transformers'

env.allowLocalModels=true
env.allowRemoteModels=false
env.localModelPath=new URL('/lyrics-models/',self.location.origin).href
if(env.backends.onnx.wasm){
 env.backends.onnx.wasm.wasmPaths=new URL('/lyrics-runtime/',self.location.origin).href
 env.backends.onnx.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(4,navigator.hardwareConcurrency||1)):1
}
const model='whisper-base-64da572'
const notify=(progress:TranscriptionProgress)=>self.postMessage(progress)
const options={task:'transcribe',max_new_tokens:245,no_repeat_ngram_size:4}
const rate=16000

async function detectLanguage(engine:any,audio:Float32Array):Promise<SpokenLanguage>{
 const supported=spokenLanguages
 const table=engine.model.generation_config?.lang_to_id
 const startId=engine.model.generation_config?.decoder_start_token_id
 if(!table||!startId)return 'hi'
 const scores=supported.map(()=>0), total=audio.length/rate
 // Skip part of a possible music-only intro and sample twice on longer songs.
 const windows=total<18?[0]:[Math.min(6,total-14),Math.min(Math.max(12,total*.42),total-14)]
 for(const from of [...new Set(windows)]){
  const features=await engine.processor(audio.subarray(Math.floor(from*rate),Math.ceil((from+14)*rate)))
  const decoder_input_ids=new Tensor('int64',BigInt64Array.of(BigInt(startId)),[1,1])
  const result=await engine.model({input_features:features.input_features,decoder_input_ids})
  supported.forEach((lang,i)=>{
   const score=Number(result.logits.data[table['<|'+lang+'|>']])
   scores[i]+=Number.isFinite(score)?score:-100
  })
 }
 return supported[scores.indexOf(Math.max(...scores))]||'hi'
}
const cueList=(r:any):RawWordCue[]=>Array.isArray(r?.chunks)?r.chunks:[]
const time=(seconds:number)=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')

self.onmessage=async(event:MessageEvent<TranscriptionInput>)=>{
 const {audio,language}=event.data
 let transcriber:any
 try{
  notify({phase:'loading',detail:'Preparing the lyrics engine on your device…'})
  const files=new Map<string,{loaded:number;total:number}>()
  transcriber=await pipeline('automatic-speech-recognition',model,{device:'wasm',dtype:'q8',progress_callback:(p:{status?:string;file?:string;loaded?:number;total?:number})=>{
   if(p.status!=='progress'||!p.file||!p.total)return
   files.set(p.file,{loaded:p.loaded||0,total:p.total})
   let loaded=0,total=0
   for(const file of files.values()){loaded+=file.loaded;total+=file.total}
   notify({phase:'loading',detail:'Downloading the on-device model…',percent:Math.min(99,Math.round(loaded/total*100))})
  }})
  notify({phase:'transcribing',detail:language==='auto'?'Checking which language best matches the vocals…':'Listening for vocals…',percent:0})
  const spoken=language==='auto'?await detectLanguage(transcriber,audio).catch(()=> 'hi' as const):language
  const duration=audio.length/rate, words:RawWordCue[]=[]
  const window=16, padding=3
  for(let start=0;start<duration;start+=window){
   const until=Math.min(duration,start+window)
   const from=Math.max(0,start-padding),to=Math.min(duration,until+padding)
   const clip=audio.subarray(Math.round(from*rate),Math.round(to*rate))
   const settings={...options,language:spoken}
   const detected=await transcriber(clip,{...settings,return_timestamps:'word'})
   let cues=cropModelCues(cueList(detected),clip,from,start,until,'word')
   if(!cues.length){
    const phrases=await transcriber(clip,{...settings,return_timestamps:true})
    cues=cropModelCues(cueList(phrases),clip,from,start,until,'line')
   }
   words.push(...cues)
   notify({phase:'transcribing',detail:lyricLanguageNames[spoken]+' · checked '+time(until)+' of '+time(duration),percent:Math.round(until/duration*100)})
  }
  self.postMessage({phase:'done',words})
 }catch(error){console.warn('Local transcription failed:',error instanceof Error?error.message:'runtime error');self.postMessage({phase:'error',message:'The lyrics engine could not finish on this device. Try a shorter clip or import a timed .LRC.'})}
 finally{try{await transcriber?.dispose?.()}catch{}}
}
