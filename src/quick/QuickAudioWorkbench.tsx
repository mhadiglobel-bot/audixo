import {RotatingUploadLogo} from '../components/Logo'
import {AudixoSelect} from '../components/QualityRail'
import {emitAudixoSuccess,emitAudixoInteraction} from '../components/SoundExperience'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import StreamingStudio from '../editor/StreamingStudio'
import { localMetadata } from '../services/media'
import { decodeAudio, renderProject } from '../editor/audioEngine'
import { downloadBlob, encodeMp3, encodeWav } from '../editor/encoder'
import { saveMixToLibrary } from '../editor/library'
import { createClip, createProject, createTrack, defaultClipFx } from '../editor/project'
import { formatTime, safeFileName } from '../editor/utils'
import type { ClipFx } from '../editor/types'
import { fadeEnvelope, formatEditTime, parseEditTime } from './precision'

type QuickMode='trim'|'echo'|'slowed'|'pitch'|'spatial'
type Props={mode:QuickMode;title:string;eyebrow:string;description:string;tagline?:string}
type QuickPreset={name:string;note:string;apply:()=>void}
type AppliedEdit={id:string;label:string;remove:()=>void}

const defaults={gainDb:0,speed:1,fadeIn:0,fadeOut:0,delayMs:240,delayWet:.18,feedback:.24,reverb:.28,pitch:0,motionMode:'8d' as '8d'|'16d',motionDepth:.78,motionHz:.16,pan:0}

const quickTools:Array<{mode:QuickMode;label:string;path:string;glyph:string}>=[
 {mode:'trim',label:'Trim Audio',path:'/tools/trim-audio',glyph:'✂'},
 {mode:'echo',label:'Echo & Delay',path:'/tools/echo',glyph:'◉'},
 {mode:'slowed',label:'Slowed + Reverb',path:'/tools/slowed-reverb',glyph:'◈'},
 {mode:'pitch',label:'Pitch',path:'/tools/pitch',glyph:'♫'},
 {mode:'spatial',label:'8D / 16D Spatial Motion',path:'/tools/spatial-motion',glyph:'◎'},
]

const modeGuide:Record<QuickMode,{plain:string;result:string;tip:string}>={
  trim:{plain:'Keep the section you love, fade the edges and save the result.',result:'A clean trimmed file with optional fades.',tip:'Drag the two edge handles first. Use START / END only when you need exact millisecond timing.'},
  echo:{plain:'Make the sound repeat, from subtle space to dramatic echo.',result:'Adjustable delay, wet mix and repeat tail.',tip:'Start with Vocal Echo, preview, then reduce Feedback if repeats feel too long.'},
  slowed:{plain:'Slow the pace, soften the edges and open up the space.',result:'Slower song edits with either pitch-lock or tape-style depth.',tip:'Start with Pitch-lock dream for a slower feel without intentionally dropping the voice pitch.'},
  pitch:{plain:'Turn your track deeper or brighter with easy pitch controls.',result:'Deeper or brighter tape-style pitch.',tip:'Negative values sound deeper. Positive values sound brighter.'},
  spatial:{plain:'Add moving stereo motion made for headphones.',result:'Stylized 8D or wider 16D stereo movement.',tip:'Use headphones. Lower orbit speed feels smoother and less distracting.'},
}

function Slider({label,value,min,max,step,onChange,display,help,active=false,disabled=false,toggle}:{label:string;value:number;min:number;max:number;step:number;onChange:(v:number)=>void;display?:string;help?:string;active?:boolean;disabled?:boolean;toggle?:()=>void}){
 const progress=Math.max(0,Math.min(100,((value-min)/Math.max(.0001,max-min))*100))
 const adjust=(direction:number)=>onChange(Math.min(max,Math.max(min,Math.round((value+direction*step)*1000)/1000)))
 return <div className={'v13-slider ax96-slider ax108-slider'+(active?' is-active':'')}>
  <div className="ax108-slider-heading"><div className="ax96-slider-description"><strong>{label}</strong>{help&&<small>{help}</small>}</div><output>{display ?? value}</output>{toggle&&<button type="button" role="switch" aria-label={label+' enabled'} aria-checked={active} className={'ax102-switch ax108-small-switch'+(active?' is-on':'')} onClick={toggle}><span className="ax102-switch-track" aria-hidden="true"><i/></span></button>}</div>
  <div className="ax96-slider-input ax108-slider-input">
   <button type="button" aria-label={'Decrease '+label} disabled={disabled||value<=min} onClick={()=>adjust(-1)}>−</button>
   <div className="ax108-slider-rail" style={{'--ax108-progress':progress+'%'} as CSSProperties}>
    <div aria-hidden="true" className="ax108-slider-fill"/>
    <input aria-label={label} aria-valuetext={display} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e=>onChange(Number(e.target.value))}/>
   </div>
   <button type="button" aria-label={'Increase '+label} disabled={disabled||value>=max} onClick={()=>adjust(1)}>+</button>
  </div>
 </div>
}

function TimeField({label,value,onChange}:{label:string;value:number;onChange:(seconds:number)=>void}){
 const [draft,setDraft]=useState<string|null>(null)
 const [invalid,setInvalid]=useState(false)
 const commit=(raw:string)=>{
  const next=parseEditTime(raw)
  if(next===null){setInvalid(true);return}
  setInvalid(false);setDraft(null);onChange(next)
 }
 return <label><span>{label}</span><input type="text" autoComplete="off" spellCheck={false} aria-label={label+' time'} aria-invalid={invalid} value={draft??formatEditTime(value)} onChange={e=>{setInvalid(false);setDraft(e.currentTarget.value)}} onBlur={e=>{if(draft!==null)commit(e.currentTarget.value)}} onKeyDown={e=>{
  if(e.key==='Enter'){e.preventDefault();commit(e.currentTarget.value)}
  if(e.key==='Escape'){setInvalid(false);setDraft(null)}
 }}/>{invalid&&<small role="status">Enter a time like 00:12.500.</small>}</label>
}

type SegmentOption={value:string;label:string}
function SegmentedControl({label,value,options,onChange,tone='green'}:{label:string;value:string;options:SegmentOption[];onChange:(value:string)=>void;tone?:'green'|'pink'|'violet'}){
 const activeIndex=Math.max(0,options.findIndex(option=>option.value===value))
 const activeValue=options[activeIndex]?.value
 const style={"--ax100-option-count":options.length,"--ax100-option-width":(100/options.length)+"%","--ax100-shift":(activeIndex*100)+"%"} as CSSProperties
 return <div className={'ax100-segmented'+(tone==='pink'?' is-pink':tone==='violet'?' is-violet':'')+(activeValue==='off'?' is-neutral':'')} role="group" aria-label={label} style={style}>
  {options.map(option=><button key={option.value} type="button" aria-pressed={value===option.value} className={value===option.value?'active':''} onClick={()=>onChange(option.value)}>{option.label}</button>)}
 </div>
}
function SettingToggle({label,help,value,onChange,tone='green'}:{label:string;help:string;value:boolean;onChange:(value:boolean)=>void;tone?:'green'|'pink'|'violet'}){
 return <div className="ax100-setting-row ax102-setting-row">
  <div className="ax100-setting-copy"><strong>{label}</strong><small>{help}</small></div>
  <button type="button" role="switch" aria-label={label} aria-checked={value} className={'ax102-switch'+(value?' is-on':'')+(tone==='pink'?' is-pink':tone==='violet'?' is-violet':'')} onClick={()=>onChange(!value)}>
   <span className="ax102-switch-track" aria-hidden="true"><i/></span><span className="ax102-switch-state">{value?'On':'Off'}</span>
  </button>
 </div>
}

