/** Real Chromium contract for responsive quality rails and honest progress. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)('playwright')
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'audixo-social-quality-'))
const wav=path.join(tmp,'sample.wav'),mp3File=path.join(tmp,'sample.mp3')
execFileSync(process.env.FFMPEG_PATH||ffmpegPath,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','pcm_s16le',wav])
execFileSync(process.env.FFMPEG_PATH||ffmpegPath,['-hide_banner','-loglevel','error','-y','-i',wav,'-b:a','64k',mp3File])
const mp3=await fs.readFile(mp3File)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']})
const page=await browser.newPage({viewport:{width:1280,height:860},acceptDownloads:true})
await page.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:undefined}))
const errors=[];page.on('pageerror',e=>errors.push(e.message))
async function openPage(){
 let last
 for(let i=0;i<45;i++){
  try{const response=await page.goto('http://127.0.0.1:4173/tools/social-video-downloader',{waitUntil:'domcontentloaded',timeout:14000});if(response?.ok())return}
  catch(e){last=e}
  await new Promise(r=>setTimeout(r,1000))
 }
 throw last||Error('Preview server not ready')
}
try{
 await openPage()
 const mp3Input=page.getByRole('slider',{name:'MP3 bitrate'})
 await mp3Input.waitFor({state:'attached'})
 assert(!(await page.locator('.ax84-quality-pill').count()),'Quality pills should be removed')
 assert.equal(await page.locator('.ax106-snap-label.is-selected').innerText(),'320 kbps')
 await mp3Input.focus();await mp3Input.press('Home')
 assert.equal(await page.locator('.ax106-snap-label.is-selected').innerText(),'64 kbps')
 assert(await page.getByRole('button',{name:/Download MP3 · 64 kbps/}).isDisabled(),'Download waits for a source')
 await page.locator('.ax81-format-control button').nth(1).click()
 const preference=page.getByRole('slider',{name:'MP4 quality preference'})
 await preference.focus();await preference.press('End')
 assert.equal(await page.locator('.ax106-snap-label.is-selected').innerText(),'4320p')
 assert((await page.locator('.ax106-quality').innerText()).includes('Analyze a link to see its available resolutions.'))
 assert(await page.getByRole('button',{name:/Download MP4/}).isDisabled())
 const meta={url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ',platform:'YouTube',title:'180p Demo',author:'AUDIXO Test',thumbnail:'',duration:24,qualities:[{value:'144',label:'144p'},{value:'180',label:'180p'}],audioAvailable:true,streams:[],remote:true,sourceNote:'Fixture source'}
 await page.route('**/api/media?action=meta',async route=>{await new Promise(r=>setTimeout(r,850));await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(meta)})})
 await page.getByRole('textbox',{name:'Social media video URL'}).fill(meta.url)
 await page.getByRole('button',{name:/Analyze/}).click()
 const analyzing=page.getByRole('progressbar',{name:'Analyze media progress'})
 await analyzing.waitFor({state:'visible',timeout:3000})
 assert.equal(await analyzing.getAttribute('aria-valuenow'),null,'Do not invent an analysis percentage')
 await page.getByRole('slider',{name:'MP4 source resolution'}).waitFor({state:'attached',timeout:10000})
 const maxText=await page.locator('.ax106-quality').innerText()
 assert(maxText.includes('Only resolutions offered by this source are shown.'))
 assert(maxText.includes('180p'))
 assert(!maxText.includes('4320p'))
 const quality=page.getByRole('slider',{name:'MP4 source resolution'})
 assert.equal(await quality.inputValue(),'1')
 await quality.focus();await quality.press('ArrowLeft')
 assert.equal(await quality.inputValue(),'0')
 assert((await page.getByRole('button',{name:/Download MP4 · 144p/}).count())>0)
 await page.locator('.ax81-format-control button').first().click()
 const previewSlider=page.getByRole('slider',{name:'MP3 bitrate'})
 await previewSlider.focus();await previewSlider.press('Home')
 let requestedBitrate
 await page.route('**/api/media?action=start',async route=>{
  requestedBitrate=route.request().postDataJSON()?.bitrate
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,url:'/api/media?action=file&token=fixture'})})
 })
 await page.route('**/api/media?action=file&token=fixture',route=>route.fulfill({status:200,contentType:'audio/mpeg',headers:{'content-length':String(mp3.length)},body:mp3}))
 const saving=page.waitForEvent('download',{timeout:20000})
 await page.getByRole('button',{name:/Download MP3 · 64 kbps/}).click()
 const downloaded=await saving
 assert(downloaded.suggestedFilename().endsWith('.mp3'))
 const fileBytes=await fs.readFile(await downloaded.path())
 assert.deepEqual(fileBytes,mp3,'Automatic browser download must contain the complete original media bytes')
 assert.equal(requestedBitrate,64,'Selected MP3 bitrate must reach the media API')
 const completed=page.getByRole('progressbar',{name:'Download progress'})
 await completed.waitFor({state:'visible',timeout:5000})
 assert.equal(await completed.getAttribute('aria-valuenow'),'99','A browser-triggered file save is not disk-confirmed: never show false 100%')
 assert.equal(await page.getByText('Download complete',{exact:true}).count(),0,'Cannot falsely claim browser download complete')
 const retryLink=page.getByRole('link',{name:/Save MP3 file/})
 await retryLink.waitFor({state:'visible'})
 const explicit=page.waitForEvent('download',{timeout:10000})
 await retryLink.click()
 const manual=await explicit
 assert.deepEqual(await fs.readFile(await manual.path()),mp3,'Explicit Save file link must deliver valid downloaded bytes')
 console.log('SOCIAL BROWSER SAVE VERIFIED: bytes identical, visible manual retry, no false 100%')

 // Chrome desktop / File System Access path: 100% only after writable.close().
 await page.evaluate(()=>{
  window.__savedChunks=[]
  window.__nativeSaveClosed=false
  Object.defineProperty(window,'showSaveFilePicker',{configurable:true,value:async()=>({
   createWritable:async()=>({
    write:async value=>{window.__savedChunks.push(Array.from(new Uint8Array(value)))},
    close:async()=>{window.__nativeSaveClosed=true},
    abort:async()=>{window.__nativeSaveClosed=false}
   })
  })})
 })
 await page.getByRole('button',{name:/Download MP3 · 64 kbps/}).click()
 await page.waitForFunction(()=>window.__nativeSaveClosed===true,{timeout:15000})
 const verified=page.getByRole('progressbar',{name:'Download progress'})
 await verified.waitFor({state:'visible',timeout:5000})
 assert.equal(await verified.getAttribute('aria-valuenow'),'100')
 assert.equal(await page.getByRole('link',{name:/Save MP3 file/}).count(),0)
 const writerBytes=await page.evaluate(()=>window.__savedChunks.flat())
 assert.deepEqual(Buffer.from(writerBytes),mp3,'Native writer must save the full valid media')
 console.log('SOCIAL NATIVE FILE SAVED PASS: closed native writer, byte-perfect file, honest 100%')

 // Each unselected stop has a marker, and selected value sits above the thumb.
 assert.equal(await page.locator('.ax107-local-import').count(),0)
 assert.equal(await page.locator('.ax106-snap-marker').count(),4)
 const label=page.locator('.ax106-snap-label.is-selected')
 // Measure both elements in a single frame, after the thumb transition.
 await page.waitForFunction(()=>{
  const label=document.querySelector('.ax106-snap-label.is-selected')?.getBoundingClientRect()
  const thumb=document.querySelector('.ax106-snap-thumb')?.getBoundingClientRect()
  return !!label&&!!thumb&&label.bottom<=thumb.top&&Math.abs(label.x+label.width/2-thumb.x-thumb.width/2)<2
 },null,{timeout:4000})
 assert.equal(await label.evaluate(e=>getComputedStyle(e).color),'rgb(11, 11, 13)')
 assert.equal(await label.evaluate(e=>getComputedStyle(e).fontWeight),'900')
 const formatMotion=await page.locator('.ax107-format-switch').evaluate(e=>getComputedStyle(e,'::before').animationName)
 const downloadMotion=await page.locator('.ax107-download').evaluate(e=>getComputedStyle(e).animationName)
 assert(formatMotion.includes('ax107Fluid')&&downloadMotion.includes('ax107Fluid'),'Fluid neon gradient must continuously animate on toggle and download CTA')
 console.log('SOCIAL FLUID UI PASS: no local import, compact rail, animated green/cyan/purple CTA and toggle')
 await page.setViewportSize({width:390,height:844})
 await page.waitForTimeout(150)
 const overflow=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,inner:window.innerWidth}))
 assert(overflow.scroll<=overflow.inner+1,'390px mobile horizontal overflow: '+JSON.stringify(overflow))
 console.log('SOCIAL QUALITY MOBILE PASS',JSON.stringify(overflow))
 assert.deepEqual(errors,[])
}catch(error){
 console.error('SOCIAL QUALITY BROWSER FAILURE',error,errors)
 await page.screenshot({path:'social-quality-failure.png',fullPage:true}).catch(()=>{})
 process.exitCode=1
}finally{await browser.close();await fs.rm(tmp,{recursive:true,force:true})}
