/** Real Chromium contract for responsive quality rails and honest progress. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'audixo-social-quality-'))
const wav=path.join(tmp,'sample.wav'),mp3File=path.join(tmp,'sample.mp3')
execFileSync(ffmpegPath,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','pcm_s16le',wav])
execFileSync(ffmpegPath,['-hide_banner','-loglevel','error','-y','-i',wav,'-b:a','320k',mp3File])
const mp3=await fs.readFile(mp3File)
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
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
 const mp3Input=page.getByRole('slider',{name:'MP3 bitrate preview position'})
 await mp3Input.waitFor({state:'attached'})
 assert(!(await page.locator('.ax84-quality-pill').count()),'Quality pills should be removed')
 assert.equal(await page.locator('.ax106-snap-value').innerText(),'320 kbps')
 await mp3Input.focus();await mp3Input.press('Home')
 assert.equal(await page.locator('.ax106-snap-value').innerText(),'64 kbps')
 assert((await page.getByRole('button',{name:/Download MP3 · 320 kbps/}).count())>0,'MP3 exports must stay 320 kbps')
 await page.locator('.ax81-format-control button').nth(1).click()
 assert((await page.getByText('Analyze a video to reveal its available resolutions.').count())>0)
 assert(!(await page.locator('.ax106-quality').innerText()).includes('4320p'))
 const meta={url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ',platform:'YouTube',title:'180p Demo',author:'AUDIXO Test',thumbnail:'',duration:24,qualities:[{value:'144',label:'144p'},{value:'180',label:'180p'}],audioAvailable:true,streams:[],remote:true,sourceNote:'Fixture source'}
 await page.route('**/api/media?action=meta',async route=>{await new Promise(r=>setTimeout(r,850));await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(meta)})})
 await page.getByRole('textbox',{name:'Social media video URL'}).fill(meta.url)
 await page.getByRole('button',{name:/Analyze/}).click()
 const analyzing=page.getByRole('progressbar',{name:'Analyze media progress'})
 await analyzing.waitFor({state:'visible',timeout:3000})
 assert.equal(await analyzing.getAttribute('aria-valuenow'),null,'Do not invent an analysis percentage')
 await page.getByRole('slider',{name:'MP4 source resolution'}).waitFor({state:'attached',timeout:10000})
 const maxText=await page.locator('.ax106-quality').innerText()
 assert(maxText.includes('Maximum video quality:'))
 assert(maxText.includes('180p'))
 assert(!maxText.includes('4320p'))
 const quality=page.getByRole('slider',{name:'MP4 source resolution'})
 assert.equal(await quality.inputValue(),'1')
 await quality.focus();await quality.press('ArrowLeft')
 assert.equal(await quality.inputValue(),'0')
 assert((await page.getByRole('button',{name:/Download MP4 · 144p/}).count())>0)
 await page.locator('.ax81-format-control button').first().click()
 const previewSlider=page.getByRole('slider',{name:'MP3 bitrate preview position'})
 await previewSlider.focus();await previewSlider.press('Home')
 let requestedBitrate
 await page.route('**/api/media?action=start',async route=>{
  requestedBitrate=route.request().postDataJSON()?.bitrate
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,url:'/api/media?action=file&token=fixture'})})
 })
 await page.route('**/api/media?action=file&token=fixture',route=>route.fulfill({status:200,contentType:'audio/mpeg',headers:{'content-length':String(mp3.length)},body:mp3}))
 const saving=page.waitForEvent('download',{timeout:20000})
 await page.getByRole('button',{name:/Download MP3 · 320 kbps/}).click()
 const downloaded=await saving
 assert(downloaded.suggestedFilename().endsWith('.mp3'))
 assert.equal(requestedBitrate,320,'Preview marker must not lower actual MP3 bitrate')
 const completed=page.getByRole('progressbar',{name:'Download progress'})
 await completed.waitFor({state:'visible',timeout:5000})
 assert.equal(await completed.getAttribute('aria-valuenow'),'100','Completed stream must show real 100%')
 console.log('SOCIAL QUALITY STREAM PASS: real analyze pending state, 180p cap, 144p snap, fixed 320k, stream download 100%')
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
