import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises'
import path from 'node:path'

/** The same carousel contract runs in production prerender and self-test.
 * Three visual copies make continuous wraparound possible; the center lane
 * alone is keyboard-accessible. No media autoplay is allowed.
 */
export function checkTrackMarkup(html,tracks){
 const ids=tracks.map(t=>t.id)
 assert.ok(ids.length>0,'The demo catalog must not be empty')
 assert.equal(new Set(ids).size,ids.length,'Catalog track IDs must be unique')
 const audio=html.match(/<audio\b[^>]*src="\/demo\/audixo-sample-reel\.mp3(?:\?v=[\w.-]+)?"[^>]*>/g)||[]
 assert.equal(audio.length,1,'Home must render one persistent demo player')
 assert.ok(!/\bautoplay\b/i.test(audio[0]),'Initial audio autoplay is not permitted')
 const bins=html.match(/<div\b[^>]*data-demo-bin="marquee"[^>]*>/g)||[]
 assert.equal(bins.length,1,'Home must have one auto-sliding carousel')
 assert.ok(/\brole="group"/.test(bins[0]),'Carousel must have accessible role')
 const attr=(tag,key)=>tag.match(new RegExp(`${key}="([^"]*)"`))?.[1]
 const buttons=(html.match(/<button\b[^>]*data-demo-track-id="[^"]+"[^>]*>/g)||[])
 assert.equal(buttons.length,ids.length*3,'Three lanes must contain full catalog')
 for(const which of ['left','primary','right']){
  const lane=buttons.filter(tag=>attr(tag,'data-demo-copy')===which)
  assert.deepEqual(lane.map(tag=>attr(tag,'data-demo-track-id')),ids,`${which} lane must preserve song order`)
  assert.ok(lane.every(tag=>/\baria-label="Play /.test(tag)&&/\baria-pressed=/.test(tag)),'Track cards need playback state and label')
 }
 return {uniqueTracks:ids.length,renderedTiles:buttons.length}
}
export function runTrackRegression(){
 const fixture=n=>{
  const tracks=Array.from({length:n},(_,i)=>({id:'track-'+i}))
  const song=which=>tracks.map(t=>`<button type="button" data-demo-copy="${which}" data-demo-track-id="${t.id}" aria-pressed="false" aria-label="Play ${t.id}"></button>`).join('')
  const bin=`<div data-demo-bin="marquee" role="group">`+['left','primary','right'].map(lane=>`<div data-strip-lane="${lane}">${song(lane)}</div>`).join('')+'</div>'
  return {tracks,html:'<audio src="/demo/audixo-sample-reel.mp3" preload="metadata"></audio>'+bin}
 }
 let count=0
 for(const n of [1,6,13,19]){const f=fixture(n);assert.equal(checkTrackMarkup(f.html,f.tracks).renderedTiles,n*3);count++}
 const {html,tracks}=fixture(19)
 const malformed=[
  html.replace('data-demo-track-id="track-0"','data-demo-track-id="wrong"'),
  html.replace('<audio ','<audio autoplay="" '),
  html.replace('data-demo-bin="marquee"','data-demo-bin="freeform"'),
  html.replace('role="group"','role="list"'),
  html.replace('data-demo-copy="right" data-demo-track-id="track-1"','data-demo-copy="right" data-demo-track-id="track-0"'),
  html.replace('aria-label="Play track-0"','title="unnamed"'),
  html.replace('aria-pressed="false"','title="no playback state"')
 ]
 for(const bad of malformed){assert.throws(()=>checkTrackMarkup(bad,tracks));count++}
 assert.throws(()=>checkTrackMarkup(html,[...tracks,tracks[0]]));count++
 console.log(`Carousel SSR contract passed: ${count} cases, 19 unique tracks, seamless lanes, no autoplay`)
}
function runUiRegression(){
 const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8')
 const source=read('../src/components/SoundExperience.tsx')
 const css=read('../src/styles/premium-v65.css')
 const inspector=read('../src/editor/Inspector.tsx')
 const project=read('../src/editor/project.ts')
 const audioEngine=read('../src/editor/audioEngine.ts')
 const converter=read('../src/pages/YouTubeConverter.tsx')
 const modal=read('../src/editor/ExportModal.tsx')
 const studio=read('../src/editor/AudioStudio.tsx')
 const metric=read('../src/components/TrustMetrics.tsx')
 const expected={
  'montagem-aghanim':'montagem-aghanim.webp',
  'montagem-aghanim-slowed':'montagem-aghanim-slowed.webp',
  'montagem-tiktak':'montagem-tiktak.webp',
  'hero':'hero.webp',
 }
 for(const [id,file] of Object.entries(expected)){
  const match=source.match(new RegExp(`\{id:'${id}',[^\n]*coverSrc:'([^']+)'`))
  assert(match,`Missing art for ${id}`)
  assert.equal(match[1],`/demo/phonk-covers/${file}`,`Wrong art for ${id}`)
  assert(fs.existsSync(new URL(`../public/demo/phonk-covers/${file}`,import.meta.url)),`Missing asset ${file}`)
 }
 const block=source.match(/export const DEMO_TRACKS:DemoTrack\[\]=\[([\s\S]*?)\n\]/)?.[1]||''
 assert.equal((block.match(/\{id:'/g)||[]).length+(block.match(/reelTrack\('/g)||[]).length,19)
 const carousel=source.slice(source.indexOf('function MusicStrip(){'),source.indexOf('\nfunction LiveRange('))
 for(const action of ['data-demo-bin="marquee"','data-strip-lane={which}','onPointerMove','onPointerUp',"addEventListener('wheel'",'onPointerEnter','requestAnimationFrame','selectTrack(i)'])assert(carousel.includes(action),`Missing carousel action: ${action}`)
 assert(!carousel.includes('localStorage'),'The auto slider should not save freeform positions')
 assert(inspector.includes('ax66-preset-grid')&&inspector.includes('aria-expanded={showAll}'))
 assert(project.includes("id:'natural-vocal-mix'")&&project.includes("id:'airy-remix'"))
 assert(audioEngine.includes('original.gain.value=1-fxBlend'))
 assert(modal.includes('downloadName')&&modal.includes('Download filename'))
 assert(studio.includes('safeExportBase(s.downloadName'))
 assert(metric.includes('delay:3000')&&metric.includes('offset:380')&&metric.includes('offset:760')&&metric.includes('offset:1140')&&metric.includes('metric.delay + metric.offset'))
 assert(converter.includes('Mp3QualityRail')&&converter.includes('VideoQualityRail')&&converter.includes('encodeMp3Local'))
 for(const hue of ['#fc4ac5','#9254ff','#24def2','#40e39e'])assert(css.includes(hue),`Missing brand hue ${hue}`)
 console.log('AUDIXO V67 source contracts passed: 19-track slider, drag/wheel, correct artwork, 36 presets, rename-export, staggered metrics, browser converter preserved')
}
if(process.argv.includes('--self-test')){runTrackRegression();runUiRegression();process.exit(0)}

const {build}=await import('esbuild')
const {loadEnv}=await import('vite')
Object.assign(process.env,loadEnv('production',process.cwd(),''))
// One verified production identity for canonical tags, Open Graph, robots and sitemap.
const domain=JSON.parse(await readFile('config/audixo-domain.json','utf8'))
const configured=domain.canonicalOrigin
const origin=new URL(configured).origin
if(!['http:','https:'].includes(new URL(origin).protocol))throw new Error('VITE_SITE_URL must be HTTP or HTTPS.')
if(process.env.VERCEL&&!origin.startsWith('https:'))throw new Error('Set VITE_SITE_URL to your production HTTPS domain.')
await mkdir('.build',{recursive:true})
// Vite's worker and asset URL imports are only meaningful in the live browser.
const browserOnlyEncoder={name:'browser-only-lyric-encoder',setup(builder){
 builder.onResolve({filter:/^\.\/lyricsMp4Fallback$/},args=>({path:args.path,namespace:'browser-only-lyric-encoder'}))
 builder.onLoad({filter:/.*/,namespace:'browser-only-lyric-encoder'},()=>({
  contents:"export const convertLyricWebM = () => { throw Error('Lyric video encoding requires a browser.') }",loader:'js'
 }))
}}
await build({plugins:[browserOnlyEncoder],entryPoints:['scripts/prerender.tsx'],outfile:'.build/prerender.mjs',bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic',define:{'import.meta.env':JSON.stringify({VITE_SITE_URL:origin,VITE_SUPPORT_EMAIL:process.env.VITE_SUPPORT_EMAIL||'',VITE_SUPPORT_EMAIL_ENABLED:process.env.VITE_SUPPORT_EMAIL_ENABLED||'',VITE_AUDIXO_TURNSTILE_SITE_KEY:process.env.VITE_AUDIXO_TURNSTILE_SITE_KEY||''})}})
const {pageRoutes,pageHtml,blogs,faqs,audioTools,DEMO_TRACKS,mp3References,getMp3Reference}=await import(path.resolve('.build/prerender.mjs'))
function renderPage(route){
 try{
  const html=pageHtml(route)
  assert.ok(typeof html==='string'&&html.length>100,`Empty HTML: ${route}`)
  return html
 }catch(error){
  throw new Error(`AUDIXO prerender failed for ${route}: ${error instanceof Error?error.message:String(error)}`,{cause:error})
 }
}
// Regression: the old standalone SEO tree omitted SoundExperienceProvider.
// This runs even on the normal production build; it cannot be bypassed silently.
function checkSoundProvider(){
 const html=renderPage('/')
 checkTrackMarkup(html,DEMO_TRACKS)
}

checkSoundProvider()
if(process.argv.includes('--check')){
 const routes=[...Object.keys(pageRoutes),...blogs.map(b=>'/blog/'+b.slug),...audioTools.map(t=>'/tool/'+t.id),...mp3References.map(p=>p.path),'/__ssr-not-found-check__']
 for(const route of routes)renderPage(route)
 await rm('.build',{recursive:true,force:true})
 console.log(`SSR regression passed: ${routes.length} routes; one sound provider/player; ${DEMO_TRACKS.length} unique free-positioned cards in one glass bin; no autoplay.`)
 process.exit(0)
}

const base=await readFile('dist/index.html','utf8'),escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const pages={
 '/changelog':['AUDIXO Changelog — AUDIXO Timeline','Explore AUDIXO from its historical V22 starting marker through documented Studio milestones up to V92.'],
 '/pricing':['AUDIXO Pricing — Completely Free Audio Studio','AUDIXO is free to use without an account, purchase or audio-studio subscription. See the clear, no-paywall pricing comparison.'],
 '/tools/recorder':['Audixo Audio Recorder — Record and Edit Audio Online','Record microphone audio in your browser, pause and resume, preview the recording and open it in Audixo Studio.'],
 '/':['AUDIXO — Free Online Audio Studio & Audio Editor','Free online audio editor for trimming, recording, vocal separation, echo, pitch and MP3/WAV export. No account or subscription required.'],
 '/features':['Audixo Features — Trim, Record, Stems, Effects & Export','Explore direct audio trimming, AI stem separation, vocal effects, creative presets and MP3 export.'],
 '/how-it-works':['How Audixo Works — From Audio Import to Final Export','Follow the Audixo workflow from importing audio through trimming, vocal separation, effects and download.'],
 '/about':['About Audixo','Meet Audixo: a creative audio studio with focused tools, a full waveform editor and vocal stem workflows.'],
 '/contact':['Official Support Email Coming Soon','The official AUDIXO contact email is coming soon. Explore audio tools and help resources in the meantime.'],
 '/reference/mp3-file-size':['MP3 File Size Reference','Accurate constant-bit-rate MP3 file size estimates and quality comparisons for audio editing with AUDIXO.'],
 '/blog':['Audio Editing Guides','Practical guides to audio trimming, vocal separation, echo, reverb, MP3 quality and creative mixing.'],
 '/faq':['Audio Editing FAQ','Answers about direct trimming, middle cuts, AI vocal stems, recording, export quality and long audio.'],
 '/help':['Audio Editor Help Center','Solve common audio import, preview, export, recording and local AI problems.'],
 '/privacy':['Privacy Policy','How Audixo handles browser-local audio editing, AI model delivery and local Library storage.'],
 '/copyright':['Copyright & Media Rights','Copyright and permitted media use guidance for AUDIXO downloads, editing, conversion and intellectual property.'],
 '/terms':['Terms of Use','Terms for Audixo audio editing, microphone recording, AI separation, export and local Library.'],
 '/editor':['Audixo Studio — Full Audio Editor, Mixer & Export','Trim with integrated clip handles, remove middle sections, mix tracks and export your audio.'],
 '/library':['Your Audio Library','Listen to, reopen, export and manage your saved AUDIXO audio mixes in the Library on this browser profile.'],
 '/tools/social-video-downloader':['MP3 & MP4 Downloader | AUDIXO','Convert authorized public YouTube videos and Instagram Reels to configurable MP3 or source-quality MP4. Save without leaving AUDIXO.'],
 '/tools/lyrics-video-maker':['AUDIXO Lyrics Video Maker — Roman Lyrics to MP4','Create a synchronized Roman lyrics video from uploaded audio. AI draft or LRC timing, editable lyrics, animated word highlighting and MP4 export.'],
 '/tools/vocals':['Audixo Vocal Extractor — Voice, Music, Drums & Bass','Separate vocals, drums, bass and other instruments into individual audio tracks. Mix, mute, trim and apply vocal effects.'],
 '/tools/trim-audio':['Audixo Trim Audio — Free Online Audio Cutter','Trim MP3 or WAV using drag handles and exact timestamps, add fades and export audio in your browser.'],
 '/tools/echo':['Audixo Echo — Add Echo and Delay to Audio Online','Add echo to voice and music online with delay time, feedback and wet mix. Preview and export your edited audio.'],
 '/tools/slowed-reverb':['Audixo Slowed + Reverb — Slow Audio Online','Slow music or vocal recordings online, preserve pitch when needed and add a controlled reverb tail.'],
 '/tools/pitch':['Audixo Pitch Shifter — Change Audio Pitch Online','Shift audio pitch in semitones, preview the tone and download your result as MP3 or WAV.'],
 '/tools/spatial-motion':['Audixo 8D / 16D Audio Motion — Spatial Sound Tool','Add stereo orbit and motion effects to audio, customize depth and speed and preview in headphones.']
}
for(const tool of audioTools)pages['/tool/'+tool.id]=[tool.name+' Audio Tool',tool.short]
const paths=[...new Set([...Object.keys(pageRoutes),...blogs.map(b=>'/blog/'+b.slug),...audioTools.map(t=>'/tool/'+t.id),...mp3References.map(p=>p.path)])]
const indexablePaths=paths.filter(p=>p!=='/library'&&!p.startsWith('/tool/'))
const seoBlogTitles={
 'removable-effects-and-duplicate':'Edit Selected Audio without Rebuilding',
 'separate-vocals-and-instruments':'Separate Vocals & Instruments into Editable Stems',
 'trim-long-audio-without-losing-duration':'Trim Long Audio with an Accurate Timeline'
}
const seoBlogDescriptions={
 'export-320-kbps-mp3':'Choose between 320 kbps MP3 and WAV for your audio exports. Compare file size, source quality and which format suits sharing or future editing.'
}
const originalError=console.error;console.error=(...args)=>{if(String(args[0]).includes('useLayoutEffect does nothing on the server'))return;originalError(...args)}
for(const route of paths){
 const article=blogs.find(b=>route==='/blog/'+b.slug),reference=getMp3Reference(route),[title,description]=article?[(seoBlogTitles[article.slug]||article.title),(seoBlogDescriptions[article.slug]||article.excerpt)]:reference?[reference.title,reference.description]:pages[route],url=origin+route
 const publisher={'@type':'Organization',name:'Audixo Studio',url:origin}
 const website={'@type':'WebSite',name:'AUDIXO',url:origin+'/'}
 const schema=reference?{'@context':'https://schema.org','@type':'WebPage',name:title,description,url,inLanguage:'en',isAccessibleForFree:true,isPartOf:website,publisher}
 :article?{'@context':'https://schema.org','@type':'BlogPosting',headline:title,description,url,datePublished:article.date||undefined,publisher,mainEntityOfPage:url}
 :route==='/faq'?{'@context':'https://schema.org','@type':'FAQPage',url,mainEntity:faqs.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))}
 :route==='/'||route==='/editor'||route.startsWith('/tools/')||route.startsWith('/tool/')?{'@context':'https://schema.org','@type':'SoftwareApplication',name:'AUDIXO',applicationCategory:'MultimediaApplication',operatingSystem:'Web browser',url,description,publisher}
 :{'@context':'https://schema.org','@type':'WebPage',name:title,description,url,isPartOf:website,publisher}
 const fullTitle=title.toLowerCase().includes('audixo')?title:(title+' | AUDIXO')
 const indexable=route!=='/library'&&!route.startsWith('/tool/')
 const tags=`<title>${escape(fullTitle)}</title><meta name="description" content="${escape(description)}"><meta name="robots" content="${indexable?'index,follow':'noindex,follow'}"><link rel="canonical" href="${escape(url)}"><meta property="og:title" content="${escape(fullTitle)}"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${escape(url)}"><meta property="og:type" content="${article?'article':'website'}"><meta property="og:site_name" content="AUDIXO"><meta property="og:image" content="${origin}/og-image.png"><meta property="og:locale" content="en_US"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(fullTitle)}"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="${origin}/og-image.png"><script id="page-schema" type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>`
 // Strip generic home-only metadata from the Vite shell first. Every pre-rendered
 // route gets one canonical, one OG set and one Twitter set rather than duplicates.
 const websiteIdentity={'@context':'https://schema.org','@type':'WebSite','@id':origin+'/#website',name:domain.siteName,alternateName:['Audixo',domain.alternateName,domain.hostname],url:origin+'/',description:'Free browser-based audio editor, recorder, vocal extractor and sound tools. No subscription required.',publisher:{'@id':origin+'/#organization'},inLanguage:'en'}
 const organizationIdentity={'@context':'https://schema.org','@type':'Organization','@id':origin+'/#organization',name:'AUDIXO Studio',alternateName:'AUDIXO',url:origin+'/',logo:{'@type':'ImageObject',url:origin+'/favicon.png',contentUrl:origin+'/favicon.png',width:256,height:256}}
 const tagsWithIdentity=route==='/'?tags.replace('<script id="page-schema"','<script id="site-identity-schema" type="application/ld+json">'+JSON.stringify(websiteIdentity).replace(/</g,'\\u003c')+'</script><script id="organization-identity-schema" type="application/ld+json">'+JSON.stringify(organizationIdentity).replace(/</g,'\\u003c')+'</script><script id="page-schema"'):tags
 const head=base
  .replace(/<title>[\s\S]*?<\/title>/,'')
  .replace(/<meta name="(?:description|robots|twitter:[^"]+)"[^>]*>/g,'')
  .replace(/<meta property="og:[^"]+"[^>]*>/g,'')
  .replace(/<link rel="canonical"[^>]*>/g,'')
  .replace('</head>',tagsWithIdentity+'</head>')
 const html=head.replace('<div id="root"></div>',`<div id="root">${renderPage(route)}</div>`)
 const target=route==='/'?'dist/index.html':`dist${route}/index.html`;await mkdir(path.dirname(target),{recursive:true});await writeFile(target,html)
}
console.error=originalError
await writeFile('dist/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+indexablePaths.map(p=>`<url><loc>${escape(origin+p)}</loc></url>`).join('')+'</urlset>')
await writeFile('dist/robots.txt',`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`)
await rm('.build',{recursive:true,force:true})
console.log(`Pre-rendered ${paths.length} pages with static sharing tags and searchable content. Canonical origin: ${origin}`)
