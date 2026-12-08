import {processFastStemChunk} from './fastStemDSP'
type Work={type:'split';index:number;left:Float32Array;right:Float32Array;cropStart:number;cropLength:number}
let active=false
self.onmessage=(event:MessageEvent<Work>)=>{
 const job=event.data
 if(job.type!=='split'||active)return
 active=true
 try{
  const tracks=processFastStemChunk(job.left,job.right,job.cropStart,job.cropLength)
  ;(self as unknown as {postMessage:(value:unknown,transfer:Transferable[])=>void})
   .postMessage({type:'part',index:job.index,tracks},tracks.flatMap(t=>[t.left.buffer,t.right.buffer]))
 }catch(error){
  self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)})
 }finally{active=false}
}
