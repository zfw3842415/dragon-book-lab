import { useState,useEffect,useMemo,useRef, type ReactNode } from 'react'
import { ArrowLeftRight, WrapText } from 'lucide-react'
import { BookOpen, BookOpenCheck, Bookmark, Braces, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, ClipboardCheck, Copy, ListChecks, NotebookPen, RotateCcw, ScrollText, SquarePen } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from './ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import { cn } from '@/lib/utils'
import { type Book,go } from '@/lib/useBook'
import {getChapter,chapterNumber,sections,keyForTopic,summaries,type Section, type Question} from '@/course'
import {registry} from '@/lab'
import {Tool, Pane} from './Common'
import {Player} from './Player'
import {shuffledOrder} from '@/lib/order'

export type OpenPage=(page:number)=>void
export const PageButton=({page,open,children}:{page:number;open:OpenPage;children?:ReactNode})=><button type="button" className="page-button" onClick={()=>open(page)} title={'查看原书第 '+page+' 页'}><BookOpen size={15}/>{children??('第 '+page+' 页')}</button>

const noteLimit=10000
// Both editors use the same per-section draft. When storage is blocked, keep
// it in memory across route changes. Null also masks a failed removal.
const temporaryDrafts=new Map<string,string|null>()
function readDraft(key:string){
  if(temporaryDrafts.has(key))return temporaryDrafts.get(key)??null
  try{
    const value=sessionStorage.getItem(key)
    return value!==null&&value.length<=noteLimit?value:null
  }catch{return null}
}
function storeDraft(key:string,text:string|null){
  try{
    if(text===null)sessionStorage.removeItem(key)
    else sessionStorage.setItem(key,text)
    temporaryDrafts.delete(key)
  }catch{temporaryDrafts.set(key,text)}
}