type Peak={min:number;max:number}
const waveCache=new WeakMap<AudioBuffer,Map<number,Peak[]>>()
function waveformPeaks(buffer:AudioBuffer,cols:number,start=0,end=buffer.duration){
 let bins=waveCache.get(buffer)
 if(!bins){bins=new Map();waveCache.set(buffer,bins)}
 const whole=start===0&&end===buffer.duration
 if(whole&&bins.has(cols))return bins.get(cols)!
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
 const peaks=Array.from({length:cols},(_,x)=>{
  const frame=(v:number)=>Math.min(buffer.length,Math.floor((start+(end-start)*v)*buffer.sampleRate))
  const a=frame(x/cols),b=Math.max(a+1,frame((x+1)/cols))
  let min=0,max=0
  for(let i=a;i<b;i+=Math.max(1,Math.floor((b-a)/32))){
   for(const ch of channels){const v=ch[i]||0;min=Math.min(min,v);max=Math.max(max,v)}
  }
  return {min,max}
 })
 if(whole){if(bins.size>5)bins.clear();bins.set(cols,peaks)}
 return peaks
}
function drawWave(canvas:HTMLCanvasElement,buffer:AudioBuffer,trimStart=0,trimEnd=buffer.duration,fadeIn=0,fadeOut=0,viewStart=0,viewEnd=buffer.duration){
 const rect=canvas.getBoundingClientRect();if(rect.width<2||rect.height<2||viewEnd<=viewStart)return
 const dpr=Math.min(window.devicePixelRatio||1,3);canvas.width=Math.floor(rect.width*dpr);canvas.height=Math.floor(rect.height*dpr)
 const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height)
 const center=rect.height/2,amp=rect.height*.43,cols=Math.max(80,Math.ceil(rect.width))
 const peaks=waveformPeaks(buffer,cols,viewStart,viewEnd),span=viewEnd-viewStart
 const gradient=ctx.createLinearGradient(0,0,rect.width,0)
 gradient.addColorStop(0,'#13e5a9');gradient.addColorStop(.34,'#18d9eb');gradient.addColorStop(.67,'#9259ed');gradient.addColorStop(1,'#f238cc')
 const px=(time:number)=>(time-viewStart)/span*rect.width
 const paint=(a:number,b:number,faded:boolean)=>{
  a=Math.max(viewStart,a);b=Math.min(viewEnd,b);if(b<=a)return
  const min=Math.max(0,Math.floor((a-viewStart)/span*(cols-1))),max=Math.min(cols-1,Math.ceil((b-viewStart)/span*(cols-1)))
  const points=[a,...Array.from({length:max-min+1},(_,i)=>viewStart+(i+min)/(cols-1)*span).filter(t=>t>a&&t<b),b]
  const edge=(t:number,side:'min'|'max')=>center+peaks[Math.max(0,Math.min(cols-1,Math.round((t-viewStart)/span*(cols-1))))][side]*amp*(faded?fadeEnvelope(t,trimStart,trimEnd,fadeIn,fadeOut):1)
  ctx.beginPath();ctx.moveTo(px(points[0]),edge(points[0],'max'))
  points.slice(1).forEach(t=>ctx.lineTo(px(t),edge(t,'max')))
  points.slice().reverse().forEach(t=>ctx.lineTo(px(t),edge(t,'min')))
  ctx.closePath();ctx.fillStyle=faded?gradient:'rgba(114,132,169,.30)';ctx.fill()
 }
 ctx.strokeStyle='rgba(33,58,86,.16)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,center+.5);ctx.lineTo(rect.width,center+.5);ctx.stroke()
 paint(viewStart,trimStart,false);paint(trimEnd,viewEnd,false);paint(trimStart,trimEnd,true)
}

/** Short fades are only a few pixels wide in a full-length song; these views magnify the actual changed region. */
function FadeDetail({buffer,start,end,fadeIn,fadeOut,side}:{buffer:AudioBuffer;start:number;end:number;fadeIn:number;fadeOut:number;side:'in'|'out'}){
 const ref=useRef<HTMLCanvasElement>(null),len=side==='in'?fadeIn:fadeOut
 useEffect(()=>{
  const canvas=ref.current;if(!canvas||!len)return
  const span=Math.min(end-start,len*1.25)
  const render=()=>drawWave(canvas,buffer,start,end,fadeIn,fadeOut,side==='in'?start:end-span,side==='in'?start+span:end)
  render();const observer=new ResizeObserver(render);observer.observe(canvas);return()=>observer.disconnect()
 },[buffer,start,end,fadeIn,fadeOut,side,len])
 return <div className="ax108-fade-detail"><span>Fade {side} <b>{len.toFixed(2)} s</b></span><canvas ref={ref} aria-hidden="true"/></div>
}

