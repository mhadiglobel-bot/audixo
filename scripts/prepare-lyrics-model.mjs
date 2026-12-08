/** Build the lazy-loaded local speech model from immutable, verified assets. */
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname,resolve} from 'node:path'
const revision='64da57285918e20ea79ea5c88eed7197933abaa8'
const root=resolve('public/lyrics-models/whisper-base-'+revision.slice(0,7))
const files={
 'config.json':'d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b',
 'generation_config.json':'3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05',
 'preprocessor_config.json':'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
 'tokenizer.json':'27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
 'tokenizer_config.json':'2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce',
 'onnx/encoder_model_quantized.onnx':'3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9',
 'onnx/decoder_model_merged_quantized.onnx':'a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861',
}
const checksum=bytes=>createHash('sha256').update(bytes).digest('hex')
await Promise.all(Object.entries(files).map(async ([file,expected])=>{
 const target=resolve(root,file)
 const cached=await readFile(target).catch(()=>null)
 if(cached&&checksum(cached)===expected)return
 for(let attempt=0;attempt<2;attempt++)try{
  const response=await fetch('https://huggingface.co/Xenova/whisper-base/resolve/'+revision+'/'+file,{signal:AbortSignal.timeout(120000)})
  if(!response.ok)throw Error('HTTP '+response.status)
  const bytes=Buffer.from(await response.arrayBuffer())
  if(checksum(bytes)!==expected)throw Error('SHA-256 mismatch')
  await mkdir(dirname(target),{recursive:true})
  await writeFile(target+'.tmp',bytes)
  await rename(target+'.tmp',target)
  return
 }catch(e){
  if(attempt===1)throw Error('Could not prepare pinned lyrics model '+file+': '+e.message)
 }
}))
console.log('Prepared seven checksum-verified, same-origin Roman-script lyrics model assets.')
