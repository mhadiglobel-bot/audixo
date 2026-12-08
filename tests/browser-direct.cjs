const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const source=fs.readFileSync('src/services/directMediaUrl.ts','utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
const exported={}
Function('exports',compiled)(exported)
const {parseDirectMediaLink}=exported
assert.deepEqual(parseDirectMediaLink('https://cdn.example.org/media/clip.mp4'),{url:'https://cdn.example.org/media/clip.mp4',filename:'clip',kind:'mp4',mimeType:'video/mp4'})
assert.equal(parseDirectMediaLink('https://cdn.example.org/song.mp3?key=abc').kind,'mp3')
for(const bad of [
 'https://www.youtube.com/watch?v=dQw4w9WgXcQ','https://www.instagram.com/reel/C123/',
 'http://cdn.example.com/clip.mp4','https://localhost/clip.mp4',
 'https://127.0.0.1/video.mp4','https://192.168.1.3/video.mp4',
 'https://user:pass@cdn.example.org/clip.mp4','https://cdn.example.org:9000/clip.mp4',
 'javascript:alert(1)','https://cdn.example.org/index.html'
])assert.equal(parseDirectMediaLink(bad),null,bad)
const converter=fs.readFileSync('src/pages/YouTubeConverter.tsx','utf8')
assert.match(converter,/parseDirectMediaLink\(url\)/)
assert.match(converter,/readDirectSource\(/)
assert.doesNotMatch(converter,/chooseLocal|type=['\x22\x27]file['\x22\x27]/,'Link-only downloader must not display a local import')
const media=fs.readFileSync('src/services/browserMedia.ts','utf8')
assert.match(media,/parseDirectMediaLink\(stream\.url\)/)
console.log('BROWSER DIRECT CONTRACT PASS: HTTPS direct MP3/MP4 validation, link-only downloader and client streaming path')
