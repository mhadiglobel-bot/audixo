/** Only model/runtime assets are fetched; waveform samples never leave this browser. */
export type SpokenLanguage='mr'|'hi'|'ur'|'pa'|'en'|'es'|'fr'|'ar'|'pt'
export type LyricLanguage='auto'|SpokenLanguage
export type TranscriptionInput={audio:Float32Array;language:LyricLanguage}
export type RawWordCue={text:string;timestamp:[number|null,number|null];level?:'word'|'line'}
export type TranscriptionProgress={phase:'loading'|'transcribing';detail:string;percent?:number}
type WorkerReply=TranscriptionProgress|{phase:'done';words:RawWordCue[]}|{phase:'error';message:string}

export function transcribeLyrics(audio:Float32Array,language:LyricLanguage,signal:AbortSignal,onProgress:(progress:TranscriptionProgress)=>void):Promise<RawWordCue[]>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new DOMException('Cancelled','AbortError'));return}
  const worker=new Worker(new URL('./lyricsTranscription.worker.ts',import.meta.url),{type:'module'})
  const abort=()=>settle(()=>reject(new DOMException('Cancelled','AbortError')))
  const deadline=setTimeout(()=>settle(()=>reject(new Error('Lyrics could not finish within the time limit on this device. Try a shorter clip or retry in Chrome or Edge.'))),10*60*1000)
  function settle(done:()=>void){clearTimeout(deadline);signal.removeEventListener('abort',abort);worker.terminate();done()}
  signal.addEventListener('abort',abort,{once:true})
  worker.onerror=()=>settle(()=>reject(new Error('The local lyrics engine could not start. Check your connection and retry.')))
  worker.onmessage=(event:MessageEvent<WorkerReply>)=>{
   const data=event.data
   if(data.phase==='done'){settle(()=>resolve(data.words));return}
   if(data.phase==='error'){settle(()=>reject(new Error(data.message)));return}
   onProgress(data)
  }
  try{worker.postMessage({audio,language} satisfies TranscriptionInput,[audio.buffer])}catch(error){settle(()=>reject(error))}
 })
}
