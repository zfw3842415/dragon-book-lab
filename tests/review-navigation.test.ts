import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {chapters,summaries} from '../src/course'
import type {Book} from '../src/lib/useBook'

function loadSidebar(){
  // Skip the credit footer's stylesheet during server rendering on Node 22.12.
  const require=createRequire(import.meta.url)
  const previous=require.extensions['.css']
  require.extensions['.css']=()=>{}
  try{
    const {Sidebar}=require('../src/components/Navigation.tsx') as typeof import('../src/components/Navigation')
    const {TooltipProvider}=require('../src/components/ui/tooltip.tsx') as typeof import('../src/components/ui/tooltip')
    return {Sidebar,TooltipProvider}
  }
  finally{
    if(previous)require.extensions['.css']=previous
    else delete require.extensions['.css']
  }
}

test('本章回顾和普通小节在章节目录中只选中一项，附录没有回顾链接时保留小节',()=>{
  const {Sidebar,TooltipProvider}=loadSidebar()
  const noop=()=>{}
  for(const chapter of chapters){
    const last=chapter.sections.at(-1)!.id
    for(const id of new Set([last,chapter.sections[0].id]))for(const anchor of ['review','concept','quiz','example','']){
      const book={route:{area:'learn',id,anchor},data:{done:[],last:id},reduced:true} as unknown as Book
      const html=renderToStaticMarkup(createElement(TooltipProvider,{children:createElement(Sidebar,{book,hide:noop,closeMobile:noop})}))
      const toc=html.split('aria-label="课程目录"')[1].split('</nav>')[0]
      const selected=[...toc.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)]
      const isReview=anchor==='review'&&summaries[chapter.id]?.summary
      assert.equal(selected.length,1,id+' '+anchor)
      assert.ok(selected[0][0].includes('href="#/learn/'+(isReview?last+'/review':id)+'"'),id+' '+anchor)
    }
  }
})