/** Custom A/B transport with accurate play time, seeking, mute and rate controls. */
function AudioCompareTransport({audioRef,src,onStart,kind,sourceDuration=0}:{audioRef:RefObject<HTMLAudioElement>;src:string;onStart:()=>void;kind:'original'|'edited';sourceDuration?:number}){
 const [playing,setPlaying]=useState(false),[position,setPosition]=useState(0),[length,setLength]=useState(0)
 const [muted,setMuted]=useState(false),[rate,setRate]=useState(1),[playError,setPlayError]=useState(false)
 useEffect(()=>{setPlaying(false);setPosition(0);setLength(0);setMuted(false);setRate(1);setPlayError(false);if(audioRef.current){audioRef.current.muted=false;audioRef.current.playbackRate=1}},[src,audioRef])
 const effectiveLength=kind==='original'&&sourceDuration>0?sourceDuration:length
 const toggle=()=>{const audio=audioRef.current;if(!audio)return;if(!audio.paused){audio.pause();return}void audio.play().catch(()=>{setPlaying(false);setPlayError(true)})}
 const seek=(next:number)=>{const audio=audioRef.current;if(!audio)return;const max=Math.max(.01,Math.min(effectiveLength,Number.isFinite(audio.duration)?audio.duration:effectiveLength));audio.currentTime=Math.min(max,Math.max(0,next));setPosition(audio.currentTime)}
 useEffect(()=>{
  if(!playing)return
  const audio=audioRef.current;if(!audio)return
  let id=0,last=0
  const sync=(now:number)=>{
   if(now-last>33){last=now;const next=Number.isFinite(audio.currentTime)?audio.currentTime:0;setPosition(next);if(Number.isFinite(audio.duration)&&audio.duration>0)setLength(v=>Math.abs(v-audio.duration)>.2?audio.duration:v)}
   if(!audio.paused&&!audio.ended)id=requestAnimationFrame(sync)
  }
  id=requestAnimationFrame(sync)
  return()=>cancelAnimationFrame(id)
 },[playing,audioRef])
 const pct=effectiveLength>0?Math.min(100,Math.max(0,position/effectiveLength*100)):0
 return <div className={`ax69-transport ax69-transport-${kind}`}>
  <audio ref={audioRef} preload="metadata" src={src} onPlay={()=>{setPlaying(true);setPlayError(false);onStart()}} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);const audio=audioRef.current;if(audio)setPosition(audio.duration)}} onTimeUpdate={e=>setPosition(e.currentTarget.currentTime)} onSeeking={e=>setPosition(e.currentTarget.currentTime)} onSeeked={e=>setPosition(e.currentTarget.currentTime)} onLoadedMetadata={e=>setLength(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)} onDurationChange={e=>setLength(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)} onError={()=>setPlayError(true)} aria-label={`${kind==='original'?'Original':'Processed'} audio`} />
  <div className="ax69-transport-main">
   <button type="button" className="ax69-play" onClick={toggle} aria-label={`${playing?'Pause':'Play'} ${kind} audio`}><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{playing?<path d="M8 5h3v14H8zm5 0h3v14h-3z"/>:<path d="m9 5 11 7-11 7z"/>}</svg></button>
   <div className="ax69-transport-meter"><input type="range" min="0" max={Math.max(.01,effectiveLength)} step=".01" value={Math.min(position,Math.max(.01,effectiveLength))} onChange={e=>seek(Number(e.target.value))} disabled={!effectiveLength} aria-label={`Seek ${kind} audio`} style={{'--ax69-progress':`${pct}%`} as CSSProperties}/><div className="ax69-transport-time"><span>{formatTime(position)}</span><span>{formatTime(effectiveLength)}</span></div></div>
   <button type="button" className={`ax69-mute ${muted?'is-muted':''}`} onClick={()=>{const next=!muted;setMuted(next);if(audioRef.current)audioRef.current.muted=next}} aria-label={`${muted?'Unmute':'Mute'} ${kind} audio`}>{muted?'◌':'♪'}</button>
   <AudixoSelect className="ax70-speed-select" ariaLabel={`${kind} playback speed`} value={String(rate)} options={[{value:'0.75',label:'0.75×'},{value:'1',label:'1×'},{value:'1.25',label:'1.25×'},{value:'1.5',label:'1.5×'}]} onChange={v=>{const next=Number(v);setRate(next);if(audioRef.current)audioRef.current.playbackRate=next}}/>
  </div>{playError&&<small className="ax69-player-error">Audio could not be played in this browser.</small>}
 </div>
}