type NotePadProps={book:Book;section:Section;close:()=>void}
export function NotePad(props:NotePadProps){
  // The route can change one render before App dismisses the overlay.
  return <SectionNote key={props.section.id} {...props}/>
}
function SectionNote({book,section,close}:NotePadProps){
  const key='dragon-study-v1:note-draft:'+section.id
  const original=book.data.notes[section.id]??''
  const [{note,restored},write]=useState(()=>{
    const draft=readDraft(key)
    return {note:draft??original,restored:draft!==null&&draft!==original}
  })
  const [warn,setWarn]=useState(false)
  const dirty=note!==original
  const edit=(text:string)=>{
    // Persist at the input event. A route change can bypass Pane.close.
    storeDraft(key,text===original?null:text)
    write({note:text,restored:false})
    setWarn(false)
  }
  const done=()=>{if(dirty&&!warn)setWarn(true);else close()}
  const clearAndClose=()=>{storeDraft(key,null);close()}
  const save=()=>{
    if(dirty)book.note(section.id,note)
    clearAndClose()
  }
  return <Pane open title="本节笔记" description={section.id+'  '+section.title+(restored?' · 已恢复未保存的草稿':'')} close={done}>
    <textarea className="note-text" autoFocus placeholder="记下一个例子，或还没想明白的问题…" value={note} maxLength={noteLimit}
      onChange={e=>edit(e.currentTarget.value)}
      onKeyDown={e=>{
        if(!e.nativeEvent.isComposing&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){
          e.preventDefault()
          save()
        }
      }}/>
    <div className="form-actions note-actions">
      {warn?<Button variant="ghost" onClick={clearAndClose}>放弃修改</Button>:<small>{note.length} / {noteLimit}</small>}
      <Button disabled={!dirty} onClick={save}><Check/>保存笔记</Button>
    </div>
  </Pane>
}
export function QuestionBox({q,qid,book,n}:{q:Question;qid:string;book:Book;n?:number}){
  const [title,choices,why]=q
  const [retry,again]=useState(false)
  const picked=retry?undefined:book.data.answers[qid]
  const order=useMemo(()=>shuffledOrder(choices.length,qid+title),[qid,choices.length,title])
  return <div className="question-box">
    <h3>{n!=null&&<span>{String(n).padStart(2,'0')}.</span>} {title}</h3>
    <div className="answers">{order.map((k,i)=>{
      const state=picked==null?'':k===0?'correct':picked===k?'incorrect':''
      return <button key={i} type="button" disabled={picked!=null} aria-pressed={picked===k} className={state} onClick={()=>{again(false);book.answer(qid,k)}}>
        <span>{String.fromCharCode(65+i)}</span><span>{choices[k]}</span>
        {state==='correct'?<CircleCheck aria-label="正确选项" size={20}/>:state==='incorrect'?<CircleX aria-label="选择错误" size={20}/>:null}
      </button>
    })}</div>
    {picked!=null&&<div className={'answer-info '+(picked===0?'ok':'retry')} role="status"><div><strong>{picked===0?'回答正确':'再想一想'}</strong><Button size="sm" variant="ghost" onClick={()=>again(true)}><RotateCcw/>重新作答</Button></div><p>{why}</p></div>}
  </div>
}
function Topics({section,open}:{section:Section;open:OpenPage}){
  return <div className="reading">
    <p className="lead">{section.lead}</p>
    {section.topics.map(([id,title,page,text,example])=><section key={id} id={keyForTopic(id)} className="topic">
      <div className="topic-head">
        <h3>{id!==section.id&&!/^[AB]/.test(id)&&<span>{id}</span>}{title}</h3>
        <PageButton page={page} open={open}/>
      </div>
      <p>{text}</p>
      <aside className="micro-example"><span>例</span><p>{example}</p></aside>
    </section>)}
  </div>
}
export function CopyBlock({code,label}:{code:string;label?:string}){
  const [copied,ok]=useState(false)
  const [wrap,setWrap]=useState(false)
  const [wide,setWide]=useState(false)
  const block=useRef<HTMLPreElement>(null)
  useEffect(()=>{
    const pre=block.current
    if(!pre||wrap)return
    const measure=()=>{if(pre.clientWidth)setWide(pre.scrollWidth>pre.clientWidth+1)}
    const observer=new ResizeObserver(measure)
    observer.observe(pre)
    const text=pre.querySelector('code')
    if(text)observer.observe(text)
    measure()
    return ()=>observer.disconnect()
  },[code,wrap])
  const copy=async()=>{try{await navigator.clipboard.writeText(code);ok(true);toast.success('已复制');setTimeout(()=>ok(false),1800)}
    catch{toast.error('当前浏览器无法直接复制，请选中文字后复制。')}}
  return <div className="code-block">
    <div>
      <span>{label??'示例'}</span>
      {(wide||wrap)&&<button type="button" className="code-wrap" aria-label="自动换行"
        aria-pressed={wrap} onClick={()=>setWrap(on=>!on)}>
        {wrap?<Check size={16}/>:<WrapText size={16}/>}换行
      </button>}
      <Tool label="复制示例" onClick={copy}>{copied?<Check/>:<Copy/>}</Tool>
    </div>
    <pre ref={block} data-wrap={wrap} tabIndex={wide&&!wrap?0:undefined}
      aria-label={wide&&!wrap?'示例代码，可横向滚动或开启自动换行':undefined}><code>{code}</code></pre>
    {wide&&!wrap&&<small className="scroll-hint" aria-hidden="true"><ArrowLeftRight size={15}/>左右滑动查看整行</small>}
  </div>
}
export function ChapterReview({section,book,open}:{section:Section;book:Book;open:OpenPage}){
  const chapter=getChapter(section.id)
  const summary=summaries[chapter.id]
  if(!summary)return null
  return <div className="review-panel reading">
    <div className="topic-head">
      <h3>{chapter.title}</h3>
      {summary.summary&&<PageButton page={summary.summary[1]} open={open}>{summary.summary[0]} 总结</PageButton>}
    </div>
    <ul className="takeaways">{summary.takeaways.map((t,i)=><li key={i}><Check size={17}/>{t}</li>)}</ul>
    {summary.reading&&<>
      <div className="topic-head"><h3>延伸阅读</h3>{summary.references&&<PageButton open={open} page={summary.references[1]}>{summary.references[0]} 参考文献</PageButton>}</div>
      <p>{summary.reading}</p></>}
    <div className="review-actions"><Button variant="outline" onClick={()=>go('practice',section.id,'chapter')}><ClipboardCheck/>本章练习</Button>
      <span>{chapter.sections.filter(s=>book.data.done.includes(s.id)).length} / {chapter.sections.length} 节已完成</span></div>
  </div>
}
export function Lesson({section,book,open,note}:{section:Section;book:Book;open:OpenPage;note:()=>void}){
  const {data,route}=book
  const chapter=getChapter(section.id),demo=registry[section.id]
  const saved=data.saved.includes(section.id),done=data.done.includes(section.id)
  const index=sections.indexOf(section)
  const prev=sections[index-1],next=sections[index+1]
  const tab=['example','quiz','review'].includes(route.anchor)?route.anchor:'concept'
  const endPage=Math.max(section.page,next&&getChapter(next.id)===chapter?next.page:chapter.end)
  useEffect(()=>{
    const a=route.anchor
    if(!a||route.tabChange)return
    const timer=setTimeout(()=>{
      const target=document.getElementById(a.startsWith('topic-')?a:'reading')
      target?.scrollIntoView({block:'start',behavior:'instant'})
      if(a.startsWith('topic-')&&!book.reduced)target?.animate([{backgroundColor:'var(--blue-pale)'},{backgroundColor:'transparent'}],{duration:1600})
    },60)
    return ()=>clearTimeout(timer)
  },[route,book.reduced])
  const nDone=section.quiz.filter((_,i)=>data.answers[section.id+'-'+i]===0).length
  return <article className="lesson content-width">
    <div className="lesson-top">
      <div className="crumbs">
        <span>{chapterNumber(chapter.id)}　{chapter.title}</span><ChevronRight size={15}/><span>{section.id}</span>
      </div>
      <div className="lesson-actions">
        <PageButton open={open} page={section.page}>{'原书 '+section.page+(endPage===section.page?'':'–'+endPage)+' 页'}</PageButton>
        <span className="divider"/>
        <Tool label={data.notes[section.id]?'编辑笔记':'写笔记'} onClick={note} className={cn(data.notes[section.id]&&'marked')}><NotebookPen/></Tool>
        <Tool label={saved?'取消收藏':'收藏本节'} aria-pressed={saved} onClick={()=>book.bookmark(section.id)} className={cn(saved&&'marked')}><Bookmark fill={saved?'currentColor':'none'}/></Tool>
      </div>
    </div>
    <h1>{section.title}{done&&<CircleCheck size={24} className="done-mark" aria-label="本节已完成"/>}</h1>
    <p className="intro-copy">{demo?.intro||demo?.title||section.lead}</p>
    <Player section={section} book={book}/>
    {chapter.id==='A'&&<div className="bench-action"><Button variant="outline" onClick={()=>go('labs',section.id,'workbench')}><Braces/>打开编译工作台</Button></div>}
    <Tabs value={tab} onValueChange={book.selectTab} className="lesson-tabs" id="reading">
      <TabsList className="tabstrip" aria-label="课程内容">
        <TabsTrigger value="concept"><BookOpen/>知识讲解</TabsTrigger>
        <TabsTrigger value="example"><Braces/>案例推演</TabsTrigger>
        <TabsTrigger value="quiz"><ListChecks/>随堂练习{nDone>0&&<small>{nDone}/{section.quiz.length}</small>}</TabsTrigger>
        {summaries[chapter.id]&&<TabsTrigger value="review"><ScrollText/>本章回顾</TabsTrigger>}
      </TabsList>
      <TabsContent value="concept"><Topics section={section} open={open}/></TabsContent>
      <TabsContent value="example"><div className="reading example">
        <h3>{section.example.title}</h3>
        <CopyBlock code={section.example.code} label={section.id+'　'+section.title}/>
        <p>{section.example.explain}</p>
      </div></TabsContent>
      <TabsContent value="quiz"><div className="reading lesson-quiz">
        <div className="question-info"><span>自测题 · 已答对 {nDone} / {section.quiz.length}</span>
          {section.exercise&&<PageButton page={section.exercise[1]} open={open}>原书练习 · 第 {section.exercise[1]} 页</PageButton>}
        </div>
        {section.quiz.map((q,i)=><QuestionBox q={q} key={i} qid={section.id+'-'+i} book={book} n={i+1}/>)}
      </div></TabsContent>
      <TabsContent value="review"><ChapterReview section={section} book={book} open={open}/></TabsContent>
    </Tabs>
    {data.notes[section.id]&&<aside className="my-note"><button onClick={note}><SquarePen size={17}/>我的笔记</button><p>{data.notes[section.id]}</p></aside>}
    <div className="finish-row">
      <Button className={cn('complete',done&&'finished')} variant={done?'outline':'default'} onClick={()=>book.complete(section.id)}><BookOpenCheck/>{done?'已完成本节':'标记为已完成'}</Button>
      {!done&&tab!=='quiz'&&<Button variant="ghost" onClick={()=>go('learn',section.id,'quiz')}>做随堂练习</Button>}
    </div>
    <footer className="chapter-pager">
      {prev?<a href={'#/learn/'+prev.id}><ChevronLeft/><span><small>上一节</small>{prev.id}　{prev.title}</span></a>:<span/>}
      {next?<a href={'#/learn/'+next.id} className="next"><span><small>下一节</small>{next.id}　{next.title}</span><ChevronRight/></a>:<a href="#/library">查看学习记录</a>}
    </footer>
  </article>
}
