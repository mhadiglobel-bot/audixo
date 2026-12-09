/* Deterministic lyric timing and Romanization regression tests.
 * Transpiles the pure TS utilities without browser APIs or internet.
 */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript')
const source=fs.readFileSync(path.join(__dirname,'..','src','services','lyricsVideo.ts'),'utf8')
const compiled=ts.transpileModule(source,{fileName:'lyricsVideo.ts',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const context={module:{exports:{}},exports:{},console,URL,setTimeout}
context.exports=context.module.exports
vm.runInNewContext(compiled,context,{filename:'lyricsVideo.js'})
const {parseLyricText,romanize,fromWordCues,editLine,activeLineIndex,wordsText}=context.module.exports
assert.equal(romanize('Привет'),'Privet')
assert.equal(romanize('Hello world'),'Hello world')
const parsed=parseLyricText('[00:05.00] Hello sunshine\n[00:08.50] Another line',15)
assert.equal(parsed.lines.length,2)
assert.equal(parsed.lines[0].start,5)
assert.ok(parsed.lines[0].end<8.5)
assert.equal(wordsText(parsed.lines[0]),'Hello sunshine')
assert.equal(activeLineIndex(parsed.lines,6),0)
assert.equal(activeLineIndex(parsed.lines,9),1)
assert.equal(activeLineIndex(parsed.lines,0),-1)
const manual=parseLyricText('A little tune\nWith a beat',20)
assert.equal(manual.lines.length,2)
assert.equal(manual.lines[0].start,0)
assert.equal(manual.lines[1].start,10)
const edited=editLine(manual.lines[0],{text:'New line of words',start:2,end:4},20)
assert.equal(edited.words.length,4)
assert.equal(edited.start,2)
assert.equal(edited.end,4)
for(const word of edited.words){assert.ok(word.end>word.start);assert.ok(word.start>=edited.start);assert.ok(word.end<=edited.end+.001)}
const ai=fromWordCues([{text:' Привет',timestamp:[1,1.4]},{text:' world',timestamp:[1.5,2.1]}],10)
assert.equal(ai.length,1)
assert.equal(wordsText(ai[0]),'Privet world')
assert.equal(ai[0].start,1)
assert.equal(ai[0].end,2.1)
console.log('PASSED: lyrics timing, LRC line parsing, word highlighting index, manual edit, Roman transliteration')
const {lyricFormats,lyricThemes}=context.module.exports
assert.equal(lyricFormats.portrait.width,720)
assert.equal(lyricFormats.landscape.height,720)
assert.equal(lyricFormats.square.width,lyricFormats.square.height)
assert.equal(Object.keys(lyricThemes).length,5)
const cues=fromWordCues([{text:'',timestamp:[0,1]},{text:'invalid',timestamp:[null,1]},{text:'Hello',timestamp:[0,.03]},{text:'missing',timestamp:[.04,null]},{text:'world',timestamp:[.05,.22]}],3)
assert.equal(wordsText(cues[0]),'Hello world')
assert.equal(cues[0].words[0].end,.03)
assert.ok(Math.abs(editLine(cues[0],{end:.46},3).words[0].end-(.03*.46/.22))<1e-10)
console.log('PASSED: square framing, 5 theme palettes, exact word timing, and invalid-cue filtering')

assert.equal(romanize('तन्ने प्यार सै, मैं ठीक हूँ।'),'tanne pyaar sai, main theek hoon.')
assert.equal(romanize('تم میرے ساتھ ہو، میں ٹھیک ہوں۔'),'tum mere saath ho, main theek hoon.')
const draft=fromWordCues([{text:'तन्ने',timestamp:[1,1.3]},{text:'प्यार',timestamp:[1.5,1.8]},{text:'सै',timestamp:[2,2.3]},{text:'This is a segment',timestamp:[4,5]},{text:'[Music]',timestamp:[6,7]}],10)
assert.equal(draft.length,2)
assert.equal(wordsText(draft[0]),'tanne pyaar sai')
assert.equal(draft[0].wordTiming,true)
assert.equal(draft[1].wordTiming,false,'segment timestamps must not be presented as real word sync')
assert.equal(activeLineIndex(draft,3),-1)
assert.deepEqual(editLine(draft[0],{text:'tanne piyar sai'},10).words.map(({start,end})=>[start,end]),draft[0].words.map(({start,end})=>[start,end]))
assert.equal(editLine(draft[0],{text:'tanne sai'},10).wordTiming,false)

assert.equal(fromWordCues([{text:'सै',timestamp:[2,3],level:'line'}],5)[0].wordTiming,false,'A line-only cue must never be shown as a verified word cue even for a single word')

const {alignLyricReference}=context.module.exports
const reference=alignLyricReference('dil mera\nstay with me',fromWordCues([
 {text:'dil',timestamp:[2,2.28]},{text:'meera',timestamp:[2.3,2.6]},
 {text:'stay',timestamp:[4,4.3]},{text:'with',timestamp:[4.3,4.6]},{text:'me',timestamp:[4.6,4.75]},
],8))
assert.equal(reference.length,2)
assert.equal(wordsText(reference[0]),'dil mera')
assert.equal(reference[1].words[1].start,4.3)
assert.equal(alignLyricReference('fully unrelated text',reference),null)
assert.equal(romanize("I'm here. ਮੈਂ ਤੇਰਾ ਹਾਂ। मला काय आहे؟ تم ساتھ ہو۔"),"I'm here. main tera haan. mala kaay aahe? tum saath ho.")
const signalContext={module:{exports:{}},exports:{},console}
signalContext.exports=signalContext.module.exports
const signalSource=fs.readFileSync(path.join(__dirname,'..','src','services','lyricsSignal.ts'),'utf8')
vm.runInNewContext(ts.transpileModule(signalSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,signalContext)
const {cropModelCues}=signalContext.module.exports
const pcm=Float32Array.from({length:16*16000},(_,i)=>i>=7.9*16000?0.02:0)
const detected=cropModelCues([
 {text:'[Music]',timestamp:[0,8]},
 {text:'false first word',timestamp:[0,8.7]},
 {text:'dil',timestamp:[8.7,9.15]},
 {text:'mera',timestamp:[9.17,9.42]},
],pcm,0,0,16,'word')
assert.equal(detected.length,2)
assert.equal(detected[0].timestamp[0],8.7)
const phrase=cropModelCues([{text:'dil mera',timestamp:[2,11]}],pcm,0,0,14,'line')
assert.equal(phrase[0].level,'line')
assert.ok(phrase[0].timestamp[0]>7.85)
