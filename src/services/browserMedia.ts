import {MediaServiceError,outputName,type DirectStream,type MediaKind} from './media'
import {parseDirectMediaLink} from './directMediaUrl'

export type Progress={stage:string;percent?:number;bytes?:number}
export type LocalInfo={file:File;title:string;duration:number;height:number;mimeType:string;qualities:{value:string;label:string}[];audioAvailable:boolean}
const mobile=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
export const mp3MemoryCap=()=>mobile()?20*1024*1024:48*1024*1024
export const mp3DurationCap=()=>mobile()?160:420
export const mp4MemoryCap=()=>mobile()?80*1024*1024:220*1024*1024
export function localFileSupported(file:File){return /^(audio\/|video\/)/.test(file.type)||/\.(mp3|wav|m4a|aac|ogg|flac|webm|mp4)$/i.test(file.name)}
export function inspectLocalFile(file:File,signal?:AbortSignal):Promise<LocalInfo>{
 if(!localFileSupported(file))return Promise.reject(new MediaServiceError('Choose a supported audio or video file.','UNSUPPORTED_FILE'))
 const isVideo=file.type.startsWith('video/')||/\.(mp4|webm)$/i.test(file.name)
 const title=file.name.replace(/\.[^/.]+$/,'').trim()||'Local media'
 return new Promise((resolve,reject)=>{
  const media=document.createElement(isVideo?'video':'audio') as HTMLMediaElement
  const blobUrl=URL.createObjectURL(file)
  let settled=false
  const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);media.removeAttribute('src');media.load();URL.revokeObjectURL(blobUrl)}
  const finish=(error?:Error)=>{if(settled)return;settled=true;const duration=Number.isFinite(media.duration)?media.duration:0
   const height=media instanceof HTMLVideoElement?media.videoHeight:0;cleanup()
   if(error){reject(error);return}
   const validMp4=/\.mp4$/i.test(file.name)||file.type==='video/mp4'
   resolve({file,title,duration,height,mimeType:file.type,qualities:validMp4&&height>0?[{value:String(height),label:`${height}p`}]:[],audioAvailable:true})
  }
  const cancel=()=>finish(new DOMException('Cancelled','AbortError'))
  const timer=setTimeout(()=>finish(new MediaServiceError('Could not read media metadata. Try a different file.','UNSUPPORTED_FILE')),12000)
  media.preload='metadata';media.onloadedmetadata=()=>finish();media.onerror=()=>finish(new MediaServiceError('Your browser cannot decode this file type.','UNSUPPORTED_FILE'))
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return}
  media.src=blobUrl
 })
}
export function triggerBlobDownload(blob:Blob,filename:string){
 const href=URL.createObjectURL(blob),a=document.createElement('a');a.download=filename;a.href=href;a.style.display='none';document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(href),60_000)
}
export function downloadOriginalMp4(local:LocalInfo){
 if(!local.qualities.length)throw new MediaServiceError('This file has no confirmed MP4 video resolution.','QUALITY_UNAVAILABLE')
 triggerBlobDownload(local.file,outputName(local.title,'mp4'))
}
function safeDirect(stream:DirectStream){
 const direct=parseDirectMediaLink(stream.url)
 return !!direct&&((direct.kind==='mp4'&&stream.kind==='mp4')||(direct.kind==='mp3'&&stream.kind==='audio'))
}
function validatePayload(chunk:Uint8Array,mime:string,kind:MediaKind){
 if(chunk.length<12)return
 if(kind==='mp4'&&!Array.from(chunk.subarray(4,8)).every((n,i)=>n===[102,116,121,112][i]))throw new MediaServiceError('Source returned something other than an MP4 file.','WRONG_FILE_TYPE')
 if(kind==='mp3'&&/text\/html|application\/json/i.test(mime))throw new MediaServiceError('Source returned a webpage, not audio.','WRONG_FILE_TYPE')
}
export async function readDirectSource(stream:DirectStream,kind:MediaKind,signal:AbortSignal,onProgress:(p:Progress)=>void,filename:string):Promise<Blob|null>{
 if(!safeDirect(stream))throw new MediaServiceError('An invalid direct-media source was refused.','UNSAFE_SOURCE')
 const isMp4=kind==='mp4';const cap=isMp4?mp4MemoryCap():mp3MemoryCap()
 let handle:FileSystemFileHandle|null=null
 // Selecting the file destination MUST happen before the first await on the
 // click activation path. Keeps videos out of browser RAM on desktop Chrome.
 if(isMp4&&'showSaveFilePicker' in window){
  try{handle=await (window as any).showSaveFilePicker({suggestedName:filename,types:[{description:'MP4 video',accept:{'video/mp4':['.mp4']}}]}) as FileSystemFileHandle}
  catch(e){if((e as DOMException)?.name==='AbortError')throw new DOMException('Cancelled','AbortError')}
 }
 let response:Response
 onProgress({stage:'Connecting to original media source…'})
 try{response=await fetch(stream.url,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',signal})}
 catch(e){if(signal.aborted)throw e;throw new MediaServiceError('The media host did not permit direct browser access. Check that the file link is public and has not expired.','CORS_BLOCKED')}
 if(!response.ok||!response.body)throw new MediaServiceError(`Source returned HTTP ${response.status}. Analyze the video again.`,'SOURCE_UNAVAILABLE',response.status)
 const mime=response.headers.get('content-type')||stream.mimeType
 if(/text\/html|application\/json/i.test(mime))throw new MediaServiceError('The media source returned a page rather than audio or video.','WRONG_FILE_TYPE')
 const reported=Number(response.headers.get('content-length')||stream.contentLength||0)
 if(!handle&&reported>cap)throw new MediaServiceError(`This media exceeds the browser memory cap (${Math.floor(cap/1024/1024)} MB).`,'MEMORY_LIMIT')
 const reader=response.body.getReader();let destination:FileSystemWritableFileStream|null=null;const chunks:Uint8Array[]=[];let received=0;let signature=new Uint8Array(0)
 try{
  if(handle)destination=await handle.createWritable()
  let checked=false
  for(;;){if(signal.aborted)throw new DOMException('Cancelled','AbortError')
   const {value,done}=await reader.read();if(done)break;if(!value?.length)continue
   if(!checked){const prefix=value.subarray(0,Math.max(0,12-signature.length));const merged=new Uint8Array(signature.length+prefix.length);merged.set(signature);merged.set(prefix,signature.length);signature=merged;if(signature.length>=12){validatePayload(signature,mime,kind);checked=true}}
   received+=value.byteLength
   if(!destination&&received>cap)throw new MediaServiceError(`This file exceeds the browser memory cap (${Math.floor(cap/1024/1024)} MB).`,'MEMORY_LIMIT')
   if(destination)await destination.write(value);else chunks.push(value)
   onProgress({stage:isMp4?'Downloading direct MP4…':'Downloading audio to browser…',...(reported>0?{percent:Math.min(99,Math.round(received/reported*100))}:{}),bytes:received})
  }
  if(received===0)throw new MediaServiceError('No media bytes were received.','SOURCE_UNAVAILABLE')
  if(isMp4&&!checked)throw new MediaServiceError('Source output was not a valid MP4 file.','WRONG_FILE_TYPE')
  if(destination){await destination.close();destination=null;onProgress({stage:'Saved MP4 to your device',percent:100,bytes:received});return null}
  // The network transfer is complete, but an ordinary browser save has not been confirmed.
  onProgress({stage:'File ready in browser · save to device',percent:99,bytes:received})
  return new Blob(chunks as BlobPart[],{type:kind==='mp4'?'video/mp4':stream.mimeType})
 }catch(e){if(destination){try{await destination.abort()}catch{}}throw e}
 finally{void reader.cancel().catch(()=>{})}
}
export async function encodeMp3Local(blob:Blob,kbps:number,signal:AbortSignal,onProgress:(p:Progress)=>void):Promise<Blob>{
 if(blob.size>mp3MemoryCap())throw new MediaServiceError(`MP3 input is too large for safe browser encoding. Limit: ${Math.floor(mp3MemoryCap()/1048576)} MB.`,'MEMORY_LIMIT')
 if(![64,128,192,256,320].includes(kbps))throw new MediaServiceError('Choose a supported MP3 bitrate.','INVALID_BITRATE')
 if(signal.aborted)throw new DOMException('Cancelled','AbortError')
 onProgress({stage:'Decoding audio locally…'})
 const ctx=new AudioContext()
 let buffer:AudioBuffer
 try{buffer=await ctx.decodeAudioData(await blob.arrayBuffer())}
 catch{throw new MediaServiceError('Your browser cannot decode this audio codec. Try a supported MP3, M4A, WAV or WebM file.','UNSUPPORTED_CODEC')}
 finally{void ctx.close()}
 if(signal.aborted)throw new DOMException('Cancelled','AbortError')
 if(buffer.duration>mp3DurationCap())throw new MediaServiceError(`Audio exceeds the safe ${Math.floor(mp3DurationCap()/60)}-minute browser encoding limit.`,'MEMORY_LIMIT')
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./converter.worker.ts',import.meta.url),{type:'module'})
  let done=false
  const cleanup=()=>{worker.terminate();signal.removeEventListener('abort',cancel)}
  const fail=(e:Error)=>{if(done)return;done=true;cleanup();reject(e)}
  const cancel=()=>fail(new DOMException('Cancelled','AbortError'))
  signal.addEventListener('abort',cancel,{once:true})
  worker.onmessage=(event:MessageEvent<{type:'progress'|'done'|'error';percent?:number;blob?:Blob;message?:string}>)=>{
   const v=event.data
   if(v.type==='progress')onProgress({stage:`Encoding MP3 · ${kbps} kbps`,percent:v.percent})
   else if(v.type==='error')fail(new MediaServiceError(v.message||'MP3 encoding failed.','ENCODING_ERROR'))
   else if(v.type==='done'&&v.blob){done=true;cleanup();resolve(v.blob)}
  }
  worker.onerror=()=>fail(new MediaServiceError('MP3 encoder crashed. Try a shorter clip.','ENCODING_ERROR'))
  const channels=Array.from({length:Math.min(2,buffer.numberOfChannels)},(_,i)=>new Float32Array(buffer.getChannelData(i)))
  worker.postMessage({type:'encode',channels,sampleRate:buffer.sampleRate,kbps},channels.map(c=>c.buffer))
  if(signal.aborted)cancel()
 })
}

