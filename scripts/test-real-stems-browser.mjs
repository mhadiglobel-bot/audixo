/**
 * Real ONNX/ORT integration smoke. Runs in GitHub Actions with Chromium.
 * No fake layers, mock worker, or stub model are permitted here.
 */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const RATE=44100,SECONDS=2,frames=RATE*SECONDS
const bytes=Buffer.alloc(44+frames*4)
const label=(at,name)=>bytes.write(name,at,'ascii')
label(0,'RIFF');bytes.writeUInt32LE(36+frames*4,4);label(8,'WAVE')
label(12,'fmt ');bytes.writeUInt32LE(16,16)
bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22)
bytes.writeUInt32LE(RATE,24);bytes.writeUInt32LE(RATE*4,28)
bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34)
label(36,'data');bytes.writeUInt32LE(frames*4,40)
for(let i=0;i<frames;i++){
 const t=i/RATE
 // Synthetic mix with a bass fundamental, harmonic tone and drum-like attack.
 const kick=Math.sin(2*Math.PI*95*t)*Math.exp(-(t%0.5)*22)*.25
 const mid=Math.sin(2*Math.PI*440*t)*.15
 const high=Math.sin(2*Math.PI*880*t)*.075
 const v=Math.min(.95,Math.max(-.95,kick+mid+high))
 const sample=Math.round(v*32767)
 bytes.writeInt16LE(sample,44+i*4)
 bytes.writeInt16LE(sample,44+i*4+2)
}

const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
const context=await browser.newContext({acceptDownloads:true})
const page=await context.newPage()
page.setDefaultTimeout(30000)
const logs=[]
page.on('pageerror',err=>logs.push('PAGEERROR '+err.message))
page.on('console',m=>{if(m.type()==='error')logs.push('CONSOLE '+m.text())})
try{
 let ready=false
 for(let n=0;n<60;n++){
  try{const response=await page.goto('http://127.0.0.1:5173/tools/vocals',{waitUntil:'domcontentloaded',timeout:15000});if(response?.ok()){ready=true;break}}catch{}
  await new Promise(resolve=>setTimeout(resolve,1000))
 }
 assert(ready,'Local AUDIXO test site failed to start')
 await page.locator('input[type="file"][accept*="audio"]').setInputFiles({name:'ai-stem-smoke.wav',mimeType:'audio/wav',buffer:bytes})
 await page.getByRole('button',{name:/Extract five layers/i}).click()
 const outcome=await Promise.race([
  page.locator('.ax78-results-heading h2').waitFor({state:'visible',timeout:900000}).then(()=>'ok'),
  page.locator('.ax25-stem-message.ax-stem-error').waitFor({state:'visible',timeout:900000}).then(()=>'error')
 ])
 if(outcome!=='ok')throw Error('REAL_DEMUCS_FAILED: '+await page.locator('.ax25-stem-message.ax-stem-error').innerText())
 const result=await page.evaluate(async()=>{
  const els=[...document.querySelectorAll('.ax78-stem-lane audio')]
  return Promise.all(els.map(async el=>{
   const response=await fetch(el.src),blob=await response.blob()
   const content=await blob.arrayBuffer(),dv=new DataView(content)
   const ascii=(from,n)=>String.fromCharCode(...new Uint8Array(content,from,n))
   const pcm= new Int16Array(content.slice(44))
   let energy=0
   for(let i=0;i<pcm.length;i+=128)energy+=Math.abs(pcm[i])
   return {mime:blob.type,size:blob.size,container:ascii(0,4),format:ascii(8,4),rate:dv.getUint32(24,true),channels:dv.getUint16(22,true),bits:dv.getUint16(34,true),samples:dv.getUint32(40,true)/4,energy,first:Array.from(new Uint8Array(content.slice(44,300))).join(',')}
  }))
 })
 assert.equal(result.length,5,'Real Demucs must provide five independent playable stems')
 for(const [i,track] of result.entries()){
  assert.equal(track.container,'RIFF','Track '+i+' WAV container')
  assert.equal(track.format,'WAVE','Track '+i+' WAV format')
  assert.equal(track.rate,RATE,'Track '+i+' sample rate')
  assert.equal(track.channels,2,'Track '+i+' stereo')
  assert.equal(track.bits,16,'Track '+i+' PCM bit depth')
  assert.equal(track.samples,frames,'Track '+i+' exact duration')
  assert.equal(track.size,44+frames*4,'Track '+i+' WAV file size')
 }
 assert(result.some(x=>x.energy>0),'Real model returned only silent output')
 assert(new Set(result.map(x=>x.first)).size>1,'Real model produced duplicate tracks')
 console.log('REAL DEMUCS SMOKE PASSED',JSON.stringify(result.map(({first,...r})=>r)))
}catch(error){
 console.error('REAL DEMUCS SMOKE FAILED',error)
 console.error(logs.slice(-30).join('\n'))
 await page.screenshot({path:'real-stems-failed.png',fullPage:true,timeout:15000}).catch(()=>{})
 process.exitCode=1
}finally{
 await context.close().catch(()=>{})
 await browser.close().catch(()=>{})
}
