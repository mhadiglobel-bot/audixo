/** Source-backed, animated downloader quality controls. */
import type {CSSProperties, KeyboardEvent as ReactKeyboardEvent} from 'react'
export const bitrateSteps=[64,128,192,256,320] as const
export const defaultVideoHeight='1080'
const supportedVideoHeights=[144,240,360,480,720,1080,1440,2160,4320]
export type Mp3Bitrate=(typeof bitrateSteps)[number]
export type AvailableVideoQuality={value:string;label:string}
export function confirmedVideoOptions(available:AvailableVideoQuality[]):AvailableVideoQuality[]{
 if(!Array.isArray(available))return []
 const heights=new Map<number,string>()
 for(const item of available){
  const value=String(item?.value||'').replace(/p$/i,'').trim()
  if(!/^\d{2,4}$/.test(value))continue
  const height=Number(value)
  if(Number.isInteger(height)&&height>=144&&height<=4320)heights.set(height,/^\d{2,4}\s×\s\d{2,4}$/.test(item.label)?item.label:height+'p')
 }
 return [...heights].sort(([a],[b])=>a-b).map(([height,label])=>({value:String(height),label}))
}
export function highestConfirmedQuality(available:AvailableVideoQuality[]):string{return confirmedVideoOptions(available).at(-1)?.value||''}
export function isSelectableVideoTarget(value:string,available:AvailableVideoQuality[]):boolean{return confirmedVideoOptions(available).some(o=>o.value===value)}
export function matchVideoQuality(requested:string,available:AvailableVideoQuality[]):string{
 const options=confirmedVideoOptions(available),target=Number(requested)
 if(!Number.isFinite(target)||!requested)return options.at(-1)?.value||''
 return options.reduce((best,current)=>Math.abs(Number(current.value)-target)<Math.abs(Number(best.value)-target)?current:best,options[0]||{value:'',label:''}).value
}

export function SnapRail({labels,index,onIndex,disabled=false,ariaLabel}:{labels:string[];index:number;onIndex:(n:number)=>void;disabled?:boolean;ariaLabel:string}){
 const maximum=Math.max(0,labels.length-1),selected=Math.max(0,Math.min(maximum,index))
 const position=(i:number)=>maximum?i/maximum*100:50
 const style={'--ax106-pos':position(selected)+'%'} as CSSProperties
 return <div className={'ax106-snap'+(labels.length>6?' is-dense':'')} style={style}>
  <div className="ax106-snap-track">
   <div className="ax106-snap-fill" aria-hidden="true"/>
   {labels.map((label,i)=><span aria-hidden="true" className={'ax106-snap-label'+(i===selected?' is-selected':'')} key={label} style={{left:position(i)+'%'}}>{label}</span>)}
   {labels.map((label,i)=>i!==selected&&<i aria-hidden="true" className="ax106-snap-marker" key={label} style={{left:position(i)+'%'}}/>)}
   <span className="ax106-snap-thumb" aria-hidden="true"/>
   <input type="range" min="0" max={maximum} step="1" value={selected} disabled={disabled||!maximum} aria-label={ariaLabel} aria-valuetext={labels[selected]} onChange={event=>onIndex(Number(event.target.value))}/>
  </div>
 </div>
}
export function Mp3QualityRail({bitrate,onChange,duration,disabled=false,sourceIsDirect=false}:{bitrate:Mp3Bitrate;onChange:(value:Mp3Bitrate)=>void;duration:number;disabled?:boolean;sourceIsDirect?:boolean}){
 const selected=Math.max(0,bitrateSteps.indexOf(bitrate))
 return <section className="ax82-quality ax106-quality" aria-label="MP3 bitrate">
  {sourceIsDirect?<output className="ax106-snap-value">Original bitrate</output>:<SnapRail labels={bitrateSteps.map(b=>b+' kbps')} index={selected} onIndex={i=>onChange(bitrateSteps[i])} disabled={disabled} ariaLabel="MP3 bitrate"/>}
  <p className="ax106-foot">{sourceIsDirect?'Saved as-is, without re-encoding.':duration>0?'Estimated file size: '+(duration*bitrate/8000).toFixed(1)+' MB.':'Higher bitrates produce larger files.'}</p>
 </section>
}
export function VideoQualityRail({quality,onChange,available,analyzed,disabled=false,originalOnly=false}:{quality:string;onChange:(value:string)=>void;available:AvailableVideoQuality[];analyzed:boolean;disabled?:boolean;originalOnly?:boolean}){
 const options=analyzed?confirmedVideoOptions(available):supportedVideoHeights.map(height=>({value:String(height),label:height+'p'}))
 const selected=Math.max(0,options.findIndex(option=>option.value===quality))
 return <section className="ax82-quality ax106-quality" aria-label="MP4 resolution">
  {options.length?<SnapRail labels={options.map(option=>option.label)} index={selected} onIndex={i=>onChange(options[i].value)} disabled={disabled||originalOnly} ariaLabel={analyzed?'MP4 source resolution':'MP4 quality preference'}/>
   :<div className="ax106-empty" role="status">No downloadable MP4 quality was found.</div>}
  {(!analyzed||options.length>0)&&<p className="ax106-foot">{!analyzed?'Analyze a link to see its available resolutions.':originalOnly?'Saved at the original resolution.':'Only resolutions offered by this source are shown.'}</p>}
 </section>
}

