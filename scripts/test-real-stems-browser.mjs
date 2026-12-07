/**
 * Full browser integration: force the native Web Audio decoder to reject once,
 * then prove the local codec fallback and real Demucs model produce five WAVs.
 * Run against Vite preview, not dev: Vite's first dependency optimization reload
 * otherwise discards the selected File before extraction starts.
 */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const require=createRequire(import.meta.url),ffmpeg=require('ffmpeg-static')
assert(ffmpeg,'ffmpeg-static is required to prepare the MP3 test source')
const temp=await mkdtemp(path.join(os.tmpdir(),'audixo-real-stems-'))
const wavPath=path.join(temp,'source.wav'),mp3Path=path.join(temp,'source.mp3')
const RATE=44100,SECONDS=2,frames=RATE*SECONDS
const wav=Buffer.alloc(44+frames*4)
const label=(at,name)=>wav.write(name,at,'ascii')
label(0,'RIFF');wav.writeUInt32LE(36+frames*4,4);label(8,'WAVE')
label(12,'fmt ');wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22)
wav.writeUInt32LE(RATE,24);wav.writeUInt32LE(RATE*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34)
label(36,'data');wav.writeUInt32LE(frames*4,40)
for(let i=0;i<frames;i++){
 const t=i/RATE,kick=Math.sin(2*Math.PI*95*t)*Math.exp(-(t%0.5)*22)*.25
 const v=kick+Math.sin(2*Math.PI*440*t)*.15+Math.sin(2*Math.PI*880*t)*.075
 const sample=Math.round(Math.max(-.95,Math.min(.95,v))*32767)
 wav.writeInt16LE(sample,44+i*4);wav.writeInt16LE(sample,44+i*4+2)
}
await (await import('node:fs/promises')).writeFile(wavPath,wav)
execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',wavPath,'-c:a','libmp3lame','-b:a','192k',mp3Path],{stdio:'pipe'})
const source=await readFile(mp3Path)
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'})
const page=await context.newPage()
page.setDefaultTimeout(30000)
const logs=[]
page.on('pageerror',err=>logs.push('PAGEERROR '+err.message))
page.on('console',m=>{if(m.type()==='error')logs.push('CONSOLE '+m.text())})
page.on('requestfailed',r=>logs.push('REQUESTFAILED '+r.url()+' '+(r.failure()?.errorText||'')))
try{
 await page.addInitScript(()=>{
  const proto=window.AudioContext?.prototype
  if(!proto)return
  const native=proto.decodeAudioData
  let forced=false
  proto.decodeAudioData=function(...args){
   if(!forced){forced=true;return Promise.reject(new DOMException('Forced native decode failure to verify codec fallback','EncodingError'))}
   return native.apply(this,args)
  }
 })
 let ready=false
 for(let n=0;n<60;n++){
  try{const response=await page.goto('http://127.0.0.1:4173/tools/vocals',{waitUntil:'domcontentloaded',timeout:15000});if(response?.ok()){ready=true;break}}catch{}
  await new Promise(resolve=>setTimeout(resolve,1000))
 }
 assert(ready,'Vite preview did not start')
 await page.locator('.ax25-stem-launch').waitFor({state:'visible'})
 const input=page.locator('input[type="file"][accept*="audio"]')
 await input.setInputFiles({name:'ai-stem-smoke.mp3',mimeType:'audio/mpeg',buffer:source})
 await page.locator('.ax75-selected-audio').waitFor({state:'visible',timeout:15000})
 const extract=page.getByRole('button',{name:/Extract five layers/i})
 assert(await extract.isEnabled(),'The real MP3 file must be selected before extraction')
 await extract.click()
 await page.getByText(/trying a compatible local codec decoder/i).waitFor({state:'visible',timeout:30000})
 const outcome=await Promise.race([
  page.locator('.ax78-results-heading h2').waitFor({state:'visible',timeout:25*60*1000}).then(()=>'ok'),
  page.locator('.ax25-stem-message.ax-stem-error').waitFor({state:'visible',timeout:25*60*1000}).then(()=>'error')
 ])
 if(outcome!=='ok')throw Error('REAL_DEMUCS_FAILED: '+await page.locator('.ax25-stem-message.ax-stem-error').innerText())
 const result=await page.evaluate(async()=>{
  const els=[...document.querySelectorAll('.ax78-stem-lane audio')]
  return Promise.all(els.map(async el=>{
   const response=await fetch(el.src),blob=await response.blob(),content=await blob.arrayBuffer(),dv=new DataView(content)
   const ascii=(from,n)=>String.fromCharCode(...new Uint8Array(content,from,n))
   const pcm=new Int16Array(content.slice(44));let energy=0,hash=2166136261
   for(let i=0;i<pcm.length;i+=37){energy+=Math.abs(pcm[i]);hash=Math.imul(hash^(pcm[i]&65535),16777619)}
   return {size:blob.size,container:ascii(0,4),format:ascii(8,4),rate:dv.getUint32(24,true),channels:dv.getUint16(22,true),bits:dv.getUint16(34,true),samples:dv.getUint32(40,true)/4,energy,hash:hash>>>0}
  }))
 })
 assert.equal(result.length,5,'Real Demucs must provide five independent playable stems')
 for(const [i,track] of result.entries()){
  assert.equal(track.container,'RIFF','Stem '+i+' WAV container')
  assert.equal(track.format,'WAVE','Stem '+i+' WAV format')
  assert.equal(track.rate,RATE,'Stem '+i+' sample rate')
  assert.equal(track.channels,2,'Stem '+i+' stereo')
  assert.equal(track.bits,16,'Stem '+i+' PCM bit depth')
  assert.equal(track.samples,frames,'Stem '+i+' exact source duration')
  assert.equal(track.size,44+frames*4,'Stem '+i+' exact WAV byte length')
 }
 assert(result.some(x=>x.energy>0),'The real model returned only silent stems')
 assert(new Set(result.map(x=>x.hash)).size>1,'The model output must contain distinct stem audio')
 console.log('REAL DEMUCS + CODEC FALLBACK SMOKE PASSED',JSON.stringify(result))
}catch(error){
 console.error('REAL DEMUCS + CODEC FALLBACK SMOKE FAILED',error)
 console.error('Progress:',await page.locator('.ax25-stem-progress').innerText().catch(()=>'no active progress'))
 console.error('Page errors:',logs.slice(-40).join('\n'))
 await page.screenshot({path:'real-stems-failed.png',fullPage:true,timeout:15000}).catch(()=>{})
 process.exitCode=1
}finally{
 await context.close().catch(()=>{})
 await browser.close().catch(()=>{})
 await rm(temp,{recursive:true,force:true})
}
