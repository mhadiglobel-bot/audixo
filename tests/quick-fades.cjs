/* Regression coverage for dedicated editor clocks and sample-backed fade silhouettes. */
const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const path=require('node:path')
const ts=require('typescript')
const file=fs.readFileSync(path.join(__dirname,'..','src','quick','QuickAudioWorkbench.tsx'),'utf8')
const precision=fs.readFileSync(path.join(__dirname,'..','src','quick','precision.ts'),'utf8')
const start=file.indexOf('type Peak='),end=file.indexOf('/** Short fades are only')
assert.ok(start>=0&&end>start)
const js=ts.transpileModule(precision.replaceAll('export function ','function ')+file.slice(start,end),{fileName:'draw-wave.ts',compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
const sandbox={module:{exports:null},window:{devicePixelRatio:2}}
vm.runInNewContext(js+'\nmodule.exports={drawWave,formatEditTime,parseEditTime,fadeEnvelope}',sandbox,{filename:'draw-wave.js'})
const {drawWave,formatEditTime,parseEditTime,fadeEnvelope}=sandbox.module.exports
assert.equal(formatEditTime(59.9999),'01:00.000')
assert.equal(formatEditTime(192.4),'03:12.400')
assert.equal(parseEditTime('03:12.400'),192.4)
assert.equal(parseEditTime('12.5'),12.5)
assert.equal(parseEditTime('1:99'),null)
assert.equal(parseEditTime(''),null)
assert.equal(parseEditTime('1:2a'),null)
assert.equal(fadeEnvelope(3,3,20,8,8),0)
assert.equal(fadeEnvelope(16,3,20,8,8),.5)
function fakeCanvas(){
 const fills=[];let draw=[]
 const ctx={setTransform(){},clearRect(){},createLinearGradient(){return {addColorStop(){}}},
  beginPath(){draw=[]},moveTo(x,y){draw.push({x,y})},lineTo(x,y){draw.push({x,y})},closePath(){},stroke(){},
  fill(){fills.push({style:this.fillStyle,points:draw.slice()})}}
 return {canvas:{getBoundingClientRect(){return{width:200,height:100}},getContext(){return ctx}},fills}
}
const samples=Float32Array.from({length:20*16000},(_,i)=>.8*Math.sin(2*Math.PI*220*i/16000))
let channelReads=0
const source={duration:20,sampleRate:16000,length:samples.length,numberOfChannels:1,getChannelData(){channelReads++;return samples}}
function heightAt(points,x){
 const near=points.reduce((a,b)=>Math.abs(b.x-x)<Math.abs(a.x-x)?b:a)
 const ys=points.filter(p=>p.x===near.x).map(p=>p.y)
 return Math.max(...ys)-Math.min(...ys)
}
const full=fakeCanvas();drawWave(full.canvas,source,0,20,8,8)
assert.equal(full.fills.length,1,'No ghost behind the faded selected region')
const points=full.fills[0].points
assert.ok(points.length>=380)
assert.ok(heightAt(points,100)>50)
assert.ok(heightAt(points,0)<1&&heightAt(points,200)<1)
assert.ok(heightAt(points,4)<heightAt(points,100)*.65&&heightAt(points,196)<heightAt(points,100)*.65)
const trimmed=fakeCanvas();drawWave(trimmed.canvas,source,5,15,4,4)
assert.equal(channelReads,1,'Changing trim/fades should reuse whole-track sampled peaks')
assert.equal(trimmed.fills.length,3,'Show original only outside selected range')
assert.ok(trimmed.fills[2].points.every(p=>p.x>=50&&p.x<=150))
const detail=fakeCanvas();drawWave(detail.canvas,source,0,20,.8,0,0,1)
assert.ok(heightAt(detail.fills[0].points,175)>heightAt(detail.fills[0].points,15)*3)
assert.ok(file.includes('Math.min(22,selectedDuration/2)'),'Fades still support up to 22 seconds')
assert.ok(file.includes('role="switch"')&&file.includes('aria-checked={value}')&&file.includes('label="Fades"')&&file.includes('disabled={!fadesEnabled}'),'Fade switches expose accessible state')
console.log('PASSED: waveform fades, magnified real edges, cached peaks, exact clocks and switch accessibility')
