import {useEffect,useRef,useState} from 'react'
import Icon from '../editor/Icons'
import Seo from '../components/Seo'
import SiteShell from '../components/SiteShell'
import {VideoQualityRail,Mp3QualityRail,highestConfirmedQuality,isSelectableVideoTarget,type Mp3Bitrate} from '../components/QualityRail'
import {mediaRequest,supportedSocialPlatform,explainMediaError,MediaServiceError,outputName,type MediaJob,type MediaPreview,type MediaKind} from '../services/media'
import {inspectLocalFile,inspectDirectMedia,readDirectSource,downloadOriginalMp4,encodeMp3Local,triggerBlobDownload,type LocalInfo,type Progress} from '../services/browserMedia'
import {parseDirectMediaLink} from '../services/directMediaUrl'

function shortTime(seconds:number){if(!Number.isFinite(seconds)||seconds<=0)return 'Duration unavailable';const hours=Math.floor(seconds/3600),mins=Math.floor(seconds/60)%60,secs=Math.floor(seconds%60);return hours?`${hours}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`:`${mins}:${String(secs).padStart(2,'0')}`}
const aborted=(error:unknown)=>error instanceof DOMException&&error.name==='AbortError'
const STATUS_START='YouTube + Instagram · MP3 / MP4'

export default function YouTubeConverter(){
 const [url,setUrl]=useState(''),[preview,setPreview]=useState<MediaPreview|null>(null),[workerState,setWorkerState]=useState<'checking'|'online'|'offline'>('checking')
 const [local,setLocal]=useState<LocalInfo|null>(null)
 const [format,setFormat]=useState<MediaKind>('mp3'),[quality,setQuality]=useState(''),[mp3Bitrate,setMp3Bitrate]=useState<Mp3Bitrate>(320)
 const [busy,setBusy]=useState(false),[progress,setProgress]=useState<Progress|null>(null),[notice,setNotice]=useState(''),[completed,setCompleted]=useState(false),[downloadHref,setDownloadHref]=useState('')
 const picker=useRef<HTMLInputElement|null>(null),running=useRef<AbortController|null>(null),version=useRef(0)
 const downloadFrame=useRef<HTMLIFrameElement|null>(null)
 const clearDownloadFrame=()=>{downloadFrame.current?.remove();downloadFrame.current=null}
 const downloadOnThisPage=(href:string)=>{
  clearDownloadFrame()
  // The media endpoint sends Content-Disposition: attachment. Keep its response
  // inside an invisible same-origin frame so the visible AUDIXO page never navigates.
  const frame=document.createElement('iframe')
  frame.title='AUDIXO background download'
  frame.setAttribute('aria-hidden','true')
  frame.tabIndex=-1
  frame.style.display='none'
  frame.referrerPolicy='no-referrer'
  frame.addEventListener('load',()=>{
   if(downloadFrame.current!==frame)return
   // Server-side conversion errors are JSON, not media files. Surface them on
   // this page instead of displaying an error in a new tab.
   try{
    const body=frame.contentDocument?.body?.textContent?.trim()||''
    if(!body.startsWith('{'))return
    const data=JSON.parse(body) as {error?:unknown}
    if(typeof data.error==='string'&&data.error){
     setCompleted(false);setNotice(data.error)
    }
   }catch{/* A successful attachment usually does not fire frame load. */}
  })
  frame.addEventListener('error',()=>{
   if(downloadFrame.current===frame){setCompleted(false);setNotice('The download could not start. Please retry on this page.')}
  })
  document.body.appendChild(frame)
  downloadFrame.current=frame
  frame.src=href
 }
 useEffect(()=>{const controller=new AbortController();void mediaRequest<{ready:boolean}>('health',{},controller.signal).then(v=>setWorkerState(v.ready?'online':'offline')).catch(()=>{if(!controller.signal.aborted)setWorkerState('offline')});return()=>{controller.abort();running.current?.abort();downloadFrame.current?.remove();downloadFrame.current=null}},[])
 const available=local?local.qualities:(preview?.qualities||[])
 const active=!!(local||preview)
 const selectedQuality=preview?.remote===false&&preview.streams?.[0]?.kind==='mp4'?quality===preview.qualities?.[0]?.value:isSelectableVideoTarget(quality,available)
 const audioReady=local?.audioAvailable||preview?.audioAvailable||false
 const mp4Ready=!!selectedQuality
 const canDownload=active&&(format==='mp3'?audioReady:mp4Ready)
 const target=local?.title||preview?.title||''
 const clear=()=>{version.current++;running.current?.abort();clearDownloadFrame();setUrl('');setPreview(null);setLocal(null);setQuality('');setBusy(false);setNotice('');setProgress(null);setCompleted(false);setDownloadHref('');if(picker.current)picker.current.value=''}
 const updateUrl=(value:string)=>{clearDownloadFrame();version.current++;setUrl(value);setPreview(null);setLocal(null);setQuality('');setNotice('');setProgress(null);setCompleted(false);setDownloadHref('');if(picker.current)picker.current.value=''}
 const analyze=async()=>{
  if(busy)return
  const direct=parseDirectMediaLink(url)
  if(!direct&&!supportedSocialPlatform(url)){setNotice('Paste a public YouTube/Instagram page URL or a direct HTTPS MP3/MP4 file URL.');return}
  const op=++version.current,controller=new AbortController();running.current?.abort();running.current=controller
  setBusy(true);setProgress({stage:'Checking public media formats…'});setNotice('');setPreview(null);setLocal(null);setQuality('');setCompleted(false);setDownloadHref('')
  try{
   const info:MediaPreview=direct?await (async()=>{
    const details=await inspectDirectMedia(direct,controller.signal)
    return {url:direct.url,platform:'Direct media',title:direct.filename,author:'Browser direct',duration:details.duration,thumbnail:'',qualities:details.qualities,streams:[{kind:direct.kind==='mp4'?'mp4' as const:'audio' as const,url:direct.url,mimeType:direct.mimeType,quality:details.qualities[0]?.value}],audioAvailable:direct.kind==='mp3',sourceNote:'Direct media download requires source CORS permission.',remote:false}
   })():await mediaRequest<MediaPreview>('meta',{url:url.trim()},controller.signal)
   if(op!==version.current||controller.signal.aborted)return
   setPreview(info);setQuality(direct?info.qualities[0]?.value||'':highestConfirmedQuality(info.qualities));if(direct)setFormat(direct.kind);setProgress(null)
   if(!info.audioAvailable&&!info.qualities?.length)setNotice('This source returned no usable video or audio formats. Try another public post.')
  }catch(e){if(op===version.current&&!aborted(e))setNotice(explainMediaError(e))}
  finally{if(op===version.current){setBusy(false);setProgress(null)}if(running.current===controller)running.current=null}
 }
 const chooseLocal=async(file?:File)=>{
  if(!file||busy)return
  const op=++version.current,controller=new AbortController();running.current?.abort();running.current=controller
  setBusy(true);setProgress({stage:'Reading local media metadata…'});setNotice('');setPreview(null);setLocal(null);setUrl('');setQuality('');setCompleted(false);setDownloadHref('')
  try{const info=await inspectLocalFile(file,controller.signal)
   if(op!==version.current)return
   setLocal(info);setQuality(highestConfirmedQuality(info.qualities));setProgress(null)
   if(!info.qualities.length)setFormat('mp3')
  }catch(e){if(op===version.current&&!aborted(e))setNotice(explainMediaError(e))}
  finally{if(op===version.current){setBusy(false);setProgress(null)}if(running.current===controller)running.current=null}
 }
 const start=async()=>{
  if(busy||!canDownload)return
  // Issue a fresh signed URL on every attempt; retrying the old one fails
  // after its short expiry even when the source becomes available again.
  const controller=new AbortController();running.current?.abort();running.current=controller
  // Pre-open within the user's click gesture, before the async token request.
  // No popups, new tabs or top-level navigation for remote downloads.
  setBusy(true);setCompleted(false);setDownloadHref('');setNotice('');setProgress({stage:local?'Preparing local download…':'Preparing secure download link…'})
  try{
   if(local){
    if(format==='mp4'){if(!selectedQuality||local.qualities[0]?.value!==quality)throw new MediaServiceError('Only the original, confirmed MP4 resolution can be saved; browser upscaling is not supported.','QUALITY_UNAVAILABLE')
     downloadOriginalMp4(local);setProgress({stage:'Local MP4 save requested',percent:100})
    }else{
     const mp3=await encodeMp3Local(local.file,mp3Bitrate,controller.signal,setProgress)
     if(controller.signal.aborted)return
     triggerBlobDownload(mp3,outputName(local.title,'mp3'))
     setProgress({stage:'MP3 save requested',percent:100})
    }
   }else if(preview?.remote===false&&preview.streams.length){
    const stream=preview.streams[0]
    if(format==='mp4'&&stream.kind!=='mp4')throw new MediaServiceError('This direct link is audio, not video.','QUALITY_UNAVAILABLE')
    if(format==='mp3'&&stream.kind!=='audio')throw new MediaServiceError('Direct MP4-to-MP3 conversion requires a compatible local file. Download the MP4 and import it from your device.','UNSUPPORTED_CODEC')
    const directBlob=await readDirectSource(stream,format,controller.signal,setProgress,outputName(preview.title,format))
    if(controller.signal.aborted)return
    if(directBlob)triggerBlobDownload(directBlob,outputName(preview.title,format))
    setCompleted(true)
    setNotice('Browser direct download completed. Vercel did not fetch the media bytes.')
   }else if(preview){
    const result=await mediaRequest<MediaJob>('start',{url:preview.url,format,quality:format==='mp4'?quality:undefined,bitrate:format==='mp3'?320:undefined},controller.signal)
    if(!result.url||!result.url.startsWith('/api/media?action=file&token='))throw new MediaServiceError('This site did not provide a valid download link.','BAD_DOWNLOAD_LINK')
    setDownloadHref(result.url)
    downloadOnThisPage(result.url)
    setProgress({stage:'Download handed to your browser · transfer in progress'})
   }

   if(!controller.signal.aborted){
    // Remote delivery is asynchronous and may fail inside the iframe after
    // start() succeeds. Only local exports have a confirmed blob/file action.
    setCompleted(Boolean(local)||preview?.remote===false)
    setNotice(preview?.remote===false?'Browser direct save requested. Check Downloads.':local?`${format.toUpperCase()} export requested. Check your browser downloads.`:'Download requested. Check your browser Downloads panel; source restrictions may still prevent delivery.')
   }
  }catch(e){if(!aborted(e)){setCompleted(false);setNotice(explainMediaError(e))}}
  finally{if(running.current===controller)running.current=null;setBusy(false);setProgress(null)}
 }
 const cancel=()=>{clearDownloadFrame();running.current?.abort();running.current=null;setBusy(false);setProgress(null);setNotice('The current browser operation was cancelled. The pending in-page download will also be stopped.')}
 const formats=[{id:'mp3' as const,title:'MP3'},{id:'mp4' as const,title:'MP4'}]
 const cta=format==='mp3'?`Download MP3 · ${local?mp3Bitrate:320} kbps`:`Download MP4${quality?` · ${quality}p`:''}`
 const cannotDownload=active&&!canDownload
 return <SiteShell><Seo title="YouTube & Instagram MP3 / MP4 Downloader | AUDIXO" description="Convert authorized public YouTube and Instagram videos into MP3 audio or MP4 video, using source-verified quality." path="/tools/social-video-downloader"/>
 <main className="page-shell ax39-converter ax59-converter">
  <div className="ax39-converter-hero"><div><div className="ax25-kicker"><i/> AUDIXO / SOCIAL VIDEO DOWNLOADER</div><h1>One link.<br/><em>Sound or video.</em></h1><p>Use a local media file, public direct MP3/MP4 URL, or authorized YouTube/Instagram link. Browser-direct media works when the source permits CORS.</p><div className="ax80-social-sites" aria-label="Popular social media sources">{['Instagram','YouTube'].map(site=><span key={site}>{site}</span>)}</div><div className={`ax39-server ${workerState==='offline'?'':'ready'}`}><i/>{workerState==='offline'?'Media service unavailable':workerState==='checking'?'Checking media service…':STATUS_START}</div></div><div className="ax39-hero-art" aria-hidden="true"><span className="ax39-art-orbit a"/><span className="ax39-art-orbit b"/><div className="ax39-art-disc"><span>♫</span></div><div className="ax39-art-chip one">MP3 · browser/local</div><div className="ax39-art-chip two">MP4 · source quality</div></div></div>
  <section className="ax39-converter-panel" aria-label="AUDIXO media converter">
   <div className="ax82-converter-actions"><span>CHOOSE YOUR FORMAT</span><button className="ax82-reset" type="button" onClick={clear} disabled={busy} aria-label="Reset downloader" title="Start over">×</button></div>
   <div className="ax81-format-control" role="group" aria-label="Choose MP3 audio or MP4 video">{formats.map(item=><button type="button" key={item.id} className={format===item.id?'active':''} aria-pressed={format===item.id} disabled={busy} onClick={()=>{clearDownloadFrame();setDownloadHref('');setFormat(item.id);setNotice('');setCompleted(false);if(item.id==='mp4')setQuality(highestConfirmedQuality(available))}}><span aria-hidden="true"><Icon name={item.id==='mp3'?'headphones':'video'} size={23}/></span><strong>{item.title}</strong></button>)}</div>
   <div className="ax39-steps">
    <div className="ax39-step"><span className="ax39-step-num">01</span><div className="ax39-step-content"><h2>Paste a social video link</h2><p>Use a YouTube/Instagram page link or a direct HTTPS MP3/MP4 file URL. Social page extraction still uses the media service and remains subject to platform restrictions.</p>
     <div className="ax39-urlbar"><div className="ax42-url-input"><span aria-hidden="true">↗</span><input aria-label="Social media video URL" type="url" inputMode="url" placeholder="YouTube / Instagram link, or direct HTTPS MP3/MP4 URL…" value={url} disabled={busy} onChange={e=>updateUrl(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy)void analyze()}}/>{url&&<button className="ax39-clear" aria-label="Clear URL" title="Clear URL" type="button" onClick={clear}>×</button>}</div><button type="button" disabled={busy||!url.trim()} className="ax39-analyze" onClick={()=>void analyze()}>{busy?'Checking…':'Analyze'} <span>↗</span></button></div>
     <div className="ax59-local-actions"><button type="button" className="ax82-reset" disabled={busy} onClick={()=>picker.current?.click()}>Use a file from your device · browser only ↗</button><input ref={picker} type="file" hidden accept="audio/*,video/mp4,video/webm,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.webm" onChange={e=>{void chooseLocal(e.target.files?.[0]);e.target.value=''}}/></div>
     {active&&<div className="ax39-preview">{preview?.thumbnail?<img src={preview.thumbnail} alt="Video thumbnail" loading="lazy" referrerPolicy="no-referrer"/>:<div className="ax59-local-icon" aria-hidden="true">♫</div>}<div><small>{local?'LOCAL FILE':(preview?.platform||'SOCIAL VIDEO')+' / AUDIXO'} · {shortTime(local?.duration||preview?.duration||0)}</small><strong title={target}>{target}</strong><span>{local?'Stored on this device':preview?.author||preview?.platform||'Public social video'}</span></div><b>✓</b></div>}
    </div></div>
    {true&&<div className="ax39-step"><span className="ax39-step-num">02</span><div className="ax39-step-content"><h2>{format==='mp3'?'Audio quality':'Video quality'}</h2>{format==='mp3'?<Mp3QualityRail bitrate={320} duration={local?.duration||preview?.duration||0} disabled={busy} onChange={setMp3Bitrate}/>:preview?.remote===false?<div className="ax59-limitation" role="status">Original MP4 file · {quality?quality+'p':'resolution unavailable'} · Saved without upscaling or transcoding.</div>:<VideoQualityRail quality={quality} onChange={v=>{setQuality(v);setDownloadHref('');setCompleted(false)}} available={available} analyzed={active} disabled={busy}/>}</div></div>}
    <div className="ax39-step"><span className="ax39-step-num">03</span><div className="ax39-step-content"><h2>Prepare &amp; download</h2>
     <button type="button" className="ax39-create ax42-download" disabled={!canDownload||busy} onClick={()=>void start()}><span>{busy?'Preparing download…':cta}</span><b>↓</b></button>
     {cannotDownload&&<div className="ax59-limitation" role="status">{format==='mp3'?'No audio stream is available. Try a different video or a local file.':'No source resolution is available; try another video or a local MP4.'}</div>}
     {busy&&progress&&<div className="ax39-progress ax59-progress" role="status"><div><strong>{progress.stage}</strong><button type="button" onClick={cancel}>Cancel</button></div>{typeof progress.percent==='number'?<progress max="100" value={progress.percent} aria-label="Media processing progress"/>:<span className="ax59-progress-indeterminate" aria-hidden="true"/>}<small>{typeof progress.percent==='number'?`${progress.percent}% · `:''}{typeof progress.bytes==='number'?`${(progress.bytes/1048576).toFixed(1)} MB processed · `:''}{typeof progress.percent==='number'?'Processing media.':'Exact remote transfer progress appears in your browser Downloads panel.'}</small></div>}
     {completed&&!busy&&<div className="ax59-complete" role="status">✓ Download requested in this browser. AUDIXO stays open.</div>}
     
    </div></div>
   </div>
   <div className="ax39-converter-bottom"><span>Social sources</span><span>MP3 / MP4</span><span>Same-page download</span></div>
  </section>
  {notice&&<div className="ax39-alert ax59-alert" role="status" data-type={completed?'success':'info'}>{notice}</div>}
  <p className="ax59-source-note">Direct media files are downloaded by your browser only when the source permits CORS. YouTube/Instagram page links cannot be fully extracted by ordinary browser JavaScript; those still require the existing media service. Download only content you own or are authorized to use.</p>
 </main></SiteShell>
}