/** Read public, directly addressable MP4 metadata on the user's device.
 * This cannot extract a YouTube or Instagram watch-page URL.
 */
export async function inspectDirectMedia(link:{url:string;filename:string;kind:'mp3'|'mp4';mimeType:string},signal?:AbortSignal):Promise<{duration:number;qualities:{value:string;label:string}[]}>{
 if(link.kind==='mp3')return {duration:0,qualities:[]}
 return new Promise((resolve,reject)=>{
  const video=document.createElement('video')
  let done=false
  const finish=(error?:Error)=>{
   if(done)return;done=true
   clearTimeout(timer);signal?.removeEventListener('abort',cancel)
   const duration=Number.isFinite(video.duration)?video.duration:0
   const height=video.videoHeight
   video.pause();video.removeAttribute('src');video.load()
   if(error)reject(error)
   else if(height>0)resolve({duration,qualities:[{value:String(height),label:height+'p'}]})
   else reject(new MediaServiceError('The source resolution could not be verified.','UNSUPPORTED_FILE'))
  }
  const cancel=()=>finish(new DOMException('Cancelled','AbortError'))
  const timer=setTimeout(()=>finish(new MediaServiceError('Your browser could not load this direct MP4 URL. Check its public access.','SOURCE_UNAVAILABLE')),12000)
  video.preload='metadata'
  video.onloadedmetadata=()=>finish()
  video.onerror=()=>finish(new MediaServiceError('This direct MP4 is not playable by your browser.','UNSUPPORTED_FILE'))
  signal?.addEventListener('abort',cancel,{once:true})
  if(signal?.aborted){cancel();return}
  video.src=link.url
 })
}

