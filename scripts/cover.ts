import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {buildSync,transformSync} from 'esbuild'
import type {Plugin} from 'vite'
import {chapters,sections,summaries} from '../src/course/index'

const file=(name:string)=>fileURLToPath(new URL('../src/cover/'+name,import.meta.url))
function preface(){
  const template=readFileSync(file('index.html'),'utf8')
  const css=transformSync(readFileSync(file('cover.css'),'utf8'),{loader:'css',target:'es2022',minify:true}).code
  const js=buildSync({entryPoints:[file('front.ts')],bundle:true,write:false,format:'iife',minify:true,charset:'utf8',target:'es2022'}).outputFiles[0].text
  const toc=chapters.map(ch=>{
    const id=Number.isNaN(+ch.id)?'附录 '+ch.id:ch.id.padStart(2,'0')
    const items=ch.sections.map(s=>'<a href="#/learn/'+s.id+'"><span>'+s.id+'</span> '+s.title+'</a>').join('')
    const review=summaries[ch.id]?.summary
    const back=review?'<a class="cover-review" href="#/learn/'+ch.sections.at(-1)!.id+'/review"><span>'+review[0]+'</span> 本章回顾 ↗</a>':''
    return '<details><summary><span>'+id+'</span>'+ch.title+'<small>'+ch.sections.length+' 节</small><i></i></summary><div>'+items+back+'</div></details>'
  }).join('\n')
  return {css,body:template.replace('SECTION_COUNT',String(sections.length)).replace('<!--CHAPTERS-->',()=>toc)+'\n<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script>'}
}
// Deliver the interactive frontispiece and the complete chapter directory in
// the initial HTML. The course module can load while the reader explores it.
export function interactiveCover():Plugin{
  return {
    name:'book-frontispiece',
    transformIndexHtml:{
      order:'post',
      handler(html){
        const {css,body}=preface()
        const failed=' onerror="document.documentElement.dataset.courseFailed=1;window.dispatchEvent(new Event(\'course-load-error\'))"'
        return html.replace('</head>',()=>'<style>'+css+'</style>\n</head>')
          .replace('<div id="root"></div>',()=>body+'\n<div id="root"></div>')
          .replace(/<script type="module" ([^>]+)>/g,(_,attrs:string)=>'<script type="module" '+attrs+failed+'>')
          .replace(/<link rel="stylesheet" ([^>]+)>/g,(_,attrs:string)=>'<link rel="stylesheet" '+attrs+' media="print" data-course-style onload="this.media=\'all\'"'+failed+'>')
      }
    },
    handleHotUpdate({file,server}){
      if(!file.replaceAll('\\','/').includes('/src/cover/'))return
      server.ws.send({type:'full-reload'})
      return []
    }
  }
}
