/** Browser-first AUDIXO smoke: no AI model and no remote social-page extraction. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
const RATE=44100,FRAMES=RATE*2
const wav=Buffer.alloc(44+FRAMES*4)
const label=(offset,s)=>wav.write(s,offset,'ascii')
label(0,'RIFF');wav.writeUInt32LE(36+FRAMES*4,4)
label(8,'WAVE');label(12,'fmt ');wav.writeUInt32LE(16,16)
wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22)
wav.writeUInt32LE(RATE,24);wav.writeUInt32LE(RATE*4,28)
wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34)
label(36,'data');wav.writeUInt32LE(FRAMES*4,40)
for(let i=0;i<FRAMES;i++){
 const t=i/RATE,amp=.25*Math.sin(2*Math.PI*220*t)+.17*Math.sin(2*Math.PI*105*t)+.05*Math.sin(2*Math.PI*3100*t)
 const sample=Math.max(-32768,Math.min(32767,Math.round(amp*32767)))
 wav.writeInt16LE(sample,44+4*i)
 wav.writeInt16LE(sample,46+4*i)
}
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'audixo-browser-first-'))
const wavFile=path.join(tmp,'test.wav'),mp3File=path.join(tmp,'test.mp3')
await fs.writeFile(wavFile,wav)
execFileSync(ffmpegPath,['-hide_banner','-loglevel','error','-y','-i',wavFile,'-b:a','128k',mp3File])
const mp3=await fs.readFile(mp3File)
const mp4File=path.join(tmp,'direct-video.mp4')
execFileSync(ffmpegPath,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=black:s=1280x800:r=25','-i',wavFile,'-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-t','1','-movflags','+faststart',mp4File])
const mp4=await fs.readFile(mp4File)
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
const page=await browser.newPage({acceptDownloads:true})
// Run download-stream fallback without an OS save-file picker in headless CI.
await page.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:undefined}))
const errors=[],modelRequests=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('request',r=>{if(/huggingface|htdemucs_embedded\.onnx/i.test(r.url()))modelRequests.push(r.url())})
async function openPage(route){
 let last
 for(let i=0;i<45;i++){
  try{const res=await page.goto('http://127.0.0.1:4173'+route,{waitUntil:'domcontentloaded',timeout:15000});if(res?.ok())return}
  catch(e){last=e}
  await new Promise(resolve=>setTimeout(resolve,1000))
 }
 throw last||new Error('AUDIXO preview server did not open')
}
try{
 await openPage('/tools/vocals')
 await page.locator('input[type="file"][accept*="audio"]').setInputFiles({name:'fast-mix.wav',mimeType:'audio/wav',buffer:wav})
 await page.getByRole('button',{name:/Extract five layers/}).click()
 await page.locator('.ax78-results-heading h2').waitFor({state:'visible',timeout:90_000})
 assert.equal(modelRequests.length,0,'Fast mode must not request AI models')
 const tracks=await page.evaluate(async()=>{
  const sources=Array.from(document.querySelectorAll('.ax78-stem-lane audio'))
  return await Promise.all(sources.map(async audio=>{
   const blob=await (await fetch(audio.src)).blob(),buffer=await blob.arrayBuffer(),view=new DataView(buffer)
   return {size:blob.size,sampleRate:view.getUint32(24,true),frames:view.getUint32(40,true)/4,header:String.fromCharCode(...new Uint8Array(buffer.slice(0,4)))}
  }))
 })
 assert.equal(tracks.length,5,'Five playable local filtered tracks required')
 for(const t of tracks){assert.equal(t.header,'RIFF');assert.equal(t.sampleRate,44100);assert.equal(t.frames,FRAMES);assert.equal(t.size,44+FRAMES*4)}
 console.log('FAST VOCALS BROWSER PASS',JSON.stringify(tracks))
 await openPage('/tools/social-video-downloader')
 await page.locator('input[type="file"][accept*="audio"]').setInputFiles({name:'local-test.wav',mimeType:'audio/wav',buffer:wav})
 await page.getByText('LOCAL FILE',{exact:false}).waitFor({state:'visible',timeout:25_000})
 const savedLocal=page.waitForEvent('download',{timeout:75_000})
 await page.getByRole('button',{name:/Download MP3/}).click()
 const localDownload=await savedLocal
 assert(localDownload.suggestedFilename().endsWith('.mp3'))
 console.log('SOCIAL LOCAL MP3 PASS',localDownload.suggestedFilename())
 await openPage('/tools/social-video-downloader')
 await page.route('https://files.example.org/media/demotrack.mp3',route=>route.fulfill({status:200,contentType:'audio/mpeg',headers:{'access-control-allow-origin':'*','content-length':String(mp3.length)},body:mp3}))
 await page.getByRole('textbox',{name:/Social media video URL/}).fill('https://files.example.org/media/demotrack.mp3')
 await page.getByRole('button',{name:/Analyze/}).click()
 await page.getByText('Browser direct',{exact:false}).first().waitFor({state:'visible',timeout:25_000})
 const saving=page.waitForEvent('download',{timeout:60_000})
 await page.getByRole('button',{name:/Download original MP3/}).click()
 const directDownload=await saving
 assert(directDownload.suggestedFilename().endsWith('.mp3'))
 console.log('DIRECT HTTPS MP3 BROWSER PASS',directDownload.suggestedFilename())
 await openPage('/tools/social-video-downloader')
 await page.route('https://files.example.org/media/test-800p.mp4',route=>route.fulfill({status:200,contentType:'video/mp4',headers:{'access-control-allow-origin':'*','content-length':String(mp4.length)},body:mp4}))
 await page.getByRole('textbox',{name:/Social media video URL/}).fill('https://files.example.org/media/test-800p.mp4')
 await page.getByRole('button',{name:/Analyze/}).click()
 await page.locator('input[aria-label="MP4 source resolution"]').waitFor({state:'attached',timeout:25_000})
 const mp4Save=page.waitForEvent('download',{timeout:60_000})
 await page.getByRole('button',{name:/Download MP4/}).click()
 const mp4Download=await mp4Save
 assert(mp4Download.suggestedFilename().endsWith('.mp4'))
 console.log('DIRECT NONSTANDARD 800P MP4 BROWSER PASS',mp4Download.suggestedFilename())
 assert.equal(modelRequests.length,0)
 assert.deepEqual(errors,[],'No browser script errors expected')
}catch(error){console.error('BROWSER-FIRST SMOKE FAILED',error,errors);await page.screenshot({path:'browser-first-failure.png',fullPage:true}).catch(()=>{});process.exitCode=1}
finally{await browser.close();await fs.rm(tmp,{recursive:true,force:true})}
