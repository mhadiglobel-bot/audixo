/** Browser-only direct media URLs, never opaque social media page links. */
export type DirectMediaLink={url:string;filename:string;kind:'mp3'|'mp4';mimeType:string}
export function parseDirectMediaLink(raw:string):DirectMediaLink|null{
 try{
  if(raw.length>4096)return null
  const u=new URL(raw.trim())
  if(u.protocol!=='https:'||u.username||u.password||u.port)return null
  const host=u.hostname.toLowerCase()
  if(!host.includes('.')||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||/^\d+(?:\.\d+){3}$/.test(host)||host.includes(':'))return null
  const match=u.pathname.match(/\/([^/]{1,200})\.(mp4|mp3)$/i)
  if(!match)return null
  const kind=match[2].toLowerCase() as 'mp3'|'mp4'
  const filename=decodeURIComponent(match[1]).replace(/[\u0000-\u001f\\/:*?"<>|]/g,' ').trim().slice(0,105)||'Direct media'
  return {url:u.href,filename,kind,mimeType:kind==='mp4'?'video/mp4':'audio/mpeg'}
 }catch{return null}
}
