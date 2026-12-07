/** Lightweight mid/side + frequency-band views. These are NOT source-separated stems. */
export type StereoPair={left:Float32Array;right:Float32Array}
function lowpass(input:Float32Array,hz:number,sampleRate=44100):Float32Array{
 const output=new Float32Array(input.length),alpha=(1/sampleRate)/(1/(2*Math.PI*hz)+1/sampleRate)
 let state=0
 for(let i=0;i<input.length;i++){state+=alpha*(input[i]-state);output[i]=state}
 return output
}
function highpass(input:Float32Array,hz:number,sampleRate=44100):Float32Array{
 const base=lowpass(input,hz,sampleRate),out=new Float32Array(input.length)
 for(let i=0;i<input.length;i++)out[i]=input[i]-base[i]
 return out
}
/**
 * 5 estimated listening views:
 * center-channel vocal focus; residual mix; high-frequency transient focus;
 * low-frequency bass focus; residual instruments.
 * Audio outside the center is not magically reconstructed: do not label "isolated".
 */
export function processFastStemChunk(left:Float32Array,right:Float32Array,cropStart:number,cropLength:number):StereoPair[]{
 if(left.length!==right.length||!left.length||!Number.isSafeInteger(cropStart)||!Number.isSafeInteger(cropLength)||cropStart<0||cropLength<1||cropStart+cropLength>left.length)throw Error('Invalid browser DSP audio window')
 const n=left.length,center=new Float32Array(n)
 for(let i=0;i<n;i++)center[i]=(left[i]+right[i])*.5
 const vocalBand=lowpass(highpass(center,120),9000)
 const musicL=new Float32Array(n),musicR=new Float32Array(n)
 const vocalL=new Float32Array(n),vocalR=new Float32Array(n)
 for(let i=0;i<n;i++){
  const v=vocalBand[i]*.92
  vocalL[i]=v;vocalR[i]=v
  musicL[i]=left[i]-v*.72;musicR[i]=right[i]-v*.72
 }
 const bassMono=lowpass(center,180)
 const highL=highpass(musicL,2200),highR=highpass(musicR,2200)
 const bassL=new Float32Array(n),bassR=new Float32Array(n)
 const drumL=new Float32Array(n),drumR=new Float32Array(n)
 const otherL=new Float32Array(n),otherR=new Float32Array(n)
 for(let i=0;i<n;i++){
  const bass=bassMono[i]*.9
  bassL[i]=bass;bassR[i]=bass
  drumL[i]=highL[i]*.55;drumR[i]=highR[i]*.55
  otherL[i]=musicL[i]-bass-.55*highL[i]
  otherR[i]=musicR[i]-bass-.55*highR[i]
 }
 const a=[{left:vocalL,right:vocalR},{left:musicL,right:musicR},{left:drumL,right:drumR},{left:bassL,right:bassR},{left:otherL,right:otherR}]
 return a.map(p=>({left:p.left.slice(cropStart,cropStart+cropLength),right:p.right.slice(cropStart,cropStart+cropLength)}))
}
