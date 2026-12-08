import {FFmpeg} from '@ffmpeg/ffmpeg'
import classWorkerURL from '@ffmpeg/ffmpeg/worker?worker&url'
import coreURL from '@ffmpeg/core?url'
import wasmURL from '@ffmpeg/core/wasm?url'

// Load the single-threaded encoder on demand. Only encoder assets are fetched;
// the intermediate media stays in this browser worker's virtual filesystem.
export async function convertLyricWebM(bytes:Uint8Array,signal:AbortSignal,onProgress:(value:number)=>void):Promise<Uint8Array>{
 const ffmpeg=new FFmpeg()
 const stop=()=>ffmpeg.terminate()
 signal.addEventListener('abort',stop,{once:true})
 ffmpeg.on('progress',({progress})=>{
  if(!signal.aborted&&Number.isFinite(progress))onProgress(81+Math.round(Math.max(0,Math.min(progress,1))*18))
 })
 try{
  signal.throwIfAborted()
  await ffmpeg.load({classWorkerURL,coreURL:new URL(coreURL,location.href).href,wasmURL:new URL(wasmURL,location.href).href},{signal})
  await ffmpeg.writeFile('lyrics.webm',bytes,{signal})
  const exit=await ffmpeg.exec(['-i','lyrics.webm','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart','lyrics.mp4'],-1,{signal})
  if(exit!==0)throw Error('The local MP4 conversion failed.')
  const output=await ffmpeg.readFile('lyrics.mp4','binary',{signal})
  if(typeof output==='string'||output.byteLength<1024)throw Error('The local MP4 encoder returned an empty file.')
  return new Uint8Array(output)
 }finally{
  signal.removeEventListener('abort',stop)
  ffmpeg.terminate()
 }
}