export default function QuickAudioWorkbench({mode,title,eyebrow,description,tagline}:Props){
  const inputRef=useRef<HTMLInputElement|null>(null);const canvasRef=useRef<HTMLCanvasElement|null>(null);const waveRef=useRef<HTMLDivElement|null>(null);const workbenchRef=useRef<HTMLElement|null>(null);const originalPlayerRef=useRef<HTMLAudioElement|null>(null);const editedPlayerRef=useRef<HTMLAudioElement|null>(null);const [dropActive,setDropActive]=useState(false)
  const bufferRef=useRef<AudioBuffer|null>(null);const [fileName,setFileName]=useState('');const [duration,setDuration]=useState(0);const [trimStart,setTrimStart]=useState(0);const [trimEnd,setTrimEnd]=useState(0)
  const [gainDb,setGainDb]=useState(defaults.gainDb);const [speed,setSpeed]=useState(defaults.speed);const [fadeIn,setFadeIn]=useState(defaults.fadeIn);const [fadeOut,setFadeOut]=useState(defaults.fadeOut)
  const [delayMs,setDelayMs]=useState(mode==='slowed'?140:defaults.delayMs);const [delayWet,setDelayWet]=useState(mode==='slowed'?.04:defaults.delayWet);const [feedback,setFeedback]=useState(mode==='slowed'?.12:defaults.feedback);const [reverb,setReverb]=useState(defaults.reverb);const [pitch,setPitch]=useState(defaults.pitch);const [preservePitch,setPreservePitch]=useState(mode==='slowed')
  const [echoEnabled,setEchoEnabled]=useState(true);const [pitchEnabled,setPitchEnabled]=useState(true);const [motionMode,setMotionMode]=useState<'off'|'8d'|'16d'>(defaults.motionMode);const [motionDepth,setMotionDepth]=useState(defaults.motionDepth);const [motionHz,setMotionHz]=useState(defaults.motionHz);const [pan,setPan]=useState(defaults.pan)
  const [format,setFormat]=useState<'mp3'|'wav'>('mp3');const [kbps,setKbps]=useState(320);const [saveLibrary,setSaveLibrary]=useState(true);const [busy,setBusy]=useState('');const [message,setMessage]=useState('')
  const autoRequestRef=useRef(''),latestRenderKeyRef=useRef('');const [previewUrl,setPreviewUrl]=useState('');const [sourceUrl,setSourceUrl]=useState('');const [previewDirty,setPreviewDirty]=useState(false);const [controlsCollapsed,setControlsCollapsed]=useState(false);const [isFullscreen,setIsFullscreen]=useState(false);const [isPseudoFullscreen,setIsPseudoFullscreen]=useState(false)
  const [longFile,setLongFile]=useState<File|null>(null);const [longDuration,setLongDuration]=useState(0)
  const guide=modeGuide[mode]
  const manualPreview=duration>90

  // Revoke URLs independently: replacing the preview must NOT invalidate original audio.
  useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl])
  useEffect(()=>()=>{if(sourceUrl)URL.revokeObjectURL(sourceUrl)},[sourceUrl])
  useEffect(()=>{const canvas=canvasRef.current,buffer=bufferRef.current;if(!canvas||!buffer)return;const draw=()=>drawWave(canvas,buffer,trimStart,trimEnd,Math.min(fadeIn,(trimEnd-trimStart)/2),Math.min(fadeOut,(trimEnd-trimStart)/2));draw();const ro=new ResizeObserver(draw);ro.observe(canvas);return()=>ro.disconnect()},[duration,trimStart,trimEnd,fadeIn,fadeOut])
  useEffect(()=>{const on=()=>{const active=Boolean(document.fullscreenElement);setIsFullscreen(active);if(active)setIsPseudoFullscreen(false)};document.addEventListener('fullscreenchange',on);return()=>document.removeEventListener('fullscreenchange',on)},[])
  useEffect(()=>{if(!isPseudoFullscreen)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous}},[isPseudoFullscreen])
  useEffect(()=>{if(bufferRef.current)setPreviewDirty(true)},[trimStart,trimEnd,gainDb,speed,fadeIn,fadeOut,delayMs,delayWet,feedback,reverb,pitch,preservePitch,motionMode,motionDepth,motionHz,pan,echoEnabled,pitchEnabled])

  const selectedDuration=Math.max(.001,trimEnd-trimStart)
 const fadeLimit=Math.min(22,selectedDuration/2)
 useEffect(()=>{setFadeIn(current=>Math.min(current,fadeLimit));setFadeOut(current=>Math.min(current,fadeLimit))},[fadeLimit])
  const selectionStyle=useMemo(()=>({left:`${duration?trimStart/duration*100:0}%`,width:`${duration?(trimEnd-trimStart)/duration*100:0}%`}),[duration,trimStart,trimEnd])
  // Visual fade envelope is drawn directly into the source-aware canvas.

  const resetFx=()=>{setEchoEnabled(true);setPitchEnabled(true);setGainDb(0);setSpeed(1);setFadeIn(0);setFadeOut(0);setDelayMs(mode==='slowed'?140:defaults.delayMs);setDelayWet(mode==='slowed'?.04:defaults.delayWet);setFeedback(mode==='slowed'?.12:defaults.feedback);setReverb(defaults.reverb);setPitch(0);setPreservePitch(mode==='slowed');setMotionMode('8d');setMotionDepth(defaults.motionDepth);setMotionHz(defaults.motionHz);setPan(defaults.pan);setMessage('Settings reset to a clean edit.')}
  const toggleFullscreen=async()=>{if(isPseudoFullscreen){setIsPseudoFullscreen(false);return}try{if(document.fullscreenElement){await document.exitFullscreen();return}const el=workbenchRef.current;if(el?.requestFullscreen){try{await el.requestFullscreen();return}catch(error){console.warn('Native fullscreen unavailable, using in-page maximize.',error)}}setIsPseudoFullscreen(true)}catch{setIsPseudoFullscreen(true)}}

  const loadFile=async(file?:File)=>{if(!file)return;setBusy('Reading audio…');setMessage('');try{const seconds=await localMetadata(file).catch(()=>0);if(seconds>600||file.size>70*1024*1024){if(!seconds)throw new Error('Your browser could not read the full duration. Try an MP3 or WAV source.');if(mode==='trim'){setLongFile(file);setLongDuration(seconds);return}throw new Error('Use a recording under 10 minutes for browser effects, or trim it in the Full Editor first.')}const buffer=await decodeAudio(await file.arrayBuffer());bufferRef.current=buffer;setFileName(file.name);setDuration(buffer.duration);setTrimStart(0);setTrimEnd(buffer.duration);resetFx();setSourceUrl(URL.createObjectURL(file));setPreviewUrl('');setPreviewDirty(true);setMessage(buffer.duration>90?'Audio loaded. Use Preview Edit when you are ready to render.':'Audio loaded. Your processed preview prepares automatically.')}catch(error){console.error(error);setMessage(error instanceof Error?error.message:'This file could not be decoded in the current browser.')}finally{setBusy('')}}

  const setTrim=(kind:'start'|'end',t:number)=>{const gap=Math.min(.02,duration);if(kind==='start')setTrimStart(Math.max(0,Math.min(t,trimEnd-gap)));else setTrimEnd(Math.min(duration,Math.max(t,trimStart+gap)))}
  const setHandleFromX=(kind:'start'|'end',clientX:number)=>{const host=waveRef.current;if(!host||!duration)return;const r=host.getBoundingClientRect();const t=Math.max(0,Math.min(duration,((clientX-r.left)/r.width)*duration));setTrim(kind,t)}
  const nudgeHandle=(kind:'start'|'end',e:React.KeyboardEvent)=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
   e.preventDefault();const current=kind==='start'?trimStart:trimEnd
   setTrim(kind,e.key==='Home'?0:e.key==='End'?duration:current+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?1:.1))
  }
  const startHandle=(kind:'start'|'end',e:ReactPointerEvent)=>{e.preventDefault();e.stopPropagation();const move=(ev:PointerEvent)=>setHandleFromX(kind,ev.clientX);const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up)};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true});window.addEventListener('pointercancel',up,{once:true})}

  const makeProject=()=>{const raw=bufferRef.current;if(!raw)throw new Error('No audio loaded');const project=createProject(fileName.replace(/\.[^/.]+$/,'')||'Audixo Quick Edit');const track=createTrack('Audio',0);const clip=createClip({bufferId:'quick-buffer',fileName,start:0,offset:trimStart,duration:selectedDuration});const fx:ClipFx={...defaultClipFx,gainDb,fadeIn:Math.min(fadeIn,selectedDuration/2),fadeOut:Math.min(fadeOut,selectedDuration/2)}
    if(mode==='trim')fx.speed=speed
    if(mode==='echo'){fx.delayMs=delayMs;fx.delayWet=echoEnabled?delayWet:0;fx.feedback=echoEnabled?feedback:0;fx.limiter=true}
    if(mode==='slowed'){fx.speed=speed;fx.preservePitch=preservePitch;fx.reverb=reverb;fx.delayMs=delayMs;fx.delayWet=delayWet;fx.feedback=feedback;fx.compressor=true;fx.limiter=true}
    if(mode==='pitch'){fx.tapePitchSemitones=pitchEnabled?pitch:0;fx.gainDb=gainDb;fx.limiter=true}
    if(mode==='spatial'){fx.motionMode=motionMode;fx.motionDepth=motionDepth;fx.motionHz=motionHz;fx.pan=pan;fx.reverb=.08;fx.limiter=true}
    clip.fx=fx;track.clips.push(clip);project.tracks.push(track);return{project,buffers:new Map([['quick-buffer',raw]])}}

  const render=async()=>{const {project,buffers}=makeProject();return renderProject(project,buffers,{normalize:true,stereoRepair:true,sampleRate:44100})}
  const previewKey=[sourceUrl,trimStart,trimEnd,gainDb,speed,fadeIn,fadeOut,delayMs,delayWet,feedback,reverb,pitch,preservePitch,motionMode,motionDepth,motionHz,pan,echoEnabled,pitchEnabled].join('|')
  latestRenderKeyRef.current=previewKey

  const preview=async()=>{if(!bufferRef.current)return;const expected=previewKey;setBusy('Preparing processed audio…');try{const {buffer}=await render();const url=URL.createObjectURL(encodeWav(buffer));if(latestRenderKeyRef.current===expected){setPreviewUrl(url);setPreviewDirty(false);setMessage('Your processed audio is ready. Play either version to compare.')}else URL.revokeObjectURL(url)}catch(error){console.error(error);setMessage('Automatic preview unavailable. Choose Try preview to retry.')}finally{setBusy('')}}
  useEffect(()=>{
   if(manualPreview||!sourceUrl||!previewDirty||!!busy||!bufferRef.current||autoRequestRef.current===previewKey)return
   const timer=window.setTimeout(()=>{autoRequestRef.current=previewKey;void preview()},1100)
   return()=>window.clearTimeout(timer)
  },[sourceUrl,previewDirty,busy,previewKey,manualPreview])

  const exportAudio=async()=>{if(!bufferRef.current)return;setBusy('Preparing download…');try{const {buffer}=await render();const blob=format==='mp3'?await encodeMp3(buffer,kbps):encodeWav(buffer);const base=safeFileName(fileName.replace(/\.[^/.]+$/,'')||'audiox-audio');downloadBlob(blob,`${base}-${mode}.${format}`);if(saveLibrary)await saveMixToLibrary({name:`${base} · ${title}`,blob,format,kbps,duration:buffer.duration});emitAudixoSuccess();setMessage(`${format.toUpperCase()} downloaded${saveLibrary?' and saved to your local Library':''}.`)}catch(error){console.error(error);setMessage('Export failed in this browser. Try MP3/WAV source audio or another current browser.')}finally{setBusy('')}}

  const presets:QuickPreset[]=mode==='trim'?
    [
      {name:'Clean cut',note:'Normal volume · no fades',apply:()=>{setGainDb(0);setSpeed(1);setFadeIn(0);setFadeOut(0)}},
      {name:'Smooth edges',note:'Gentle 0.8 sec fades',apply:()=>{setGainDb(0);setSpeed(1);setFadeIn(Math.min(.8,selectedDuration/4));setFadeOut(Math.min(.8,selectedDuration/4))}},
      {name:'Voice clip',note:'Small lift + soft edges',apply:()=>{setGainDb(1.5);setSpeed(1);setFadeIn(Math.min(.15,selectedDuration/4));setFadeOut(Math.min(.25,selectedDuration/4))}},
      {name:'Soft intro',note:'1.2 sec fade-in',apply:()=>{setFadeIn(Math.min(1.2,selectedDuration/3));setFadeOut(0)}},
      {name:'Soft outro',note:'1.5 sec fade-out',apply:()=>{setFadeIn(0);setFadeOut(Math.min(1.5,selectedDuration/3))}},
    ]
    :mode==='echo'?
    [
      {name:'Light echo',note:'Short and subtle',apply:()=>{setDelayMs(170);setDelayWet(.12);setFeedback(.10)}},
      {name:'Vocal echo',note:'Balanced repeat',apply:()=>{setDelayMs(280);setDelayWet(.22);setFeedback(.24)}},
      {name:'Deep echo',note:'Longer repeat tail',apply:()=>{setDelayMs(480);setDelayWet(.34);setFeedback(.42)}},
      {name:'Tight slap',note:'Fast single-repeat feel',apply:()=>{setDelayMs(95);setDelayWet(.18);setFeedback(.07)}},
      {name:'Wide repeat',note:'Long airy repeats',apply:()=>{setDelayMs(390);setDelayWet(.26);setFeedback(.31)}},
    ]
    :mode==='slowed'?
    [
      {name:'Pitch-lock soft',note:'0.92× · voice stays close',apply:()=>{setSpeed(.92);setPreservePitch(true);setReverb(.18);setDelayMs(135);setDelayWet(.03);setFeedback(.08)}},
      {name:'Pitch-lock dream',note:'0.82× · wide reverb',apply:()=>{setSpeed(.82);setPreservePitch(true);setReverb(.36);setDelayMs(155);setDelayWet(.04);setFeedback(.10)}},
      {name:'Tape slowed',note:'0.78× · naturally deeper',apply:()=>{setSpeed(.78);setPreservePitch(false);setReverb(.34);setDelayMs(145);setDelayWet(.04);setFeedback(.12)}},
      {name:'Original pitch space',note:'1.00× · reverb only',apply:()=>{setSpeed(1);setPreservePitch(true);setReverb(.30);setDelayMs(120);setDelayWet(.02);setFeedback(.06)}},
      {name:'Echo + pitch lock',note:'0.88× · soft spacious tail',apply:()=>{setSpeed(.88);setPreservePitch(true);setReverb(.28);setDelayMs(290);setDelayWet(.18);setFeedback(.24)}},
      {name:'Gentle slowed',note:'0.95× · subtle reverb',apply:()=>{setSpeed(.95);setPreservePitch(true);setReverb(.14);setDelayMs(115);setDelayWet(.02);setFeedback(.05)}},
    ]
    :mode==='pitch'?
    [
      {name:'Deep',note:'−6 semitones',apply:()=>setPitch(-6)},
      {name:'Natural low',note:'−3 semitones',apply:()=>setPitch(-3)},
      {name:'Bright',note:'+4 semitones',apply:()=>setPitch(4)},
      {name:'Light lift',note:'+2 semitones',apply:()=>setPitch(2)},
      {name:'Very deep',note:'−9 semitones',apply:()=>setPitch(-9)},
    ]
    :[
      {name:'Smooth orbit',note:'8D · slow movement',apply:()=>{setMotionMode('8d');setMotionDepth(.76);setMotionHz(.14)}},
      {name:'Wide orbit',note:'8D · stronger movement',apply:()=>{setMotionMode('8d');setMotionDepth(.92);setMotionHz(.2)}},
      {name:'16D motion',note:'Wider layered movement',apply:()=>{setMotionMode('16d');setMotionDepth(.96);setMotionHz(.23)}},
      {name:'Slow headphone sweep',note:'8D · very gentle orbit',apply:()=>{setMotionMode('8d');setMotionDepth(.64);setMotionHz(.08)}},
      {name:'Fast orbit',note:'16D · energetic movement',apply:()=>{setMotionMode('16d');setMotionDepth(.86);setMotionHz(.36)}},
    ]

  const applied=useMemo<AppliedEdit[]>(()=>{
    const items:AppliedEdit[]=[]
    if(duration>0&&(trimStart>.001||trimEnd<duration-.001))items.push({id:'trim-range',label:`Trim · ${formatEditTime(trimStart)} → ${formatEditTime(trimEnd)}`,remove:()=>{setTrimStart(0);setTrimEnd(duration)}})
    if(Math.abs(gainDb)>.01)items.push({id:'output-gain',label:`Output ${gainDb>0?'+':''}${gainDb.toFixed(1)} dB`,remove:()=>setGainDb(0)})
    if(fadeIn>.01)items.push({id:'fade-in',label:`Fade in · ${fadeIn.toFixed(2)} s`,remove:()=>setFadeIn(0)})
    if(fadeOut>.01)items.push({id:'fade-out',label:`Fade out · ${fadeOut.toFixed(2)} s`,remove:()=>setFadeOut(0)})
    if(mode==='echo'){
      if(!echoEnabled)items.push({id:'echo-bypass',label:'Echo bypassed',remove:()=>setEchoEnabled(true)})
      if(echoEnabled&&Math.abs(delayMs-defaults.delayMs)>1)items.push({id:'delay-time',label:`Delay · ${Math.round(delayMs)} ms`,remove:()=>setDelayMs(defaults.delayMs)})
      if(echoEnabled&&Math.abs(delayWet-defaults.delayWet)>.005)items.push({id:'echo-amount',label:`Echo · ${Math.round(delayWet*100)}%`,remove:()=>setDelayWet(defaults.delayWet)})
      if(echoEnabled&&Math.abs(feedback-defaults.feedback)>.005)items.push({id:'feedback',label:`Feedback · ${Math.round(feedback*100)}%`,remove:()=>setFeedback(defaults.feedback)})
    }
    if(mode==='slowed'){
      if(Math.abs(speed-1)>.005)items.push({id:'speed',label:`Speed · ${speed.toFixed(2)}×`,remove:()=>setSpeed(1)})
      if(!preservePitch)items.push({id:'tape-pitch',label:'Tape pitch',remove:()=>setPreservePitch(true)})
      if(Math.abs(reverb-defaults.reverb)>.005)items.push({id:'reverb',label:`Reverb · ${Math.round(reverb*100)}%`,remove:()=>setReverb(defaults.reverb)})
      if(Math.abs(delayWet-.04)>.005)items.push({id:'slowed-echo',label:`Echo · ${Math.round(delayWet*100)}%`,remove:()=>setDelayWet(.04)})
      if(Math.abs(delayMs-140)>1)items.push({id:'slowed-delay',label:`Delay · ${Math.round(delayMs)} ms`,remove:()=>setDelayMs(140)})
      if(Math.abs(feedback-.12)>.005)items.push({id:'slowed-feedback',label:`Feedback · ${Math.round(feedback*100)}%`,remove:()=>setFeedback(.12)})
    }
    if(mode==='pitch'){
      if(!pitchEnabled)items.push({id:'pitch-bypass',label:'Pitch bypassed',remove:()=>setPitchEnabled(true)})
      else if(pitch!==0)items.push({id:'pitch',label:`Pitch · ${pitch>0?'+':''}${pitch} st`,remove:()=>setPitch(0)})
    }
    if(mode==='spatial'){
      if(motionMode==='off')items.push({id:'spatial-mode',label:'Spatial motion off',remove:()=>setMotionMode('8d')})
      else if(motionMode==='16d')items.push({id:'spatial-mode',label:'16D motion',remove:()=>setMotionMode('8d')})
      if(Math.abs(motionDepth-defaults.motionDepth)>.005)items.push({id:'motion-depth',label:`Depth · ${Math.round(motionDepth*100)}%`,remove:()=>setMotionDepth(defaults.motionDepth)})
      if(Math.abs(motionHz-defaults.motionHz)>.005)items.push({id:'orbit-speed',label:`Orbit · ${motionHz.toFixed(2)} Hz`,remove:()=>setMotionHz(defaults.motionHz)})
      if(Math.abs(pan-defaults.pan)>.005)items.push({id:'spatial-pan',label:Math.abs(pan)<.01?'Pan · Center':pan<0?`Pan · ${Math.round(Math.abs(pan)*100)}% L`:`Pan · ${Math.round(pan*100)}% R`,remove:()=>setPan(defaults.pan)})
    }
    return items
  },[duration,trimStart,trimEnd,mode,gainDb,speed,fadeIn,fadeOut,delayMs,delayWet,feedback,reverb,pitch,preservePitch,motionMode,motionDepth,motionHz,pan,echoEnabled,pitchEnabled])

  if(longFile)return <StreamingStudio file={longFile} duration={longDuration} onBack={()=>setLongFile(null)}/>
  const ruler=[0,.25,.5,.75,1]
  return <div className={`v13-quick-page ax27-quick-page ax98-quick-page mode-${mode}`}>
    <section className="page-shell v13-tool-hero ax27-tool-hero"><div><div className="eyebrow"><span/> {eyebrow}</div><h1 className="ax47-tool-heading">{title}</h1>{tagline&&<p className="ax47-tool-tagline">{tagline}</p>}<p>{description}</p></div><div className="v13-beginner-flow ax27-beginner-flow"><span><b>01 · Upload</b><small>choose audio</small></span><i>→</i><span><b>02 · Adjust</b><small>{title} only</small></span><i>→</i><span><b>03 · Preview</b><small>listen first</small></span><i>→</i><span><b>04 · Download</b><small>MP3 / WAV</small></span></div></section>

    <nav className="page-shell ax98-tool-switcher" aria-label="Quick audio editors">
      {quickTools.map(tool=><Link key={tool.mode} to={tool.path} className={mode===tool.mode?'is-active':''} aria-current={mode===tool.mode?'page':undefined}><span className="ax98-tool-glyph" aria-hidden="true">{tool.glyph}</span><span>{tool.label}</span></Link>)}
    </nav>
    <p className="page-shell ax102-session-note">Switching editors starts a new session. Download your result before opening another tool.</p>

    <section ref={workbenchRef} className={`page-shell v13-workbench v13-neon-frame ax27-workbench ax97-workbench ax98-workbench ${controlsCollapsed?'is-controls-collapsed':''} ${isFullscreen?'is-fullscreen':''} ${isPseudoFullscreen?'is-pseudo-fullscreen':''}`}>
      <div className="ax102-workbench-intro"><strong>{guide.plain}</strong><span>{guide.tip}</span></div>
      <div className="v13-workbench-bar ax27-source-bar ax98-source-bar"><div className="ax98-source-meta"><span className="v13-status-dot"/><strong>{fileName||'No audio loaded yet'}</strong>{duration>0&&<span className="ax98-source-duration">{formatTime(duration,true)}</span>}{duration>0&&<span className="ax98-source-kind">Source audio</span>}{!duration&&<small>Upload an MP3 or WAV to open the timeline.</small>}</div><div className="ax98-source-actions"><button className="button button-glass" onClick={()=>inputRef.current?.click()}>{fileName?'Replace audio':'Upload audio'}</button>{bufferRef.current&&<button className="button button-glass" onClick={()=>setControlsCollapsed(v=>!v)}>{controlsCollapsed?'Show settings':'Hide settings'}</button>}<button className="button button-glass" onClick={toggleFullscreen}>{isFullscreen||isPseudoFullscreen?'Exit maximized':'Maximize'}</button></div></div>
      <input ref={inputRef} type="file" hidden accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" onChange={e=>{loadFile(e.target.files?.[0]);e.target.value=''}}/>

      {!bufferRef.current?<button type="button" className={`v13-empty-upload ax27-empty-upload ax28-cinematic-upload ax68-upload-zone ${dropActive?'is-dragover':''}`} onClick={()=>inputRef.current?.click()}
        onDragEnter={e=>{e.preventDefault();setDropActive(true)}} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';setDropActive(true)}}
        onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDropActive(false)}}
        onDrop={e=>{e.preventDefault();setDropActive(false);void loadFile(e.dataTransfer.files?.[0])}}>
        <div className="ax68-upload-logo-plate"><RotatingUploadLogo label={`AUDIXO · ${mode.toUpperCase()} STUDIO`}/></div>
        <strong>Your sound, reimagined.</strong><span>Drop a track here. Shape its next version with precision.</span>
        <span className="ax68-upload-choose">Choose audio file <i aria-hidden="true">↗</i></span>
        <div className="ax28-upload-formats"><b>MP3</b><b>WAV</b><b>M4A</b><b>FLAC</b><b>OGG</b></div>
        <em>Private to your browser · Preview before exporting</em>
      </button>:<>
        <div className="v13-progress-strip ax27-progress-strip"><span className="done">✓ Audio ready</span><span className={!controlsCollapsed?'active':''}>Adjust {title}</span><span className={previewUrl&&!previewDirty?'done':''}>Preview</span><span>Download</span></div>
        <div className={`ax27-quick-grid ${controlsCollapsed?'single':''}`}>
          <div className="ax108-media-column"><section className="v13-wave-card ax27-timeline-card">
            <header className="ax27-timeline-head"><div><small>YOUR TIMELINE</small><strong>{fileName}</strong></div><div><span>ACTIVE RANGE</span><b>{formatEditTime(trimStart)} → {formatEditTime(trimEnd)}</b></div></header>
            <div className="ax27-ruler">{ruler.map(v=><span key={v}>{formatTime(duration*v)}</span>)}</div>
            <div className="v13-wave ax27-wave" ref={waveRef} onPointerDown={e=>{if((e.target as HTMLElement).closest('button'))return;const r=e.currentTarget.getBoundingClientRect();const t=Math.max(0,Math.min(duration,((e.clientX-r.left)/r.width)*duration));const d1=Math.abs(t-trimStart),d2=Math.abs(t-trimEnd);setTrim(d1<d2?'start':'end',t)}}>
              <canvas ref={canvasRef}/><div className="ax27-wave-grid"/>
              <div className="v13-wave-dim left" style={{width:`${duration?trimStart/duration*100:0}%`}}/><div className="v13-wave-dim right" style={{width:`${duration?(duration-trimEnd)/duration*100:0}%`}}/>
              <div className="v13-wave-selection" style={selectionStyle}><button className="start" aria-label="Trim start" onPointerDown={e=>startHandle('start',e)} onKeyDown={e=>nudgeHandle('start',e)}/><button className="end" aria-label="Trim end" onPointerDown={e=>startHandle('end',e)} onKeyDown={e=>nudgeHandle('end',e)}/><span className="v13-duration-chip">{formatTime(selectedDuration,true)}</span></div>
            </div>
            <div className="v13-time-fields ax27-time-fields ax108-time-fields">
              <TimeField label="Start" value={trimStart} onChange={v=>setTrim('start',v)}/>
              <TimeField label="End" value={trimEnd} onChange={v=>setTrim('end',v)}/>
              <div><span>Selected</span><strong>{formatEditTime(selectedDuration)}</strong></div>
              <button type="button" onClick={()=>{setTrimStart(0);setTrimEnd(duration)}}>Use full audio</button>
            </div>
            {(fadeIn>0||fadeOut>0)&&bufferRef.current&&<section className="ax108-fade-details" aria-label="Magnified fade regions"><small>EDGE DETAIL · ZOOMED</small><div>
              {fadeIn>0&&<FadeDetail buffer={bufferRef.current} start={trimStart} end={trimEnd} fadeIn={fadeIn} fadeOut={fadeOut} side="in"/>}
              {fadeOut>0&&<FadeDetail buffer={bufferRef.current} start={trimStart} end={trimEnd} fadeIn={fadeIn} fadeOut={fadeOut} side="out"/>}
            </div></section>}

          </section>

        <section className={`ax68-compare-stage ax108-compare-stage ${previewUrl&&previewDirty?'is-stale':''}`} aria-label="Compare original and processed audio">
          <header className="ax68-compare-heading"><div><small>LISTEN & COMPARE</small><strong>Original vs. edited</strong></div><span>{previewUrl&&!previewDirty?'Edited preview ready':'Original audio available'}</span></header>
          <div className="ax68-compare-grid">
            <article className="ax68-compare-audio ax68-compare-original"><div className="ax68-player-title"><span className="ax68-player-icon">♫</span><div><small>01 / SOURCE</small><strong>Original audio</strong></div><b>UNCHANGED</b></div>
              <AudioCompareTransport audioRef={originalPlayerRef} src={sourceUrl} kind="original" sourceDuration={duration} onStart={()=>editedPlayerRef.current?.pause()}/>
              <p>The untouched original track.</p>
            </article>
            <article className="ax68-compare-audio ax68-compare-edited"><div className="ax68-player-title"><span className="ax68-player-icon">✦</span><div><small>02 / PROCESSED</small><strong>Edited preview</strong></div><b>{previewUrl&&!previewDirty?'READY':previewUrl&&previewDirty?'CHANGED':'PENDING'}</b></div>
              {previewUrl&&!previewDirty?<AudioCompareTransport audioRef={editedPlayerRef} src={previewUrl} kind="edited" onStart={()=>originalPlayerRef.current?.pause()}/>:
               <div className="ax96-preview-pending" role="status"><i className="ax96-preview-spinner" aria-hidden="true"/><span>{busy?'Processing your edit…':manualPreview?'Ready when you are. Render the edited preview on demand.':previewDirty?'Preparing your new sound…':'The preview is being prepared.'}</span><button type="button" disabled={Boolean(busy)} onClick={()=>void preview()}>Try preview <span aria-hidden="true">↗</span></button></div>}
              <p>{previewUrl&&!previewDirty?'Play your processed sound.':manualPreview?'Long audio only renders a new preview when you ask.':'Your processed preview updates automatically after every adjustment.'}</p>
            </article>
          </div>
        </section>
          </div>
          {!controlsCollapsed&&<aside className="v13-controls-card ax27-control-dock">
            <div className="v13-controls-head ax27-controls-head"><div><small>DEDICATED SETTINGS</small><strong>{title}</strong><p>{guide.tip}</p></div><button onClick={resetFx}>Reset</button></div>
            <div className="v13-preset-row ax27-preset-row">{presets.map(p=><button key={p.name} onClick={()=>{p.apply();if(mode==='echo')setEchoEnabled(true);if(mode==='pitch')setPitchEnabled(true);emitAudixoInteraction();setMessage(`${p.name} preset applied. ${manualPreview?'Use Preview Edit when ready.':'Your preview updates automatically.'}`)}}><strong>{p.name}</strong><small>{p.note}</small></button>)}</div>
            {mode==='echo'&&<><SettingToggle label="Echo processing" help="Enable or bypass the entire echo chain." value={echoEnabled} onChange={setEchoEnabled}/><div className={`v13-slider-grid ax100-slider-stack ${!echoEnabled?'ax71-controls-bypassed':''}`}><Slider label="Delay time" help="Space between repeats" value={delayMs} min={40} max={900} step={5} display={`${Math.round(delayMs)} ms`} active onChange={setDelayMs}/><Slider label="Echo amount" help="How much repeat you hear" value={delayWet} min={0} max={.6} step={.01} display={`${Math.round(delayWet*100)}%`} active={delayWet>.01} onChange={setDelayWet}/><Slider label="Feedback" help="How long repeats continue" value={feedback} min={0} max={.7} step={.01} display={`${Math.round(feedback*100)}%`} active={feedback>.01} onChange={setFeedback}/><Slider label="Output volume" help="Final loudness" value={gainDb} min={-18} max={6} step={.5} display={`${gainDb>0?'+':''}${gainDb.toFixed(1)} dB`} active={Math.abs(gainDb)>.01} onChange={setGainDb}/></div></>}
            {mode==='slowed'&&<><SettingToggle label="Pitch Lock" help={preservePitch?"Preserve the voice pitch while slowing.":"Use tape-style pitch movement."} value={preservePitch} onChange={setPreservePitch}/><div className="v13-slider-grid ax97-slider-group ax100-slider-stack"><Slider label="Slow speed" help="Lower number = slower" value={speed} min={.5} max={1} step={.01} display={`${speed.toFixed(2)}×`} active={Math.abs(speed-1)>.01} onChange={setSpeed}/><Slider label="Reverb" help="Room / space amount" value={reverb} min={0} max={.7} step={.01} display={`${Math.round(reverb*100)}%`} active={reverb>.01} onChange={setReverb}/><Slider label="Echo amount" help="Repeat mixed into slowed audio" value={delayWet} min={0} max={.45} step={.01} display={`${Math.round(delayWet*100)}%`} active={delayWet>.045} onChange={setDelayWet}/><Slider label="Echo delay" help="Time between repeats" value={delayMs} min={60} max={600} step={5} display={`${Math.round(delayMs)} ms`} active={delayWet>.045} onChange={setDelayMs}/></div></>}
            {mode==='pitch'&&<><SettingToggle label="Pitch processing" help="Bypass pitch without losing your chosen semitone value." value={pitchEnabled} onChange={setPitchEnabled}/><div className={`v13-slider-grid ax100-slider-stack ${!pitchEnabled?'ax71-controls-bypassed':''}`}><Slider label="Pitch" help="Deep ↔ bright" value={pitch} min={-12} max={12} step={1} display={`${pitch>0?'+':''}${pitch} st`} active={pitch!==0} onChange={setPitch}/><Slider label="Output volume" help="Final loudness" value={gainDb} min={-18} max={6} step={.5} display={`${gainDb>0?'+':''}${gainDb.toFixed(1)} dB`} active={Math.abs(gainDb)>.01} onChange={setGainDb}/></div></>}
            {mode==='spatial'&&<><div className="ax100-mode-control"><div className="ax100-mode-heading"><strong>Stereo motion</strong><small>8D / 16D movement</small></div><SegmentedControl label="Spatial motion mode" value={motionMode} options={[{value:'off',label:'Off'},{value:'8d',label:'8D'},{value:'16d',label:'16D'}]} onChange={next=>setMotionMode(next as 'off'|'8d'|'16d')} tone="violet"/></div><div className={`v13-slider-grid ax97-slider-group ax100-slider-stack ${motionMode==='off'?'is-bypassed':''}`}><Slider label="Motion depth" help="How far left/right" value={motionDepth} min={0} max={.98} step={.01} display={`${Math.round(motionDepth*100)}%`} active={motionDepth>.01&&motionMode!=='off'} onChange={setMotionDepth}/><Slider label="Orbit speed" help="How quickly sound moves" value={motionHz} min={.03} max={.8} step={.01} display={`${motionHz.toFixed(2)} Hz`} active={motionMode!=='off'} onChange={setMotionHz}/><Slider label="Pan" help="Position the stereo image" value={pan} min={-1} max={1} step={.01} display={Math.abs(pan)<.01?'Center':pan<0?`${Math.round(Math.abs(pan)*100)}% L`:`${Math.round(pan*100)}% R`} active={Math.abs(pan)>.01} onChange={setPan}/></div></>}

            <section className="ax108-fades" aria-label="Audio fades">
              <div className="ax108-fade-heading">FADES</div>
              {([{label:'Fade in',value:fadeIn,set:setFadeIn},{label:'Fade out',value:fadeOut,set:setFadeOut}]).map(({label,value,set})=>
                <Slider key={label} label={label} value={value} min={0} max={fadeLimit} step={.05} display={value?value.toFixed(2)+' s':'Off'} active={value>0} disabled={value<=0} toggle={()=>set(value>0?0:Math.min(.8,selectedDuration/4))} onChange={set}/>)}
            </section>
          </aside>}
        </div>
        <section className="ax108-edit-rack" aria-label="Applied edits">
          <header><div><span>YOUR EDIT STACK</span><h2>Applied edits <b>{applied.length}</b></h2></div><button type="button" disabled={!applied.length} onClick={()=>{applied.forEach(item=>item.remove());setMessage('Adjustments cleared. Default settings restored.')}}>Clear all edits</button></header>
          {applied.length?<div className="ax108-edit-grid">{applied.map(item=>{
            const [title,...rest]=item.label.split(' · ')
            return <article className="ax108-edit-card" key={item.id}><i aria-hidden="true">✦</i><div><strong>{title}</strong><small>{rest.length?rest.join(' · '):'Active'}</small></div><button type="button" title={'Remove '+title} aria-label={'Remove '+title} onClick={item.remove}>×</button></article>
          })}</div>:<p>No edits yet. Any changes you make will appear here.</p>}
        </section>
        <section className="ax27-export-dock"><div><label>FORMAT<AudixoSelect ariaLabel="Audio export format" value={format} options={[{value:'mp3',label:'MP3'},{value:'wav',label:'WAV'}]} onChange={v=>setFormat(v as 'mp3'|'wav')}/></label>{format==='mp3'&&<label>QUALITY<AudixoSelect ariaLabel="Audio bitrate" value={String(kbps)} options={[96,128,192,256,320].map(v=>({value:String(v),label:`${v} kbps`}))} onChange={v=>setKbps(Number(v))}/></label>}<label className="v13-check"><input type="checkbox" checked={saveLibrary} onChange={e=>setSaveLibrary(e.target.checked)}/><span>Save to Library</span></label></div><div><button className="button button-glass" disabled={Boolean(busy)} onClick={preview}>{previewDirty&&previewUrl?'Refresh Preview':'Preview Edit'}</button><button className="button button-primary" disabled={Boolean(busy)} onClick={exportAudio}>{busy||`Download ${format.toUpperCase()}`}</button></div></section>

        {message&&<div className="v13-tool-message ax27-tool-message">{message}</div>}
      </>}
    </section>
  </div>
}
