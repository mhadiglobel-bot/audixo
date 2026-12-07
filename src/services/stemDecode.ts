export type StemPcmData={channelData:Float32Array[];sampleRate:number}
type NamedBlob=Blob&{name?:string}
type Decoder=(bytes:Uint8Array)=>Promise<StemPcmData>|StemPcmData
type Format='mp3'|'wav'|'flac'|'vorbis'|'opus'|'ogg'|'m4a'|'unknown'
const FALLBACK_MAX_BYTES=64*1024*1024

function ascii(bytes:Uint8Array,start:number,length:number){
 let value=''
 for(let i=start;i<Math.min(bytes.length,start+length);i++)value+=String.fromCharCode(bytes[i])
 return value
}
function detectFormat(file:NamedBlob,bytes:Uint8Array):Format{
 const name=(file.name||'').toLowerCase(),mime=(file.type||'').toLowerCase()
 const ext=name.split('.').pop()||''
 const head=new TextDecoder('latin1').decode(bytes.subarray(0,Math.min(bytes.length,65536)))
 if((ascii(bytes,0,4)==='RIFF'||ascii(bytes,0,4)==='RF64')&&ascii(bytes,8,4)==='WAVE')return'wav'
 if(head.startsWith('fLaC')||ext==='flac'||mime.includes('flac'))return'flac'
 if(head.startsWith('OggS')||ext==='ogg'||ext==='opus'||mime.includes('ogg')||mime.includes('opus')){
  if(head.includes('OpusHead')||ext==='opus'||mime.includes('opus'))return'opus'
  if(head.includes('vorbis'))return'vorbis'
  return'ogg'
 }
 if(head.startsWith('ID3')||(bytes[0]===255&&(bytes[1]&224)===224)||ext==='mp3'||mime.includes('mpeg'))return'mp3'
 if(ascii(bytes,4,4)==='ftyp'||ext==='m4a'||mime.includes('mp4'))return'm4a'
 if(ext==='wav'||mime.includes('wav'))return'wav'
 return'unknown'
}
function validate(decoded:StemPcmData,format:string):StemPcmData{
 if(!decoded||!Array.isArray(decoded.channelData)||!decoded.channelData.length)throw Error(format+' decoder returned no audio channels.')
 const frames=decoded.channelData[0]?.length||0
 if(!frames||decoded.channelData.some(ch=>!(ch instanceof Float32Array)||ch.length!==frames))throw Error(format+' decoder returned invalid or misaligned PCM samples.')
 if(!Number.isFinite(decoded.sampleRate)||decoded.sampleRate<8000||decoded.sampleRate>192000)throw Error(format+' decoder returned an invalid sample rate.')
 return decoded
}
async function run(bytes:Uint8Array,format:Exclude<Format,'ogg'|'m4a'|'unknown'>):Promise<StemPcmData>{
 let decode:Decoder
 switch(format){
  case'mp3':decode=(await import('@audio/decode-mp3')).default as Decoder;break
  case'wav':decode=(await import('@audio/decode-wav')).default as Decoder;break
  case'flac':decode=(await import('@audio/decode-flac')).default as Decoder;break
  case'vorbis':decode=(await import('@audio/decode-vorbis')).default as Decoder;break
  case'opus':decode=(await import('@audio/decode-opus')).default as Decoder;break
 }
 return validate(await decode(bytes),format)
}
export async function decodeStemAudioFallback(file:NamedBlob,signal?:AbortSignal):Promise<StemPcmData>{
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 if(file.size>FALLBACK_MAX_BYTES)throw Error('The alternate decoder is limited to 64 MB to protect browser memory. Re-export this source as MP3 or WAV at a smaller size.')
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(signal?.aborted)throw new DOMException('Cancelled','AbortError')
 const format=detectFormat(file,bytes)
 if(format==='m4a')throw Error('This M4A/AAC source is not supported by the bundled fallback decoder. Try exporting it as MP3 or WAV.')
 if(format==='unknown')throw Error('The source format could not be identified. Try a standard MP3, WAV, FLAC or OGG audio file.')
 if(format==='ogg'){
  const errors:string[]=[]
  for(const candidate of ['opus','vorbis'] as const){
   try{return await run(bytes,candidate)}catch(error){errors.push(error instanceof Error?error.message:String(error))}
  }
  throw Error('Neither the OGG Opus nor OGG Vorbis decoder could read this file: '+errors.join(' | '))
 }
 return run(bytes,format)
}
