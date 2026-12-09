import type {RawWordCue, SpokenLanguage} from './lyricsTranscription'

export const lyricLanguageNames:Record<SpokenLanguage,string>={
 hi:'Hindi / Haryanvi',mr:'Marathi',ur:'Urdu',pa:'Punjabi',en:'English',es:'Spanish',fr:'French',ar:'Arabic',pt:'Portuguese',
}
export const spokenLanguages=Object.keys(lyricLanguageNames) as SpokenLanguage[]
// Avoid using unaligned model output as captions, especially [Music] and intro hallucinations.
export function cropModelCues(chunks:RawWordCue[],audio:Float32Array,origin:number,keepFrom:number,keepUntil:number,level:'word'|'line'){
 const duration=audio.length/16000
 return chunks.flatMap(({text,timestamp})=>{
  const [start,rawEnd]=timestamp??[]
  const value=String(text||'').trim()
  if(start==null||rawEnd==null||!Number.isFinite(start)||!Number.isFinite(rawEnd)||start<0||start>=duration||rawEnd<=start||!/[\p{L}\p{N}]/u.test(value)||
   /^(?:\[[^\]]*\]|\([^)]*\)|\*[^*]+\*)[.!, ]*$/.test(value)||
   /^(?:music|instrumental|applause|intro|outro)[.! ]*$/i.test(value)||/(.)\1{5,}/u.test(value)||/(.{2,6})\1{4,}/u.test(value))return []
  if(level==='word'&&rawEnd-start>3.2)return [] // Word boundary hung across an instrumental passage.
  const end=Math.min(rawEnd,duration,keepUntil-origin+(level==='line'?0:3))
  const from=Math.max(0,Math.floor((start-.025)*16000)),to=Math.min(audio.length,Math.ceil((end+.025)*16000))
  let onset=-1
  for(let i=from;i<to;i+=4)if(Math.abs(audio[i])>.0006){onset=i/16000;break}
  if(onset<0)return []
  const cueStart=origin+(level==='line'?Math.max(start,onset):start),cueEnd=origin+end
  if(cueStart<keepFrom-.001||cueStart>=keepUntil||cueEnd<=cueStart)return []
  return [{text:value,timestamp:[cueStart,cueEnd] as [number,number],level}]
 })
}
