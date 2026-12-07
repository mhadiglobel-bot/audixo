const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {File}=require('node:buffer')
const ts=require('typescript')
const ffmpeg=require('ffmpeg-static')
const {pathToFileURL}=require('node:url')

;(async()=>{
 assert(ffmpeg,'ffmpeg-static binary is required for decoder fixtures')
 const root=process.cwd(),temp=await fs.mkdtemp(path.join(os.tmpdir(),'audixo-stem-decode-'))
 const modulePath=path.join(root,'src/services/.stemDecode-test.mjs')
 try{
  const source=await fs.readFile(path.join(root,'src/services/stemDecode.ts'),'utf8')
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
  await fs.writeFile(modulePath,compiled)
  const {decodeStemAudioFallback}=await import(pathToFileURL(modulePath).href+'?test='+Date.now())
  const wav=path.join(temp,'source.wav')
  execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=1','-ac','2','-c:a','pcm_s16le',wav],{stdio:'pipe'})
  const variants=[
   {name:'test.mp3',mime:'audio/mpeg',args:['-c:a','libmp3lame','-b:a','128k']},
   {name:'test.flac',mime:'audio/flac',args:['-c:a','flac']},
   {name:'test.ogg',mime:'audio/ogg',args:['-c:a','libvorbis','-q:a','3']},
   {name:'test.opus',mime:'audio/opus',args:['-c:a','libopus','-b:a','96k','-f','opus']}
  ]
  const cases=[{name:'test.wav',mime:'audio/wav',file:wav}]
  for(const variant of variants){
   const out=path.join(temp,variant.name)
   execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',wav,...variant.args,out],{stdio:'pipe'})
   cases.push({...variant,file:out})
  }
  for(const item of cases){
   const bytes=await fs.readFile(item.file),file=new File([bytes],item.name,{type:item.mime})
   const decoded=await decodeStemAudioFallback(file)
   assert(decoded.channelData.length>=1,item.name+' should return at least one channel')
   assert(decoded.channelData[0].length>0,item.name+' should return PCM samples')
   assert(decoded.sampleRate>=8000,item.name+' should return a valid sample rate')
   let energy=0;for(let i=0;i<decoded.channelData[0].length;i+=64)energy+=Math.abs(decoded.channelData[0][i])
   assert(energy>0,item.name+' should contain non-silent samples')
   console.log('DECODED',item.name,decoded.sampleRate+' Hz',decoded.channelData.length+' ch',decoded.channelData[0].length+' frames')
  }
  await assert.rejects(()=>decodeStemAudioFallback(new File([Buffer.from('not audio')],'broken.mp3',{type:'audio/mpeg'})),/decoder|MP3|format/i)
  console.log('STEM AUDIO DECODER PASS: MP3, WAV, FLAC, OGG/Vorbis and OGG/Opus local fallback')
 }finally{
  await fs.rm(temp,{recursive:true,force:true})
  await fs.rm(modulePath,{force:true})
 }
})().catch(error=>{console.error(error);process.exitCode=1})
