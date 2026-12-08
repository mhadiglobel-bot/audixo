import {useEffect,useRef,useState} from 'react'
import Icon from '../editor/Icons'
import Seo from '../components/Seo'
import SiteShell from '../components/SiteShell'
import {VideoQualityRail,Mp3QualityRail,highestConfirmedQuality,isSelectableVideoTarget,type Mp3Bitrate} from '../components/QualityRail'
import {mediaRequest,supportedSocialPlatform,explainMediaError,MediaServiceError,outputName,type MediaJob,type MediaPreview,type MediaKind} from '../services/media'
import {inspectLocalFile,inspectDirectMedia,readDirectSource,chooseServerSaveDestination,streamSameOriginMedia,encodeMp3Local,type LocalInfo,type Progress} from '../services/browserMedia'
import {parseDirectMediaLink} from '../services/directMediaUrl'

function shortTime(seconds:number){if(!Number.isFinite(seconds)||seconds<=0)return 'Duration unavailable';const hours=Math.floor(seconds/3600),mins=Math.floor(seconds/60)%60,secs=Math.floor(seconds%60);return hours?`${hours}:${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`:`${mins}:${String(secs).padStart(2,'0')}`}
const aborted=(error:unknown)=>error instanceof DOMException&&error.name==='AbortError'
const STATUS_START='YouTube + Instagram · MP3 / MP4'