/** AUDIXO V70 branded, accessible select menu. No operating-system blue menu. */
import {useEffect,useId,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
export type AudixoChoice={value:string;label:string}
export function AudixoSelect({value,options,onChange,ariaLabel,className='',disabled=false}:{value:string;options:AudixoChoice[];onChange:(value:string)=>void;ariaLabel:string;className?:string;disabled?:boolean}){
 const [open,setOpen]=useState(false),[place,setPlace]=useState({top:0,left:0,width:120,maxHeight:260})
 const anchor=useRef<HTMLButtonElement|null>(null),popup=useRef<HTMLDivElement|null>(null)
 const listId=useId(),selected=options.find(o=>o.value===value)
 const show=()=>{
  if(disabled)return
  const b=anchor.current?.getBoundingClientRect();if(!b)return
  const maxHeight=Math.min(280,Math.max(112,window.innerHeight-32))
  const estimated=Math.min(maxHeight,options.length*43+14)
  const above=(window.innerHeight-b.bottom<estimated+10)&&(b.top>estimated+10)
  const width=Math.max(146,Math.ceil(b.width))
  setPlace({top:Math.max(8,Math.min(window.innerHeight-estimated-8,above?b.top-estimated-7:b.bottom+7)),left:Math.max(8,Math.min(window.innerWidth-width-8,b.left)),width,maxHeight})
  setOpen(true)
  window.requestAnimationFrame(()=>popup.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus())
 }
 useEffect(()=>{
  if(!open)return
  const onPointer=(e:PointerEvent)=>{const target=e.target as Node;if(!anchor.current?.contains(target)&&!popup.current?.contains(target))setOpen(false)}
  const onScroll=(e:Event)=>{if(popup.current?.contains(e.target as Node))return;setOpen(false)}
  const onResize=()=>setOpen(false)
  document.addEventListener('pointerdown',onPointer,true);window.addEventListener('scroll',onScroll,true);window.addEventListener('resize',onResize)
  return()=>{document.removeEventListener('pointerdown',onPointer,true);window.removeEventListener('scroll',onScroll,true);window.removeEventListener('resize',onResize)}
 },[open])
 const choose=(next:string)=>{onChange(next);setOpen(false);anchor.current?.focus()}
 const keyboard=(e:ReactKeyboardEvent)=>{
  if(e.key==='Escape'){setOpen(false);anchor.current?.focus();e.preventDefault();return}
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&options.length){
   e.preventDefault();if(!open){show();return}
   const current=options.findIndex(o=>o.value===value)
   choose(options[(current+(e.key==='ArrowDown'?1:options.length-1))%options.length]?.value??value)
  }
  if(e.key==='Enter'&&open){e.preventDefault();setOpen(false)}
 }
 return <span className={`ax70-select ${open?'is-open':''} ${className}`}>
  <button ref={anchor} type="button" className="ax70-select-trigger" aria-label={ariaLabel} aria-haspopup="listbox" aria-controls={open?listId:undefined} aria-expanded={open} disabled={disabled} onClick={()=>open?setOpen(false):show()} onKeyDown={keyboard}>
   <span>{selected?.label??value}</span><svg aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </button>
  {open&&typeof document!=='undefined'&&createPortal(<div ref={popup} id={listId} className="ax70-select-popup" role="listbox" aria-label={ariaLabel} style={{position:'fixed',top:place.top,left:place.left,minWidth:place.width,maxHeight:place.maxHeight}} onKeyDown={e=>{
   if(e.key==='Escape'){e.preventDefault();setOpen(false);anchor.current?.focus();return}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'||e.key==='Home'||e.key==='End'){
    e.preventDefault();const opts=Array.from(popup.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')??[])
    if(!opts.length)return;const current=opts.indexOf(document.activeElement as HTMLButtonElement)
    const next=e.key==='Home'?0:e.key==='End'?opts.length-1:(current+(e.key==='ArrowDown'?1:opts.length-1))%opts.length
    opts[next]?.focus()
   }
  }}>
   {options.map(o=><button type="button" key={o.value} role="option" aria-selected={o.value===value} className={o.value===value?'selected':''} onClick={()=>choose(o.value)}><span>{o.label}</span><i aria-hidden="true">{o.value===value?'✓':''}</i></button>)}
  </div>,document.body)}
 </span>
}
