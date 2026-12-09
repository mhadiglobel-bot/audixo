/** Browser-local lyric cue utilities and H.264/AAC MP4 generation.
 * No user audio is uploaded to AUDIXO servers by this module. The MP4 encoder
 * is loaded on demand and runs locally using WebCodecs.
 */
export type WordCue={text:string;start:number;end:number}
export type LyricLine={id:string;start:number;end:number;words:WordCue[];wordTiming?:boolean}
export const lyricFormats={landscape:{width:1280,height:720,ratio:'16:9',name:'Horizontal'},portrait:{width:720,height:1280,ratio:'9:16',name:'Vertical'},square:{width:1080,height:1080,ratio:'1:1',name:'Square'}} as const
export type Aspect=keyof typeof lyricFormats
export const lyricThemes={
 midnight:{name:'Midnight',colors:['#09152a','#202149','#25dbbc']},
 aurora:{name:'Aurora',colors:['#061e29','#113a45','#08e9d5']},
 rose:{name:'Rose',colors:['#1a1030','#3a1941','#f45dbf']},
 ember:{name:'Ember',colors:['#181014','#402020','#ff9461']},
 silver:{name:'Silver',colors:['#101820','#273747','#c3d7f8']},
} as const
export type Theme=keyof typeof lyricThemes
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
const clean=(s:string)=>String(s||'').replace(/\s+/g,' ').trim()
const letters:Record<string,string>={
 'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z','и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'shch','ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya',
 'ا':'a','آ':'aa','أ':'a','إ':'i','ب':'b','پ':'p','ت':'t','ٹ':'t','ث':'s','ج':'j','چ':'ch','ح':'h','خ':'kh','د':'d','ڈ':'d','ذ':'z','ر':'r','ڑ':'r','ز':'z','ژ':'zh','س':'s','ش':'sh','ص':'s','ض':'z','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ک':'k','ك':'k','گ':'g','ل':'l','م':'m','ن':'n','ں':'n','و':'o','ؤ':'o','ہ':'h','ھ':'h','ه':'h','ء':'','ی':'i','ي':'i','ے':'e','ئ':'i','ِ':'i','ُ':'u','َ':'a','ْ':'',
 'अ':'a','आ':'aa','इ':'i','ई':'ee','उ':'u','ऊ':'oo','ए':'e','ऐ':'ai','ओ':'o','औ':'au','क':'k','ख':'kh','ग':'g','घ':'gh','च':'ch','छ':'chh','ज':'j','झ':'jh','ट':'t','ठ':'th','ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n','प':'p','फ':'ph','ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh','ष':'sh','स':'s','ह':'h','ळ':'l','ऋ':'ri','ृ':'ri','ॅ':'e','ॉ':'o','ा':'aa','ि':'i','ी':'ee','ु':'u','ू':'oo','े':'e','ै':'ai','ो':'o','ौ':'au','ं':'n','ः':'h','्':'',
 'ਅ':'a','ਆ':'aa','ਇ':'i','ਈ':'ee','ਉ':'u','ਊ':'oo','ਏ':'e','ਐ':'ai','ਓ':'o','ਔ':'au','ਕ':'k','ਖ':'kh','ਗ':'g','ਘ':'gh','ਚ':'ch','ਛ':'chh','ਜ':'j','ਝ':'jh','ਟ':'t','ਠ':'th','ਡ':'d','ਢ':'dh','ਣ':'n','ਤ':'t','ਥ':'th','ਦ':'d','ਧ':'dh','ਨ':'n','ਪ':'p','ਫ':'ph','ਬ':'b','ਭ':'bh','ਮ':'m','ਯ':'y','ਰ':'r','ਲ':'l','ਵ':'v','ਸ਼':'sh','ਸ':'s','ਹ':'h','ੜ':'r','ਾ':'aa','ਿ':'i','ੀ':'ee','ੁ':'u','ੂ':'oo','ੇ':'e','ੈ':'ai','ੋ':'o','ੌ':'au','ੰ':'n','ਂ':'n','੍':''
}
const romanWords:Record<string,string>={
 'میں':'main','ہیں':'hain','ہے':'hai','تم':'tum','ہم':'hum','میرے':'mere','ٹھیک':'theek','ہوں':'hoon','آپ':'aap','یہ':'ye','وہ':'woh','دل':'dil','جان':'jaan','میرا':'mera','میری':'meri','تیرا':'tera','تیری':'teri','نہیں':'nahi','ہو':'ho','کو':'ko','کہ':'ke','کے':'ke','کی':'ki','کا':'ka','اور':'aur','پیار':'pyaar','ساتھ':'saath','دنیا':'duniya','رات':'raat','بات':'baat','تمہیں':'tumhein','مجھے':'mujhe',
 'मैं':'main','में':'mein','हैं':'hain','है':'hai','से':'se','सेँ':'sen','था':'tha','थे':'the','थी':'thi','नहीं':'nahi','हूँ':'hoon','और':'aur','वो':'woh','ये':'ye','तू':'tu','तेरा':'tera','मेरा':'mera','दिल':'dil','क्या':'kya','ठीक':'theek','क्यों':'kyun','साथ':'saath','करता':'karta','रहता':'rehta','रहती':'rehti','सपना':'sapna','करूँ':'karoon','करूं':'karoon','प्यार':'pyaar','छोरा':'chhora','छोरी':'chhori','गाम':'gaam','सै':'sai','तन्ने':'tanne','मन्ने':'manne','घणा':'ghana','मी':'mi','मला':'mala','माझा':'majha','माझी':'majhi','नाही':'nahi','आहे':'aahe','भाऊ':'bhau','काय':'kaay','आणि':'aani','पण':'pan','तुझं':'tujha','तुझ्या':'tujhya','ਪਿਆਰ':'pyaar','ਮੈਂ':'main','ਤੂੰ':'tu','ਨਹੀਂ':'nahi','ਹਾਂ':'haan','ਤੇਰਾ':'tera','ਮੇਰਾ':'mera',
}
const devaConsonants=/[क-हक़-य़]/
const devaVowels=/[ािीुूृॅेैॉोौ]/
// Transliteration keeps the sung words/dialect rather than translating them.
// Devanagari consonants carry a vowel unless a mark or final schwa deletes it.
function romanDevanagari(word:string){
 const chars=Array.from(word)
 return chars.map((ch,i)=>{
  if(!devaConsonants.test(ch))return ch==='ँ'?'n':ch==='़'?'':letters[ch]??ch
  const next=chars[i+1]==='़'?chars[i+2]:chars[i+1]
  const mapped=ch==='व'?'w':ch==='ञ'?'ny':letters[ch]??ch
  return mapped+(next&&next!=='्'&&!devaVowels.test(next)?'a':'')
 }).join('')
}
function romanWord(word:string){
 const normalized=word.normalize('NFKC').replace(/[\u0640\u200c\u200d]/g,'')
 if(romanWords[normalized])return romanWords[normalized]
 if(/[\u0900-\u097f]/.test(normalized))return romanDevanagari(normalized)
 return Array.from(normalized).map(ch=>{
  const lower=ch.toLowerCase(),mapped=letters[lower]
  if(mapped===undefined)return ch
  return ch!==lower&&mapped?mapped[0].toUpperCase()+mapped.slice(1):mapped
 }).join('')
}
export function romanize(input:string):string{
 return input.normalize('NFKC').replace(/[\p{L}\p{M}\u200c\u200d]+/gu,romanWord).replace(/،/g,',').replace(/[۔।]/g,'.').replace(/؟/g,'?')
}
const split=(s:string)=>clean(s).split(/\s+/).filter(Boolean)
const arrange=(text:string,start:number,end:number):WordCue[]=>split(romanize(text)).map(text=>({text,start,end}))
export function fromWordCues(chunks:{text:string;timestamp:[number|null,number|null];level?:'word'|'line'}[],duration:number):LyricLine[]{
 const words:{cue:WordCue;precise:boolean}[]=[]
 for(const c of chunks){
  const [rawStart,rawEnd]=c.timestamp??[]
  if(rawStart==null||rawEnd==null||!Number.isFinite(rawStart)||!Number.isFinite(rawEnd))continue
  const start=clamp(rawStart,0,duration),end=clamp(rawEnd,start,duration)
  const text=clean(romanize(c.text)).replace(/^[♫♪\s]+|[♫♪\s]+$/g,'')
  if(!/\p{L}/u.test(text)||end<=start||((text.startsWith('[')&&text.endsWith(']'))||(text.startsWith('(')&&text.endsWith(')'))))continue
  words.push({cue:{text,start,end},precise:c.level!=='line'&&split(text).length===1})
 }
 words.sort((a,b)=>a.cue.start-b.cue.start)
 const lines:LyricLine[]=[]
 let group:typeof words=[]
 const flush=()=>{
  if(!group.length)return
  const first=group[0].cue,end=Math.max(...group.map(w=>w.cue.end))
  const wordTiming=group.every(w=>w.precise)
  lines.push({id:'line-'+lines.length,start:first.start,end,wordTiming,words:wordTiming?group.map(w=>w.cue):group.flatMap(w=>split(w.cue.text).map(text=>({...w.cue,text})))})
  group=[]
 }
 for(const word of words){
  const previous=group.at(-1)?.cue
  if(previous&&word.cue.text.toLowerCase()===previous.text.toLowerCase()&&word.cue.start-previous.start<.12)continue
  if(previous&&(group.length>=7||word.cue.start-previous.end>.8||word.cue.end-group[0].cue.start>4.8||previous.end-word.cue.start>.08||group[0].precise!==word.precise))flush()
  group.push(word)
 }
 flush()
 return lines
}
const lrc=/^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/
export function parseLyricText(raw:string,duration:number):{lines:LyricLine[];estimated:boolean}{
 const entries:{start:number;text:string}[]=[]
 const plain:string[]=[]
 for(const line of raw.split(/\r?\n/)){
  const match=line.match(lrc)
  if(match){
   const fraction=match[3]?(Number(match[3])/Math.pow(10,match[3].length)):0
   const t=Number(match[1])*60+Number(match[2])+fraction
   if(clean(match[4])&&t>=0&&t<duration)entries.push({start:t,text:match[4]})
  }else if(clean(line)&&!line.trim().startsWith('['))plain.push(clean(line))
 }
 if(entries.length){
  entries.sort((a,b)=>a.start-b.start)
  const lines=entries.map((entry,i)=>{
   const next=entries[i+1]?.start??duration
   const end=clamp(Math.max(entry.start+.2,next-.06),entry.start+.05,duration)
   return {id:'lrc-'+i,start:entry.start,end,words:arrange(entry.text,entry.start,end)}
  })
  return {lines,estimated:true} // LRC only provides line times.
 }
 const nonEmpty=plain.length?plain:raw.split(/\r?\n/).map(clean).filter(Boolean)
 const lines=nonEmpty.map((text,i)=>{
  const start=duration*i/nonEmpty.length,end=duration*(i+1)/nonEmpty.length
  return {id:'manual-'+i,start,end,words:arrange(text,start,end)}
 })
 return {lines,estimated:true}
}
export function editLine(line:LyricLine,patch:{start?:number;end?:number;text?:string},duration:number):LyricLine{
 const start=clamp(Number(patch.start??line.start),0,Math.max(0,duration-.06))
 const end=clamp(Math.max(start+.06,Number(patch.end??line.end)),start+.06,duration)
 const replacement=patch.text===undefined?null:split(romanize(patch.text))
 const preserve=!replacement||replacement.length===line.words.length
 const words=preserve?line.words.map((word,i)=>({...word,text:replacement?.[i]??word.text,start:start+(word.start-line.start)/Math.max(.001,line.end-line.start)*(end-start),end:start+(word.end-line.start)/Math.max(.001,line.end-line.start)*(end-start)})):(replacement??[]).map(text=>({text,start,end}))
 return {...line,start,end,words,wordTiming:preserve&&line.wordTiming}
}
export function activeLineIndex(lines:LyricLine[],time:number):number{
 for(let i=0;i<lines.length;i++)if(time>=lines[i].start&&time<lines[i].end)return i
 return -1
}
export const stamp=(time:number)=>{const t=Math.max(0,time);return String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0')}
export function downloadBlob(blob:Blob,name:string){
 const a=document.createElement('a'),url=URL.createObjectURL(blob)
 a.href=url;a.download=name.replace(/[\\/:*?"<>|]/g,' ').slice(0,115)+'.mp4'
 document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export function drawLyrics(canvas:HTMLCanvasElement,lines:LyricLine[],time:number,opts:{title:string;theme:Theme;offset:number}){
 const ctx=canvas.getContext('2d');if(!ctx)return
 const w=canvas.width,h=canvas.height,s=Math.min(w/1280,h/720),portrait=h>w
 const [a,b,accent]=lyricThemes[opts.theme].colors,bg=ctx.createLinearGradient(0,0,w,h)
 bg.addColorStop(0,a);bg.addColorStop(1,b);ctx.fillStyle=bg;ctx.fillRect(0,0,w,h)
 const orb=ctx.createRadialGradient(w*.73,h*.3,0,w*.73,h*.3,w*.6)
 orb.addColorStop(0,accent+'35');orb.addColorStop(1,'#00000000')
 ctx.fillStyle=orb;ctx.fillRect(0,0,w,h)
 ctx.textAlign='center';ctx.textBaseline='middle'
 const small=Math.round(clamp(w*.022,15,30)),major=Math.round(clamp(w*(portrait?.063:.046),28,72))
 ctx.font='800 '+small+'px Nunito, sans-serif';ctx.fillStyle='#a7b4c8'
 ctx.fillText('AUDIXO  /  LYRICS VIDEO',w/2,Math.max(52,h*.11))
 ctx.font='800 '+Math.round(clamp(w*.032,18,42))+'px Nunito, sans-serif'
 ctx.fillStyle='#e9edfa';ctx.fillText(opts.title.slice(0,46),w/2,h*.19,w*.88)
 const i=activeLineIndex(lines,time+opts.offset),line=i>=0?lines[i]:null
 const text=wordsText(line)
 const display=text
 const maxWidth=w*.84,maxFont=major
 const parts=display.split(' '),rows:string[]=[]
 let row=''
 ctx.font='900 '+maxFont+'px Nunito, sans-serif'
 for(const part of parts){
  const candidate=row?row+' '+part:part
  if(row&&ctx.measureText(candidate).width>maxWidth){rows.push(row);row=part}else row=candidate
 }if(row)rows.push(row)
 const visible=rows.slice(0,portrait?5:3),lineHeight=major*1.35
 const firstY=h*.52-(visible.length-1)*lineHeight/2
 let cursor=0
 visible.forEach((row,r)=>{
  const tokens=row.split(' '),widths=tokens.map(t=>ctx.measureText(t).width),space=ctx.measureText(' ').width
  const total=widths.reduce((a,v)=>a+v,0)+space*(tokens.length-1)
  let x=(w-total)/2
  tokens.forEach((token,k)=>{
   const word=line?.wordTiming?line.words[cursor]:undefined;const lit=word&&time+opts.offset>=word.start&&time+opts.offset<word.end
   const past=word&&time+opts.offset>=word.end
   ctx.fillStyle=lit||line&&!line.wordTiming?'#ffffff':past?accent:'#a5b1c9'
   ctx.shadowColor=lit?accent:'transparent';ctx.shadowBlur=lit?major*.46:0
   ctx.textAlign='left';ctx.fillText(token,x,firstY+r*lineHeight)
   ctx.shadowBlur=0;x+=widths[k]+space;cursor++
  })
 })
 ctx.textAlign='center';ctx.font='700 '+small+'px Nunito, sans-serif';ctx.fillStyle='#93a7bb'
 if(i>=0&&lines[i+1])ctx.fillText(wordsText(lines[i+1]).slice(0,75),w/2,Math.min(h*.85,firstY+(visible.length+1)*lineHeight),w*.82)
 ctx.fillStyle=accent;ctx.fillRect(w*.12,h*.927,w*.76*clamp(time/Math.max(.1,lines[lines.length-1]?.end||time+1),0,1),Math.max(3,4*s))
}
export const wordsText=(line:LyricLine|null|undefined)=>line?.words.map(w=>w.text).join(' ')||''
export async function renderLyricMp4(options:{
 audio:AudioBuffer;lines:LyricLine[];title:string;theme:Theme;offset:number;aspect:Aspect;
 onProgress:(value:number)=>void;signal:AbortSignal
}):Promise<Blob>{
 if(typeof VideoEncoder==='undefined'||typeof AudioEncoder==='undefined')throw Error('Video export needs a current desktop browser with WebCodecs, such as Chrome or Edge.')
 const m=await import('mediabunny')
 options.signal.throwIfAborted()
 const canvas=document.createElement('canvas')
 ;({width:canvas.width,height:canvas.height}=lyricFormats[options.aspect])
 const fps=15,total=Math.max(1,Math.ceil(options.audio.duration*fps))
 const native=await m.canEncodeVideo('avc',{width:canvas.width,height:canvas.height,bitrate:2_400_000})&&await m.canEncodeAudio('aac',{sampleRate:options.audio.sampleRate,numberOfChannels:options.audio.numberOfChannels,bitrate:160_000})
 options.signal.throwIfAborted()
 const target=new m.BufferTarget()
 const output=new m.Output({format:native?new m.Mp4OutputFormat():new m.WebMOutputFormat(),target})
 const video=new m.CanvasSource(canvas,{codec:native?'avc':'vp8',bitrate:2_400_000,keyFrameInterval:2})
 const audio=new m.AudioBufferSource({codec:native?'aac':'opus',bitrate:160_000})
 output.addVideoTrack(video);output.addAudioTrack(audio)
 const cancel=()=>{void output.cancel().catch(()=>{})}
 options.signal.addEventListener('abort',cancel,{once:true})
 try{
  await output.start()
  options.onProgress(1)
  await audio.add(options.audio)
  options.onProgress(10)
  audio.close()
  for(let frame=0;frame<total;frame++){
   options.signal.throwIfAborted()
   const time=frame/fps
   drawLyrics(canvas,options.lines,time,{title:options.title,theme:options.theme,offset:options.offset})
   await video.add(time,Math.min(1/fps,options.audio.duration-time))
   if(frame%15===0)options.onProgress(10+Math.round(frame/total*(native?89:69)))
  }
  video.close()
  await output.finalize()
  options.signal.throwIfAborted()
  if(!target.buffer||target.buffer.byteLength<1024)throw Error('The video encoder returned an empty file.')
  if (!native) {
   options.onProgress(80)
   const {convertLyricWebM}=await import('./lyricsMp4Fallback')
   const bytes=await convertLyricWebM(new Uint8Array(target.buffer),options.signal,options.onProgress)
   options.onProgress(100)
   return new Blob([bytes],{type:'video/mp4'})
  }
  options.onProgress(100)
  return new Blob([target.buffer],{type:'video/mp4'})
 }catch(error){await output.cancel().catch(()=>{});throw error}
 finally{options.signal.removeEventListener('abort',cancel)}
}

// Align user-supplied words monotonically to real detected word cues. The
// reference owns the spelling; the recognizer supplies timing, never text.
export function alignLyricReference(reference:string,lines:LyricLine[]):LyricLine[]|null{
 const rows=reference.split(/\r?\n/).map(s=>split(romanize(s))).filter(row=>row.length)
 const written=rows.flat(),detected=lines.flatMap(line=>line.wordTiming?line.words:[])
 if(!written.length||!detected.length||written.length>2200||detected.length>2400)return null
 const key=(s:string)=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/([aeiou])\1+/g,'$1')
 const sound=(s:string)=>s.replace(/([a-z])\1+/g,'$1').replace(/[aeiou]/g,'')
 const a=written.map(key),b=detected.map(x=>key(x.text))
 const ap=a.map(sound),bp=b.map(sound)
 const matches=(i:number,j:number)=>!!a[i]&&(a[i]===b[j]||ap[i].length>=3&&a[i].length>=4&&b[j].length>=4&&ap[i]===bp[j])
 const width=b.length+1
 const dp=new Uint16Array((a.length+1)*width)
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--){
  dp[i*width+j]=Math.max(dp[(i+1)*width+j],dp[i*width+j+1],matches(i,j)?1+dp[(i+1)*width+j+1]:0)
 }
 if(dp[0]<Math.ceil(a.length*.55))return null
 const mapped=new Map<number,WordCue>()
 for(let i=0,j=0;i<a.length&&j<b.length;){
  if(matches(i,j)&&dp[i*width+j]===1+dp[(i+1)*width+j+1]){mapped.set(i,detected[j]);i++;j++}
  else if(dp[i*width+j+1]>=dp[(i+1)*width+j])j++
  else i++
 }
 let offset=0
 const synced:LyricLine[]=[]
 for(const row of rows){
  const cues=row.map((_,i)=>mapped.get(offset+i))
  const available=cues.filter((cue):cue is WordCue=>!!cue)
  if(available.length<Math.min(row.length,2))return null
  const start=available[0].start,end=available[available.length-1].end
  if(end<=start||end-start>Math.max(16,row.length*1.5))return null
  const wordTiming=available.length===row.length
  synced.push({id:'reference-'+synced.length,start,end,wordTiming,words:row.map((text,i)=>({text,start:wordTiming?cues[i]!.start:start,end:wordTiming?cues[i]!.end:end}))})
  offset+=row.length
 }
 return synced
}
