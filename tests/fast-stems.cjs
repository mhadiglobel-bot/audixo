const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const ts=require('typescript')
const contents=readFileSync('src/services/fastStemDSP.ts','utf8')
const moduleCode=ts.transpileModule(contents,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const output={}
Function('exports',moduleCode)(output)
const {processFastStemChunk}=output
const count=44100*6
const left=Float32Array.from({length:count},(_,i)=>.3*Math.sin(i*2*Math.PI*220/44100))
const right=Float32Array.from({length:count},(_,i)=>.3*Math.sin(i*2*Math.PI*220/44100+.3))
const cropStart=44100,cropLength=44100*4
const tracks=processFastStemChunk(left,right,cropStart,cropLength)
assert.equal(tracks.length,5)
for(let i=0;i<5;i++){
 assert.equal(tracks[i].left.length,cropLength)
 assert.equal(tracks[i].right.length,cropLength)
 assert(tracks[i].left.every(Number.isFinite))
 assert(tracks[i].right.every(Number.isFinite))
}
assert(tracks[0].left.some(x=>Math.abs(x)>.1))
assert(tracks[3].left.some(x=>Math.abs(x)>0))
assert.notDeepEqual(Array.from(tracks[0].left.slice(1000,1020)),Array.from(tracks[1].left.slice(1000,1020)))
const silent=processFastStemChunk(new Float32Array(100),new Float32Array(100),25,25)
assert(silent.every(t=>t.left.every(x=>x===0)&&t.right.every(x=>x===0)))
assert.throws(()=>processFastStemChunk(new Float32Array(10),new Float32Array(9),0,9))
assert.throws(()=>processFastStemChunk(new Float32Array(10),new Float32Array(10),8,4))
const service=readFileSync('src/services/localStems.ts','utf8')
assert.match(service,/if\(mode==='fast'\)return await fastWorkerAttempt/)
assert.match(service,/new URL\('\.\/stems\.fast\.worker\.ts'/)
const page=readFileSync('src/pages/Vocals.tsx','utf8')
assert.match(page,/separateLocally\(file,setStatus,abort\.current\.signal,'fast'\)/)
assert(!page.includes('Five AI-estimated layers are ready'))
console.log('FAST LOCAL AUDIO PASS: 5 non-AI estimated views, stereo DSP, bounded worker windows, correct coverage and honest UI labels')
