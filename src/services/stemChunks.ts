/**
 * Bounded real-AI stem processing primitives. No frequency-only/fake stems.
 * Demucs operates on overlapping windows; each window is encoded immediately
 * so whole-track inference results and whole-track AudioBuffers never accumulate.
 */
export const STEM_RATE=44100
export const STEM_CORE_SAMPLES=STEM_RATE*9
export const STEM_CONTEXT_SAMPLES=STEM_RATE
export const STEM_NAMES=['Lyrics / Vocals','Music','Drums','Bass','Other instruments'] as const
export type StemWindow={start:number;end:number;readStart:number;readEnd:number}
export function planStemWindows(total:number,core=STEM_CORE_SAMPLES,context=STEM_CONTEXT_SAMPLES):StemWindow[]{
 if(!Number.isSafeInteger(total)||total<1||!Number.isSafeInteger(core)||core<1||!Number.isSafeInteger(context)||context<0)throw Error('Invalid stem window sizes')
 const windows:StemWindow[]=[]
 for(let start=0;start<total;start+=core){
  const end=Math.min(total,start+core)
  windows.push({start,end,readStart:Math.max(0,start-context),readEnd:Math.min(total,end+context)})
 }
 return windows
}
export function pcm16Bytes(left:Float32Array,right:Float32Array):Uint8Array{
 if(left.length!==right.length)throw Error('Stem channels are not aligned')
 const bytes=new Uint8Array(left.length*4),view=new DataView(bytes.buffer)
 for(let i=0;i<left.length;i++){
  const l=Number.isFinite(left[i])?Math.max(-1,Math.min(1,left[i])):0
  const r=Number.isFinite(right[i])?Math.max(-1,Math.min(1,right[i])):0
  view.setInt16(i*4,Math.round(l<0?l*32768:l*32767),true)
  view.setInt16(i*4+2,Math.round(r<0?r*32768:r*32767),true)
 }
 return bytes
}
export function wavHeader(frames:number,rate=STEM_RATE):Uint8Array{
 if(!Number.isSafeInteger(frames)||frames<0||frames>0x3fffffff)throw Error('Invalid WAV length')
 const bytes=new Uint8Array(44),v=new DataView(bytes.buffer)
 const write=(pos:number,s:string)=>{for(let i=0;i<s.length;i++)bytes[pos+i]=s.charCodeAt(i)}
 write(0,'RIFF');v.setUint32(4,36+frames*4,true);write(8,'WAVE');write(12,'fmt ')
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true)
 v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true)
 write(36,'data');v.setUint32(40,frames*4,true)
 return bytes
}
export class StemWavWriter{
 private parts:BlobPart[]=[]
 private sampleCount=0
 private energySum=0
 private peakColumns=new Float32Array(112)
 constructor(private targetFrames:number){}
 push(left:Float32Array,right:Float32Array){
  if(this.sampleCount+left.length>this.targetFrames)throw Error('Stem is longer than the selected recording')
  if(left.length!==right.length)throw Error('Stem channel length mismatch')
  const start=this.sampleCount
  // Sampled waveform overview and energy stay bounded, even for long recordings.
  for(let i=0;i<left.length;i+=16){
   const a=Number.isFinite(left[i])?left[i]:0,b=Number.isFinite(right[i])?right[i]:0
   this.energySum+=a*a+b*b
   const index=Math.min(111,Math.floor((start+i)*112/this.targetFrames))
   this.peakColumns[index]=Math.max(this.peakColumns[index],Math.abs(a),Math.abs(b))
  }
  this.parts.push(pcm16Bytes(left,right))
  this.sampleCount+=left.length
 }
 finish(name:string):{name:string;blob:Blob;energy:number;mode:'ai';peaks:number[]}{
  if(this.sampleCount!==this.targetFrames)throw Error('Stem extraction did not finish every sample')
  const blob=new Blob([wavHeader(this.sampleCount),...this.parts],{type:'audio/wav'})
  this.parts=[]
  return {name,blob,energy:this.energySum,mode:'ai',peaks:Array.from(this.peakColumns,x=>Math.min(1,x))}
 }
}
