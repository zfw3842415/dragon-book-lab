import {checkMusic,musicFiles} from './music.mjs'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'

const audioBytes=checkMusic()
const root=fileURLToPath(new URL('../',import.meta.url))
const checks=[
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bgh[porsu]_[A-Za-z0-9]{32,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /https:\/\/[^\/\s:@]+:[^\/\s@]+@github\.com/i,
  /[a-z]:[\\/]+Users[\\/]+[^\\/]+[\\/]+(?:Downloads|Desktop|Documents)/i,
  /(?:z-library\.sk|z-lib\.sk|1lib\.sk)/i,
  /\bJVBERi0[A-Za-z0-9+/=]{20}/,
  /<script\s+id="local-book"[^>]*>[\w+/=]{100,}/i
]
function audit(name,buffer){
  if(buffer.subarray(0,5).toString()==='%PDF-'||checks.some(pattern=>pattern.test(buffer.toString('utf8'))))throw Error('Unexpected private content in '+name)
}
const index=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean)
if(!index.includes('src/App.tsx')||!index.includes('src/course/outline.ts'))throw Error('Stage the project files in the source repository before checking.')
for(const file of index){
  if(/^(?:tmp|\.openai|\.sites-runtime|node_modules|dist|\.env)(?:\/|\.|$)/.test(file)||/\.(?:pdf|pem|zip|log|key|bak|tmp|local)$/i.test(file))throw Error('Unexpected source file '+file)
  const data=readFileSync(resolve(root,file))
  if(data.length>2000000)throw Error('Unexpected large source file '+file)
  audit(file,data)
}
const dist=resolve(root,'dist')
const output=readdirSync(dist,{recursive:true}).map(String).map(f=>f.replaceAll('\\','/')).filter(f=>statSync(resolve(dist,f)).isFile())
const required=[...musicFiles,'.nojekyll','index.html','offline.html','THIRD_PARTY_NOTICES.txt']
for(const file of required)if(!output.includes(file))throw Error('Missing '+file)
for(const file of output){
  if(!required.includes(file)&&!/^assets\/[\w.-]+\.(js|css)$/.test(file))throw Error('Unexpected Pages asset '+file)
  const data=readFileSync(resolve(dist,file))
  if(data.length>7000000+(file==='offline.html'?audioBytes:0))throw Error('Check size of '+file)
  audit(file,data)
}
for(const file of ['index.html','offline.html']){
  const body=readFileSync(resolve(dist,file),'utf8')
  if(!body.includes('https://github.com/zfw3842415/dragon-book-lab'))throw Error('Missing source link')
  const sections=body.match(/<a href="#\/learn\/[0-9AB]+\.\d+"><span>/g)??[]
  if(new Set(sections).size!==106||!body.includes('id="fold-metal"')||!body.includes('id="fold-level"'))throw Error('Incomplete frontispiece or table of contents')
  if(file==='offline.html'){
    if(!body.includes('data:application/wasm;base64,AGFzbQE'))throw Error('The offline reader requires the embedded JBIG2 decoder')
    if(/<script type="module"[^>]*\bsrc=/.test(body)||body.includes('<link rel="stylesheet"'))throw Error('Offline HTML still refers to external assets')
  }else{
    for(const [,asset] of body.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g))if(!output.includes(asset))throw Error('Missing asset '+asset)
  }
}
console.log('Checked '+index.length+' source files and '+output.length+' static release files.')
console.log(output.sort().join('\n'))