/**
 * Remote social conversion still happens on the AUDIXO Vercel media service.
 * This reads its SAME-ORIGIN response in the browser to expose real transfer
 * bytes. Never buffer an unbounded response in Chrome memory.
 */
export async function chooseServerSaveDestination(filename:string,kind:MediaKind):Promise<FileSystemFileHandle|null>{
 const browser=window as Window&{showSaveFilePicker?:(options:unknown)=>Promise<FileSystemFileHandle>}
 const picker=browser.showSaveFilePicker
 if(!window.isSecureContext||typeof picker!=='function')return null
 try{
  return await browser.showSaveFilePicker!({suggestedName:filename,types:[{description:kind.toUpperCase()+' media',accept:{[kind==='mp3'?'audio/mpeg':'video/mp4']:[kind==='mp3'?'.mp3':'.mp4']}}]})
 }catch(error){
  if((error as Error)?.name==='AbortError')throw new DOMException('Cancelled','AbortError')
  return null
 }
}

export async function streamSameOriginMedia(href:string,kind:MediaKind,signal:AbortSignal,onProgress:(progress:Progress)=>void,saveHandle:FileSystemFileHandle|null=null):Promise<Blob|null>{
 const parsed=new URL(href,window.location.origin)
 if(parsed.origin!==window.location.origin||parsed.pathname!=='/api/media'||parsed.searchParams.get('action')!=='file'||!parsed.searchParams.get('token'))
  throw new MediaServiceError('Refused an invalid or external media download link.','UNSAFE_SOURCE')
 if(signal.aborted)throw new DOMException('Cancelled','AbortError')
 onProgress({stage:'Connecting to AUDIXO media stream…'})
 let response:Response
 try{response=await fetch(parsed.toString(),{method:'GET',cache:'no-store',credentials:'same-origin',redirect:'error',signal})}
 catch(error){if(signal.aborted)throw error;throw new MediaServiceError('The media stream is unavailable. Try again.','NETWORK_ERROR')}
 if(!response.ok){
  const details=await response.json().catch(()=>null) as {error?:string}|null
  throw new MediaServiceError(details?.error||'The media source refused this download.','DOWNLOAD_FAILED',response.status)
 }
 const mime=(response.headers.get('content-type')||'').toLowerCase()
 const expected=kind==='mp3'?'audio/mpeg':'video/mp4'
 if(!mime.startsWith(expected)||!response.body)throw new MediaServiceError('The media endpoint did not return the requested '+kind.toUpperCase()+' file.','WRONG_FILE_TYPE')
 const length=Number(response.headers.get('content-length')||0)
 const limit=kind==='mp3'?mp3MemoryCap():mp4MemoryCap()
 if(!saveHandle&&length>limit)throw new MediaServiceError('This file requires the browser native download path on this device.','STREAM_TOO_LARGE')
 const reader=response.body.getReader()
 const chunks:Uint8Array[]=[]
 let writer:FileSystemWritableFileStream|null=null,bytes=0,lastUpdate=0,head=new Uint8Array(0)
 try{
  if(saveHandle)writer=await saveHandle.createWritable()
  for(;;){
   if(signal.aborted)throw new DOMException('Cancelled','AbortError')
   const {value,done}=await reader.read()
   if(done)break
   if(!value?.byteLength)continue
   bytes+=value.byteLength
   if(head.length<64){const prefix=value.subarray(0,64-head.length);const next=new Uint8Array(head.length+prefix.length);next.set(head);next.set(prefix,head.length);head=next}
   if(!writer&&bytes>limit)throw new MediaServiceError('This file requires the browser native download path on this device.','STREAM_TOO_LARGE')
   if(writer)await writer.write(value)
   else chunks.push(value)
   const now=performance.now()
   if(now-lastUpdate>90){
    onProgress({stage:'Downloading '+kind.toUpperCase()+' to your device…',bytes,...(length>0?{percent:Math.min(99,Math.round(bytes/length*100))}:{})})
    lastUpdate=now
   }
  }
  if(bytes<256)throw new MediaServiceError('The media stream ended without a valid media file.','INCOMPLETE_FILE')
  if(length>0&&bytes!==length)throw new MediaServiceError('The media transfer was incomplete ('+bytes+' of '+length+' bytes).','INCOMPLETE_FILE')
  const validMp3=kind==='mp3'&&(head[0]===73&&head[1]===68&&head[2]===51||head[0]===255&&(head[1]&224)===224)
  const validMp4=kind==='mp4'&&head[4]===102&&head[5]===116&&head[6]===121&&head[7]===112
  if(!validMp3&&!validMp4)throw new MediaServiceError('The server returned invalid '+kind.toUpperCase()+' data. Nothing was saved.','WRONG_FILE_TYPE')
  if(writer){
   // Only a successfully closed native file writer confirms actual disk save.
   await writer.close();writer=null
   onProgress({stage:'Saved to your device',percent:100,bytes})
   return null
  }
  // After a fetch completes the browser may still block the simulated anchor.
  // Keep the file ready for an explicit user-initiated Save action.
  onProgress({stage:'File ready in browser · save to device',percent:99,bytes})
  return new Blob(chunks as BlobPart[],{type:expected})
 }catch(error){if(writer){try{await writer.abort()}catch{}}throw error}
 finally{void reader.cancel().catch(()=>{})}
}
