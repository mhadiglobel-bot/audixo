import {useEffect,useMemo,useRef,useState,type ChangeEvent} from 'react'
import Seo from '../components/Seo'
import SiteShell from '../components/SiteShell'
import {activeLineIndex,alignLyricReference,downloadBlob,drawLyrics,editLine,fromWordCues,lyricFormats,lyricThemes,parseLyricText,renderLyricMp4,stamp,wordsText,type Aspect,type LyricLine,type Theme} from '../services/lyricsVideo'
import {transcribeLyrics,type LyricLanguage,type TranscriptionProgress} from '../services/lyricsTranscription'
import '../styles/lyrics-video.css'

const limitSeconds=10*60
const errorText=(e:unknown)=>e instanceof Error?e.message:'This operation could not be completed.'
async function downsample(buffer:AudioBuffer):Promise<Float32Array>{
 const offline=new OfflineAudioContext(1,Math.ceil(buffer.duration*16000),16000)
 const source=offline.createBufferSource()
 source.buffer=buffer;source.connect(offline.destination);source.start()
 return (await offline.startRendering()).getChannelData(0)
}
export default function LyricsVideoMaker(){
 const [file,setFile]=useState<File|null>(null),[buffer,setBuffer]=useState<AudioBuffer|null>(null),[url,setUrl]=useState('')
 const [title,setTitle]=useState(''),[lines,setLines]=useState<LyricLine[]>([]),[plain,setPlain]=useState('')
 const [theme,setTheme]=useState<Theme>('midnight'),[aspect,setAspect]=useState<Aspect>('landscape'),[offset,setOffset]=useState(0)
 const [time,setTime]=useState(0),[playing,setPlaying]=useState(false),[status,setStatus]=useState(''),[warning,setWarning]=useState('')
 const [language,setLanguage]=useState<LyricLanguage>('auto')
 const [aiProgress,setAiProgress]=useState<TranscriptionProgress|null>(null)
 const [busy,setBusy]=useState<'load'|'ai'|'render'|null>(null),[percent,setPercent]=useState(0)
 const canvasRef=useRef<HTMLCanvasElement>(null),audioRef=useRef<HTMLAudioElement>(null),cancelRef=useRef<AbortController|null>(null)
 const format=lyricFormats[aspect]
 const duration=buffer?.duration||0,current=useMemo(()=>activeLineIndex(lines,time+offset),[lines,time,offset])
 useEffect(()=>{const canvas=canvasRef.current;if(canvas)drawLyrics(canvas,lines,time,{title,theme,offset})},[lines,time,title,theme,offset,aspect])
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
 useEffect(()=>()=>cancelRef.current?.abort(),[])
 useEffect(()=>{
  if(!playing)return
  let frame:number
  const tick=()=>{const next=audioRef.current?.currentTime;if(next!==undefined)setTime(next);frame=requestAnimationFrame(tick)}
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[playing])
 const load=async(event:ChangeEvent<HTMLInputElement>)=>{
  const chosen=event.target.files?.[0];if(!chosen)return
  if(chosen.size>85*1024*1024){setWarning('Choose a file below 85 MB for browser processing.');return}
  cancelRef.current?.abort();setBusy('load');setWarning('');setStatus('Decoding audio locally…');setUrl('');setLines([]);setTime(0);setPlain('');setOffset(0)
  try{
   const ctx=new AudioContext();let decoded:AudioBuffer
   try{decoded=await ctx.decodeAudioData(await chosen.arrayBuffer())}finally{await ctx.close()}
   if(decoded.duration>limitSeconds)throw Error('This browser version supports audio up to 10 minutes.')
   if(!decoded.duration||!Number.isFinite(decoded.duration))throw Error('Unable to read the audio duration.')
   setBuffer(decoded);setFile(chosen);setTitle(chosen.name.replace(/\.[^.]+$/,'').slice(0,100));setUrl(URL.createObjectURL(chosen))
   setStatus('Audio ready. Select Start lyrics to detect and sync the words.')
  }catch(e){setBuffer(null);setFile(null);setStatus('');setWarning(errorText(e))}
  finally{setBusy(null)}
 }
 const paste=()=>{if(!buffer)return;const result=parseLyricText(plain,duration);setLines(result.lines);setStatus('Lyrics added. Untimed lines use approximate placement; check and set the line times before export.');setWarning('')}
 const matchReference=()=>{
  const result=alignLyricReference(plain,lines)
  if(!result){setWarning('Not enough words matched to sync these exact lyrics. Your draft was kept. Try a closer transcript, or import a timed .LRC.');return}
  setLines(result);setWarning('')
  setStatus(result.every(l=>l.wordTiming)?'Your exact words were matched to detected timestamps. Listen once to verify the sync.':'Your exact words were matched to detected line times. Unmatched words are not highlighted individually.')
 }
 const ai=async()=>{
  if(!buffer||busy)return
  const c=new AbortController();cancelRef.current=c;setBusy('ai');setWarning('');setStatus('');setAiProgress({phase:'loading',detail:'Preparing audio locally…'})
  try{
   const audio=await downsample(buffer)
   if(c.signal.aborted)return
   const words=await transcribeLyrics(audio,language,c.signal,setAiProgress)
   const generated=fromWordCues(words,duration)
   if(!generated.length)throw Error('Audixo could not find reliable timed vocals in this audio. Try a clearer vocal clip or import a timed .LRC file.')
   setLines(generated)
   setStatus(generated.some(line=>!line.wordTiming)?'Roman-script draft ready. Some or all lines have line timing only. Check them against the vocals.':'Roman-script lyrics draft ready. Play the preview and check the words against the vocals before exporting.')
  }catch(e){if(!c.signal.aborted)setWarning(errorText(e))}
  finally{
   if(cancelRef.current===c){cancelRef.current=null;setBusy(null);setAiProgress(null)}
  }
 }
 const cancel=()=>{
  cancelRef.current?.abort();cancelRef.current=null
  setStatus(busy==='ai'?'Lyrics generation cancelled. You can try again.':'Export cancelled. Your lyric edits are still here.')
  setAiProgress(null);setBusy(null)
 }
 const importLrc=async(e:ChangeEvent<HTMLInputElement>)=>{const chosen=e.target.files?.[0];if(chosen&&buffer){const text=await chosen.text();setPlain(text);const result=parseLyricText(text,duration);setLines(result.lines);setStatus('LRC imported. Line times retained; no word timing was provided.');setWarning('')}}
 const changeLine=(index:number,patch:{start?:number;end?:number;text?:string})=>setLines(old=>old.map((l,i)=>i===index?editLine(l,patch,duration):l))
 const startExport=async()=>{
  if(!buffer||!lines.length||busy)return
  const c=new AbortController();cancelRef.current=c;setBusy('render');setPercent(0);setWarning('');setStatus('Preparing local MP4 export…')
  const deadline=window.setTimeout(()=>{if(cancelRef.current===c){c.abort();cancelRef.current=null;setBusy(null);setStatus('');setWarning('Export did not finish within five minutes. Try a shorter clip. Your lyric edits are saved for retry.')}},5*60*1000)
  try{
   const blob=await renderLyricMp4({audio:buffer,lines,title,theme,aspect,offset,onProgress:value=>{if(!c.signal.aborted)setPercent(value)},signal:c.signal})
   if(c.signal.aborted)return
   downloadBlob(blob,(title||'AUDIXO Lyrics')+' - Lyrics Video');setStatus('MP4 created. Check your browser Downloads folder.')
  }catch(e){if(!c.signal.aborted)setWarning('MP4 export failed: '+errorText(e))}
  finally{window.clearTimeout(deadline);if(cancelRef.current===c){cancelRef.current=null;setBusy(null)}}
 }
 const toggle=()=>{const audio=audioRef.current;if(!audio)return;if(audio.paused){audio.play().catch(e=>setWarning('Playback failed: '+errorText(e)))}else audio.pause()}
 return <SiteShell><Seo title="AI Lyrics Video Maker — Audio to MP4" description="Create a lyrical MP4 from your own audio. Transcribe lyrics locally, edit Roman text and timing, preview word highlighting and export MP4." path="/tools/lyrics-video-maker"/>
 <main className="page-shell ax-lyrics">
  <header className="ax-lyrics-hero"><div><span className="ax-lyrics-kicker">AUDIXO / CREATIVE TOOLS</span><h1>Turn your sound into<br/><em>a lyric video.</em></h1><p>Choose a song, sync the lyrics, and export a word-by-word video. Your song stays on this device.</p></div><span className="ax-lyrics-hint">AUDIO → WORDS → MOTION → MP4</span></header>
  <div className="ax-lyrics-grid">
   <section className="ax-lyrics-work" aria-label="Lyrics video setup">
    <section className="ax-lyrics-panel"><div className="ax-lyrics-heading"><b>01</b><div><h2>Your audio</h2><p>MP3, WAV or similar · Up to 10 minutes</p></div></div>
     <label className="ax-lyrics-upload"><input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg" onChange={e=>void load(e)} disabled={busy!==null}/><span>♫</span><strong>{file?.name||'Choose an audio file'}</strong><small>{file?stamp(duration)+' · audio stays on this device':'Select a song from your device'}</small></label>
     {file&&<label className="ax-lyrics-field">Video title<input value={title} onChange={e=>setTitle(e.target.value.slice(0,100))}/></label>}
    </section>
    <section className="ax-lyrics-panel"><div className="ax-lyrics-heading"><b>02</b><div><h2>Lyrics &amp; timing</h2><p>Transcribe the vocals in Roman script. First use downloads the model to your device.</p></div></div>
     <label className="ax-lyrics-field ax-lyrics-language">Song language<select value={language} onChange={e=>setLanguage(e.target.value as LyricLanguage)} disabled={busy!==null}>
      <option value="auto">Auto-detect</option><option value="hi">Hindi / Haryanvi</option><option value="mr">Marathi</option><option value="ur">Urdu</option><option value="pa">Punjabi</option><option value="en">English</option><option value="ar">Arabic</option><option value="fr">French</option><option value="pt">Portuguese</option><option value="es">Spanish</option>
     </select><small>{language==='hi'?'Uses Hindi recognition as a starting point for Haryanvi. Check dialect spellings in preview.':'English stays as-is. Other supported lyrics use Roman script without translation.'}</small></label>
     <button className="ax-lyrics-generate" disabled={!buffer||busy!==null} onClick={()=>void ai()}>✦ {busy==='ai'?'Generating lyrics…':lines.length?'Regenerate lyrics':'Start lyrics'}</button>
     {aiProgress&&<div className="ax-lyrics-activity" role="status"><strong>{aiProgress.phase==='loading'?'01 · Prepare engine':'02 · Sync lyrics'}</strong><span>{aiProgress.detail}</span>{aiProgress.percent!==undefined&&<progress max={100} value={aiProgress.percent}/>}<button onClick={cancel}>Cancel generation</button></div>}
     {!busy&&warning&&<p className="ax-lyrics-error" role="alert">{warning}</p>}
     <details className="ax-lyrics-advanced"><summary>Use exact lyrics or a timed .LRC</summary>
     <div className="ax-lyrics-actions"><label className={'ax-lyrics-pick'+(!buffer?' disabled':'')}>Import .LRC<input type="file" accept=".lrc,.txt,text/plain" disabled={!buffer||busy!==null} onChange={e=>void importLrc(e)}/></label></div>
     <label className="ax-lyrics-field">Or paste lyrics (one line per row; optional [mm:ss.xx] timestamps)<textarea rows={5} placeholder={'Dil diyan gallan\nKarange naal naal beh ke\n\nOr paste timed [00:12.40] lines…'} value={plain} onChange={e=>setPlain(e.target.value)} disabled={!buffer||busy!==null}/></label>
     <div className="ax-lyrics-actions"><button onClick={matchReference} disabled={!plain.trim()||!lines.some(l=>l.wordTiming)||busy!==null}>Match exact lyrics to audio</button><button onClick={paste} disabled={!plain.trim()||!buffer||busy!==null}>Apply manually / with timestamps</button><small>For exact spellings, generate a draft first, paste your lyrics and match them to its timings. Uncertain words never get invented timestamps.</small></div>
     </details>
     {lines.length>0&&<><div className="ax-lyrics-subhead"><h3>Review &amp; correct lyrics</h3><span>{lines.length} lines · {lines.every(line=>line.wordTiming)?'word timing draft':'includes line-only timing'}</span></div>
      <div className="ax-lyrics-lines">{lines.map((line,i)=><div key={line.id} className={'ax-lyrics-row'+(i===current?' active':'')}>
       <button className="ax-lyrics-jump" onClick={()=>{if(audioRef.current){const target=Math.max(0,Math.min(duration,line.start-offset));audioRef.current.currentTime=target;setTime(target)}}} title="Seek to this line">▶</button>
       <label>Start <input aria-label={'Line '+(i+1)+' start seconds'} type="number" min="0" max={duration} step=".1" value={Number(line.start.toFixed(2))} onChange={e=>changeLine(i,{start:Number(e.target.value)})}/></label>
       <label>End <input aria-label={'Line '+(i+1)+' end seconds'} type="number" min="0" max={duration} step=".1" value={Number(line.end.toFixed(2))} onChange={e=>changeLine(i,{end:Number(e.target.value)})}/></label>
       <input key={wordsText(line)} aria-label={'Line '+(i+1)+' text'} defaultValue={wordsText(line)} onBlur={e=>{if(e.target.value!==wordsText(line))changeLine(i,{text:e.target.value})}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
       <button aria-label={'Delete line '+(i+1)} title="Delete line" onClick={()=>setLines(old=>old.filter((_,j)=>j!==i))}>×</button>
      </div>)}</div></>}
    </section>
    <section className="ax-lyrics-panel"><div className="ax-lyrics-heading"><b>03</b><div><h2>Export settings</h2><p>Choose a static frame and the video dimensions.</p></div></div>
     <div className="ax-lyrics-options"><div><strong>Static theme</strong><div className="ax-lyrics-themes">{(Object.entries(lyricThemes) as [Theme,typeof lyricThemes[Theme]][]).map(([key,look])=><button key={key} aria-pressed={theme===key} onClick={()=>setTheme(key)}><span style={{background:'linear-gradient(130deg,'+look.colors[0]+','+look.colors[1]+')',color:look.colors[2]}}>Aa<i/></span><strong>{look.name}</strong></button>)}</div></div><div><strong>Aspect ratio</strong><div className="ax-lyrics-aspects">{(Object.entries(lyricFormats) as [Aspect,typeof lyricFormats[Aspect]][]).map(([key,mode])=><button key={key} aria-pressed={aspect===key} onClick={()=>setAspect(key)}><i className={key}/><b>{mode.ratio}</b><span>{mode.name}</span></button>)}</div></div>
      <label className="ax-lyrics-field">Lyric sync offset <span>{offset.toFixed(1)}s</span><input type="range" min="-5" max="5" step=".1" value={offset} onChange={e=>setOffset(Number(e.target.value))}/></label></div>
     <button className="ax-lyrics-export" disabled={!buffer||!lines.length||busy!==null} onClick={()=>void startExport()}>↓ {busy==='render'?'Rendering MP4 · '+percent+'%':'Download lyric video · MP4'}</button>
     {busy==='render'&&<div className="ax-lyrics-activity" role="status"><strong>{percent===0?'Preparing MP4 encoder':percent<10?'Encoding original audio':percent>=80?'Finishing MP4':'Rendering lyric frames'}</strong><progress max={100} value={percent}/><button onClick={cancel}>Cancel export</button></div>}
     <small className="ax-lyrics-note">Rendering is local and can be demanding for long tracks. On supported browsers, MP4 exports directly. If native MP4 encoding is missing, Audixo loads a local FFmpeg fallback. Only use music you own or have rights to reproduce.</small>
    </section>
    {status&&<div className="ax-lyrics-status" role="status"><p>{status}</p></div>}
   </section>
   <aside className="ax-lyrics-preview" aria-label="Live video preview"><div className="ax-lyrics-preview-top"><span>LIVE PREVIEW</span><strong>{format.ratio} · {format.width} × {format.height}</strong></div>
    <div className={'ax-lyrics-screen '+aspect}><canvas width={format.width} height={format.height} ref={canvasRef}/></div>
    <audio ref={audioRef} src={url||undefined} onTimeUpdate={e=>setTime(e.currentTarget.currentTime)} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} preload="metadata"/>
    <div className="ax-lyrics-transport"><button aria-label={playing?'Pause preview':'Play preview'} onClick={toggle} disabled={!buffer}>{playing?'❚❚':'▶'}</button><span>{stamp(time)}</span><input aria-label="Seek song" type="range" min="0" max={Math.max(.1,duration)} step=".05" value={time} onChange={e=>{if(audioRef.current){audioRef.current.currentTime=Number(e.target.value);setTime(Number(e.target.value))}}} disabled={!buffer}/><span>{stamp(duration)}</span></div>
    <p className="ax-lyrics-preview-note">Words highlight only when word timings exist. Listen and adjust the lyrics or sync offset before exporting.</p>
   </aside>
  </div>
 </main></SiteShell>
}