function TransferProgress({progress,kind,onCancel,canCancel=true}:{progress:Progress;kind:'analyze'|'download';onCancel:()=>void;canCancel?:boolean}){
 const known=typeof progress.percent==='number'&&Number.isFinite(progress.percent)
 const value=known?Math.max(0,Math.min(100,Math.round(progress.percent!))):0
 return <div className="ax106-transfer" role="status">
  <div className="ax106-transfer-head"><strong>{progress.stage}</strong>{canCancel&&<button type="button" onClick={onCancel}>Cancel</button>}</div>
  <div className={'ax106-transfer-bar'+(known?'':' indeterminate')} role="progressbar" aria-label={kind==='analyze'?'Analyze media progress':'Download progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known?value:undefined} aria-valuetext={known?value+'%':kind==='analyze'?'Checking source metadata; percentage unavailable':'Downloading; percentage unavailable'}>
   <div className="ax106-transfer-fill" style={known?{width:value+'%'}:undefined}/>
  </div>
  <div className="ax106-transfer-meta"><span>{kind==='analyze'?'Checking available source formats and metadata…':progress.stage.includes('ready')||progress.stage.includes('Ready')?'Media received. Use Save file to finish.':known&&value===100?'File saved to your device.':known?'Receiving source media bytes…':'Exact progress requires a known source file size.'}</span><b>{known?value+'%':typeof progress.bytes==='number'?(progress.bytes/1048576).toFixed(1)+' MB downloaded':'Working…'}</b></div>
 </div>
}

export default function YouTubeConverter(){
 const [url,setUrl]=useState(''),[preview,setPreview]=useState<MediaPreview|null>(null),[workerState,setWorkerState]=useState<'checking'|'online'|'offline'>('checking')
 const [local,setLocal]=useState<LocalInfo|null>(null)
 const [format,setFormat]=useState<MediaKind>('mp3'),[quality,setQuality]=useState(''),[mp3Bitrate,setMp3Bitrate]=useState<Mp3Bitrate>(320)
 const [busy,setBusy]=useState(false),[operation,setOperation]=useState<'analyze'|'download'|null>(null),[progress,setProgress]=useState<Progress|null>(null),[notice,setNotice]=useState(''),[completed,setCompleted]=useState(false),[downloadHref,setDownloadHref]=useState(''),[readyFile,setReadyFile]=useState<{href:string;filename:string}|null>(null)
 const picker=useRef<HTMLInputElement|null>(null),running=useRef<AbortController|null>(null),version=useRef(0),readyFileHref=useRef<string|null>(null)

 const clearReadyFile=()=>{if(readyFileHref.current)URL.revokeObjectURL(readyFileHref.current);readyFileHref.current=null;setReadyFile(null)}
 const offerBrowserSave=(blob:Blob,filename:string)=>{
  if(blob.size<256)throw new MediaServiceError('The file is empty or incomplete. Please retry.','INCOMPLETE_FILE')
  clearReadyFile()
  // Keep a persistent user-clickable download link. Browser policies may
  // reject a synthetic click after asynchronous processing.
  const href=URL.createObjectURL(blob)
  readyFileHref.current=href
  setReadyFile({href,filename})
  const anchor=document.createElement('a')
  anchor.href=href;anchor.download=filename;anchor.style.display='none'
  document.body.appendChild(anchor);anchor.click();anchor.remove()
  setProgress({stage:'File ready in browser · save to device',percent:99,bytes:blob.size})
  setNotice('File prepared and browser save requested. If it is missing from Downloads, click Save file below.')
 }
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
 useEffect(()=>{const controller=new AbortController();void mediaRequest<{ready:boolean}>('health',{},controller.signal).then(v=>setWorkerState(v.ready?'online':'offline')).catch(()=>{if(!controller.signal.aborted)setWorkerState('offline')});return()=>{controller.abort();running.current?.abort();downloadFrame.current?.remove();downloadFrame.current=null;if(readyFileHref.current)URL.revokeObjectURL(readyFileHref.current)}},[])
 const available=local?local.qualities:(preview?.qualities||[])
 const active=!!(local||preview)
 const selectedQuality=isSelectableVideoTarget(quality,available)
 const audioReady=local?.audioAvailable||preview?.audioAvailable||false
 const mp4Ready=!!selectedQuality
 const canDownload=active&&(format==='mp3'?audioReady:mp4Ready)
 const target=local?.title||preview?.title||''
 const clear=()=>{version.current++;running.current?.abort();clearDownloadFrame();clearReadyFile();setUrl('');setPreview(null);setLocal(null);setQuality('');setBusy(false);setOperation(null);setNotice('');setProgress(null);setCompleted(false);setDownloadHref('');if(picker.current)picker.current.value=''}
 const updateUrl=(value:string)=>{clearDownloadFrame();clearReadyFile();version.current++;setUrl(value);setPreview(null);setLocal(null);setQuality('');setOperation(null);setNotice('');setProgress(null);setCompleted(false);setDownloadHref('');if(picker.current)picker.current.value=''}
 const analyze=async()=>{
  if(busy)return
  const direct=parseDirectMediaLink(url)
  if(!direct&&!supportedSocialPlatform(url)){setNotice('Paste a public YouTube/Instagram page URL or a direct HTTPS MP3/MP4 file URL.');return}
  const op=++version.current,controller=new AbortController();running.current?.abort();running.current=controller
  clearReadyFile();setBusy(true);setOperation('analyze');setProgress({stage:direct?'Reading direct media details…':'Analyzing available media formats…'});setNotice('');setPreview(null);setLocal(null);setQuality('');setCompleted(false);setDownloadHref('')
  try{
   const info:MediaPreview=direct?await (async()=>{
    const details=await inspectDirectMedia(direct,controller.signal)
    return {url:direct.url,platform:'Direct media',title:direct.filename,author:'Browser direct',duration:details.duration,thumbnail:'',qualities:details.qualities,streams:[{kind:direct.kind==='mp4'?'mp4' as const:'audio' as const,url:direct.url,mimeType:direct.mimeType,quality:details.qualities[0]?.value}],audioAvailable:direct.kind==='mp3',sourceNote:'Direct media download requires source CORS permission.',remote:false}
   })():await mediaRequest<MediaPreview>('meta',{url:url.trim()},controller.signal)
   if(op!==version.current||controller.signal.aborted)return
   setPreview(info);setQuality(direct?info.qualities[0]?.value||'':highestConfirmedQuality(info.qualities));if(direct)setFormat(direct.kind);setProgress(null)
   if(!info.audioAvailable&&!info.qualities?.length)setNotice('This source returned no usable video or audio formats. Try another public post.')
  }catch(e){if(op===version.current&&!aborted(e))setNotice(explainMediaError(e))}
  finally{if(op===version.current){setBusy(false);setProgress(null);setOperation(null)}if(running.current===controller)running.current=null}
 }
 const chooseLocal=async(file?:File)=>{
  if(!file||busy)return
  const op=++version.current,controller=new AbortController();running.current?.abort();running.current=controller
  clearReadyFile();setBusy(true);setOperation('analyze');setProgress({stage:'Reading local media metadata…'});setNotice('');setPreview(null);setLocal(null);setUrl('');setQuality('');setCompleted(false);setDownloadHref('')
  try{const info=await inspectLocalFile(file,controller.signal)
   if(op!==version.current)return
   setLocal(info);setQuality(highestConfirmedQuality(info.qualities));setProgress(null)
   if(!info.qualities.length)setFormat('mp3')
  }catch(e){if(op===version.current&&!aborted(e))setNotice(explainMediaError(e))}
  finally{if(op===version.current){setBusy(false);setProgress(null);setOperation(null)}if(running.current===controller)running.current=null}
 }
 const start=async()=>{
  if(busy||!canDownload)return
  const controller=new AbortController()
  running.current?.abort();running.current=controller
  clearReadyFile();setBusy(true);setOperation('download');setCompleted(false);setDownloadHref('');setNotice('')
  setProgress({stage:'Preparing '+format.toUpperCase()+' download…'})
  try{
   // The native save destination must be chosen while the click gesture is active.
   // Unlike a synthetic <a>.click(), a closed writable stream confirms the file.
   const destination=!local&&preview?.remote!==false&&preview
    ?await chooseServerSaveDestination(outputName(preview.title,format),format):null
   if(controller.signal.aborted)return
   if(local){
    if(format==='mp4'){
     if(!selectedQuality||local.qualities[0]?.value!==quality)throw new MediaServiceError('Only the original, confirmed MP4 resolution can be saved.','QUALITY_UNAVAILABLE')
     offerBrowserSave(local.file,outputName(local.title,'mp4'))
    }else{
     const mp3=await encodeMp3Local(local.file,320,controller.signal,setProgress)
     if(controller.signal.aborted)return
     offerBrowserSave(mp3,outputName(local.title,'mp3'))
    }
   }else if(preview?.remote===false&&preview.streams.length){
    const stream=preview.streams[0]
    if(format==='mp4'&&stream.kind!=='mp4')throw new MediaServiceError('This direct link is audio, not MP4.','QUALITY_UNAVAILABLE')
    if(format==='mp3'&&stream.kind!=='audio')throw new MediaServiceError('Use a local file to convert direct MP4 to MP3.','UNSUPPORTED_CODEC')
    const blob=await readDirectSource(stream,format,controller.signal,setProgress,outputName(preview.title,format))
    if(controller.signal.aborted)return
    if(blob)offerBrowserSave(blob,outputName(preview.title,format))
    else {
     setProgress({stage:'Saved to your device',percent:100})
     setCompleted(true)
     setNotice('Media saved to your selected file.')
    }
   }else if(preview){
    const job=await mediaRequest<MediaJob>('start',{url:preview.url,format,quality:format==='mp4'?quality:undefined,bitrate:format==='mp3'?320:undefined},controller.signal)
    if(!job.url||!job.url.startsWith('/api/media?action=file&token='))throw new MediaServiceError('The media service returned an invalid download link.','BAD_DOWNLOAD_LINK')
    try{
     const blob=await streamSameOriginMedia(job.url,format,controller.signal,setProgress,destination)
     if(controller.signal.aborted)return
     if(blob)offerBrowserSave(blob,outputName(preview.title,format))
     else{
      setProgress(p=>({stage:'Saved to your device',percent:100,bytes:p?.bytes}))
      setCompleted(true)
      setNotice('Media saved to your selected file.')
     }
    }catch(error){
     if(error instanceof MediaServiceError&&error.code==='STREAM_TOO_LARGE'&&!destination){
      // Native browser download progress is not readable by website code.
      // No false 100% or "download complete" claim is displayed.
      setDownloadHref(job.url)
      downloadOnThisPage(job.url)
      setProgress({stage:'Large file sent to browser Downloads…'})
      setNotice('Open your browser Downloads panel to check transfer and completion.')
     }else throw error
    }
   }
  }catch(error){
   if(!aborted(error)){setCompleted(false);setProgress(null);setNotice(explainMediaError(error))}
  }finally{
   if(running.current===controller)running.current=null
   setBusy(false)
  }
 }
 const cancel=()=>{version.current++;clearDownloadFrame();clearReadyFile();running.current?.abort();running.current=null;setBusy(false);setOperation(null);setProgress(null);setDownloadHref('');setNotice('Operation cancelled. A browser-managed transfer may continue in Downloads.')}
 const formats=[{id:'mp3' as const,title:'MP3'},{id:'mp4' as const,title:'MP4'}]
 const cta=format==='mp3'?(preview?.remote===false?'Download original MP3':'Download MP3 · 320 kbps'):`Download MP4${quality?` · ${quality}p`:''}`
 const cannotDownload=active&&!canDownload
 return <SiteShell><Seo title="MP3 & MP4 Downloader for YouTube and Instagram | AUDIXO" description="Convert authorized public YouTube and Instagram videos into MP3 audio or MP4 video, using source-verified quality." path="/tools/social-video-downloader"/>
 <main className="page-shell ax39-converter ax59-converter">
  <div className="ax39-converter-hero"><div><div className="ax25-kicker"><i/> AUDIXO / MP3 &amp; MP4 DOWNLOADER</div><h1>MP3 &amp; MP4<br/><em>Downloader.</em></h1><p>Use a local media file, public direct MP3/MP4 URL, or authorized YouTube/Instagram link. Browser-direct media works when the source permits CORS.</p><div className="ax80-social-sites" aria-label="Popular social media sources">{['Instagram','YouTube'].map(site=><span key={site}>{site}</span>)}</div><div className={`ax39-server ${workerState==='offline'?'':'ready'}`}><i/>{workerState==='offline'?'Media service unavailable':workerState==='checking'?'Checking media service…':STATUS_START}</div></div><div className="ax39-hero-art" aria-hidden="true"><span className="ax39-art-orbit a"/><span className="ax39-art-orbit b"/><div className="ax39-art-disc"><span>♫</span></div><div className="ax39-art-chip one">MP3 · browser/local</div><div className="ax39-art-chip two">MP4 · source quality</div></div></div>
  <section className="ax39-converter-panel" aria-label="AUDIXO media converter">
   <div className="ax82-converter-actions"><span>CHOOSE YOUR FORMAT</span><button className="ax82-reset" type="button" onClick={clear} disabled={busy} aria-label="Reset downloader" title="Start over">×</button></div>
   <div className={'ax81-format-control ax107-format-switch '+(format==='mp4'?'is-mp4':'is-mp3')} role="group" aria-label="Choose MP3 audio or MP4 video">{formats.map(item=><button type="button" key={item.id} className={format===item.id?'active':''} aria-pressed={format===item.id} disabled={busy} onClick={()=>{clearDownloadFrame();clearReadyFile();setProgress(null);setOperation(null);setDownloadHref('');setFormat(item.id);setNotice('');setCompleted(false);if(item.id==='mp4')setQuality(highestConfirmedQuality(available))}}><span aria-hidden="true"><Icon name={item.id==='mp3'?'headphones':'video'} size={23}/></span><strong>{item.title}</strong></button>)}</div>
   <div className="ax39-steps">
    <div className="ax39-step"><span className="ax39-step-num">01</span><div className="ax39-step-content"><h2>Paste a social video link</h2><p>Use a YouTube/Instagram page link or a direct HTTPS MP3/MP4 file URL. Social page extraction still uses the media service and remains subject to platform restrictions.</p>
     <div className="ax39-urlbar"><div className="ax42-url-input"><span aria-hidden="true">↗</span><input aria-label="Social media video URL" type="url" inputMode="url" placeholder="YouTube / Instagram link, or direct HTTPS MP3/MP4 URL…" value={url} disabled={busy} onChange={e=>updateUrl(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy)void analyze()}}/>{url&&<button className="ax39-clear" aria-label="Clear URL" title="Clear URL" type="button" onClick={clear}>×</button>}</div><button type="button" disabled={busy||!url.trim()} className="ax39-analyze" onClick={()=>void analyze()}>{busy?'Checking…':'Analyze'} <span>↗</span></button></div>
     <div className="ax59-local-actions"><button type="button" className="ax107-local-import" disabled={busy} onClick={()=>picker.current?.click()}>＋ Import audio or video from your device</button><input ref={picker} type="file" hidden accept="audio/*,video/mp4,video/webm,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.webm" onChange={e=>{void chooseLocal(e.target.files?.[0]);e.target.value=''}}/></div>
     {busy&&operation==='analyze'&&progress&&<TransferProgress progress={progress} kind="analyze" onCancel={cancel}/>}
     {active&&<div className="ax39-preview">{preview?.thumbnail?<img src={preview.thumbnail} alt="Video thumbnail" loading="lazy" referrerPolicy="no-referrer"/>:<div className="ax59-local-icon" aria-hidden="true">♫</div>}<div><small>{local?'LOCAL FILE':(preview?.platform||'SOCIAL VIDEO')+' / AUDIXO'} · {shortTime(local?.duration||preview?.duration||0)}</small><strong title={target}>{target}</strong><span>{local?'Stored on this device':preview?.author||preview?.platform||'Public social video'}</span></div><b>✓</b></div>}
    </div></div>
    {true&&<div className="ax39-step"><span className="ax39-step-num">02</span><div className="ax39-step-content"><h2>{format==='mp3'?'Audio quality':'Video quality'}</h2>{format==='mp3'?<Mp3QualityRail bitrate={mp3Bitrate} duration={local?.duration||preview?.duration||0} disabled={busy} onChange={setMp3Bitrate} sourceIsDirect={preview?.remote===false}/>:<VideoQualityRail quality={quality} onChange={v=>{setQuality(v);clearReadyFile();setProgress(null);setOperation(null);setDownloadHref('');setCompleted(false)}} available={available} analyzed={active} disabled={busy} originalOnly={Boolean(local||preview?.remote===false)}/>}</div></div>}
    <div className="ax39-step"><span className="ax39-step-num">03</span><div className="ax39-step-content"><h2>Prepare &amp; download</h2>
     <button type="button" className="ax39-create ax42-download ax107-download" disabled={!canDownload||busy} onClick={()=>void start()}><span>{busy?'Preparing download…':cta}</span><b>↓</b></button>
     {cannotDownload&&<div className="ax59-limitation" role="status">{format==='mp3'?'No audio stream is available. Try a different video or a local file.':'No source resolution is available; try another video or a local MP4.'}</div>}
     {operation==='download'&&progress&&(busy||completed||Boolean(downloadHref)||Boolean(readyFile))&&<TransferProgress progress={progress} kind="download" onCancel={cancel} canCancel={busy}/>}
     {readyFile&&!busy&&<div className="ax107-ready-file" role="status"><span>Media is ready. Use Save file if the automatic browser download was blocked.</span><a href={readyFile.href} download={readyFile.filename}>↓ Save {readyFile.filename.toLowerCase().endsWith('.mp4')?'MP4':'MP3'} file</a></div>}
     {completed&&!busy&&<div className="ax59-complete" role="status">✓ File saved to the selected device location.</div>}
     
    </div></div>
   </div>
   <div className="ax39-converter-bottom"><span>Social sources</span><span>MP3 / MP4</span><span>Same-page download</span></div>
  </section>
  {notice&&<div className="ax39-alert ax59-alert" role="status" data-type={completed?'success':'info'}>{notice}</div>}
  <p className="ax59-source-note">Direct media files are downloaded by your browser only when the source permits CORS. YouTube/Instagram page links cannot be fully extracted by ordinary browser JavaScript; those still require the existing media service. Download only content you own or are authorized to use.</p>
 </main></SiteShell>
}
