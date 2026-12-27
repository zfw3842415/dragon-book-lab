import { Choice } from '@/components/Choice'
import {Sources} from './Credits'
import { useEffect,useRef,useState, useMemo } from 'react'
import { BookOpen, BookMarked, Bookmark, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, CircleDashed, Code2, Download, FlaskConical, NotebookPen, Search, Shuffle, Upload } from 'lucide-react'
import {allQuestions,chapters,getChapter,getSection,chapterNumber,sections,type Section} from '@/course'
import {registry,labList} from '@/lab'
import {go,type Book} from '@/lib/useBook'
import {useListHistory} from '@/lib/useListHistory'
import {cn} from '@/lib/utils'
import {toast} from 'sonner'
import {QuestionBox,NotePad,type OpenPage} from './Lesson'
import {Player} from './Player'
import ExperimentPrint from '@/visuals/plates/ExperimentPrint'
import {Button} from './ui/button'
import {Pane,Tool,ProgressBar} from './Common'
import { Carousel,CarouselContent,CarouselItem,CarouselPrevious,CarouselNext,type CarouselApi } from './ui/carousel'

export function Settings({book,close,open}:{book:Book;close:()=>void;open:OpenPage}){
  const {data,update}=book
  return <Pane title="阅读设置" open close={close} className="settings-pane">
    <div className="setting-row"><span>外观</span><div className="segment">{(['system','light','dark']as const).map((id,i)=><button key={id} aria-pressed={data.theme===id} className={cn(data.theme===id&&'chosen')} onClick={()=>update({theme:id})}>{['跟随系统','浅色','深色'][i]}</button>)}</div></div>
    <div className="setting-row"><span>讲义字号</span><div className="segment">{[1,1.1,1.2].map((font,i)=><button key={font} aria-pressed={data.font===font} className={cn(data.font===font&&'chosen')} onClick={()=>update({font})}>{['标准','较大','大'][i]}</button>)}</div></div>
    <div className="setting-row"><span>减少动态效果</span><button role="switch" aria-label="减少动态效果" aria-checked={data.reduced} className={cn('toggle',data.reduced&&'on')} onClick={()=>update({reduced:!data.reduced})}><i/></button></div>
    {book.reduced&&!data.reduced&&<p className="help-copy">已跟随系统减少动态效果。</p>}
    <div className="keyboard-help"><h3>演示快捷键</h3><div><span>播放或暂停</span><kbd>Space</kbd></div><div><span>上一步和下一步</span><kbd>←　→</kbd></div><div><span>从头开始</span><kbd>R</kbd></div><div><span>搜索</span><kbd>⌘ / Ctrl + K</kbd></div></div>
    <Button variant="outline" onClick={()=>{close();open(getSection(book.route.id).page)}}><BookOpen/>查看配套原书</Button>
    <p className="help-copy">本课程依据《编译原理》中文第 2 版编写。书中印刷第 1 页对应扫描文件的第 17 页。学习记录仅保存在此浏览器。</p>
    <Sources/>
  </Pane>
}
function FilterChapters({value,change}:{value:string;change:(x:string)=>void}){
  return <div className="select-wrap">
    <Choice label="按章筛选" value={value} onChange={change}
      options={[
        { value: 'all', label: '全部章节' },
        ...chapters.map(c => ({ value: c.id, label: chapterNumber(c.id)+'　'+c.title })),
      ]}/>
  </div>
}
function Band({title,lead}:{title:string;lead:string}){
  return <div className="page-band"><h1>{title}</h1><p>{lead}</p></div>
}
function Empty({label,description,action='回到课程',onClick=()=>go('learn')}:{label:string;description:string;action?:string;onClick?:()=>void}){
  return <div className="empty-study"><BookMarked size={34} strokeWidth={1.5}/><h3>{label}</h3><p>{description}</p><Button variant="outline" onClick={onClick}>{action}</Button></div>
}
const specials=[
  ['3.7','从正则到自动机','automata'],['4.4','构造预测分析表','tree'],['6.2','生成三地址代码','code'],['7.6','跟踪垃圾回收','heap'],
  ['9.2','数据流分析','tree'],['11.2','矩阵乘法与缓存','grid'],['A.9','编译器前端','code'],['B.1','线性独立解','grid']
]
export function Labs({book,compiler}:{book:Book;compiler:React.ReactNode}){
  const {route}=book
  const [{filter,query,slide},update]=useListHistory('labs',{filter:'all',query:'',slide:0},route.anchor!=='demo'&&route.anchor!=='workbench')
  const [initialSlide]=useState(slide)
  const [carousel,setCarousel]=useState<CarouselApi>()
  useEffect(()=>{
    if(!carousel)return
    const remember=()=>update({slide:carousel.selectedScrollSnap()})
    carousel.on('select',remember)
    return ()=>{carousel.off('select',remember)}
  },[carousel,update])
  const matches=labList.filter(s=>(filter==='all'||getChapter(s.id).id===filter)&&[s.title,s.id,registry[s.id].title,...s.topics.map(t=>t[1])].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  if(route.anchor==='demo'&&registry[route.id]){
    const s=getSection(route.id)
    return <div className="content-width area-page lab-room">
      <Button variant="ghost" onClick={()=>go('labs')}><ChevronLeft/>所有实验</Button>
      <Band title={registry[s.id].title} lead={registry[s.id].how||s.lead}/>
      <Player section={s} book={book} resetOnMount/>
      <div className="finish-row"><Button variant="outline" onClick={()=>go('learn',s.id,'concept')}><BookOpen/>{s.id}　{ s.title }</Button></div>
    </div>
  }
  if(route.anchor==='workbench')return <div className="content-width area-page lab-room"><Button variant="ghost" onClick={()=>go('labs')}><ChevronLeft/>所有实验</Button>{compiler}</div>
  return <div className="content-width area-page">
    <Band title="实验室" lead="改动一处输入，观察它怎样改变后续的每一步。"/>
    <div className="workbench-link"><div><span><Code2/>附录 A</span><h2>编译一段自己的程序</h2><p>从词法单元、语法树到三地址代码，逐项检查编译结果。</p></div>
      <Button onClick={()=>go('labs','A.9','workbench')}><FlaskConical/>打开工作台</Button></div>
    <Carousel opts={{align:'start',skipSnaps:false,startIndex:initialSlide}} setApi={setCarousel} className="featured" aria-label="精选实验">
      <div className="section-line"><h2>精选实验</h2><div className="slide-tools"><CarouselPrevious/><CarouselNext/></div></div>
      <CarouselContent>{specials.filter(([id])=>registry[id]).map(([id,t])=><CarouselItem key={id} className="basis-[78%] sm:basis-1/2 lg:basis-1/3 xl:basis-1/4">
        <button onClick={()=>go('labs',id,'demo')} className="feature-item">
          <ExperimentPrint id={id}/><span><small>{id}</small>{t}</span>
        </button>
      </CarouselItem>)}</CarouselContent>
    </Carousel>
    <div className="section-line all-labs"><h2>全部实验 <small>{matches.length}</small></h2><div className="lab-select">
      <label className="field-icon"><Search size={17}/><input aria-label="搜索实验" type="search" placeholder="搜索实验" value={query} onChange={e=>update({query:e.target.value})}/></label>
      <FilterChapters value={filter} change={filter=>update({filter})}/>
    </div></div>
    {!matches.length?<Empty label="没有匹配的实验" description="试试其他关键词或章节。" action="清除条件" onClick={()=>update({filter:'all',query:''})}/>:
      <div className="study-list">{matches.map(s=><button className="study-link" key={s.id} onClick={()=>go('labs',s.id,'demo')}><span className="study-num">{s.id}</span><div><b>{registry[s.id].title}</b><small>{s.title}</small></div><ChevronRight size={17}/></button>)}</div>}
  </div>
}

export function Practice({book}:{book:Book}){
  type Round={filter:string;mode:string;idx:number;showSummary:boolean;gridOpen:boolean;keys:string[]}
  const [state,update]=useListHistory<Round>('practice',{
    filter:book.route.anchor==='chapter'?getChapter(book.route.id).id:'all',
    mode:'所有题目',idx:0,showSummary:false,gridOpen:false,keys:[],
  })
  const {filter,mode,showSummary,gridOpen,keys}=state
  const board=useRef<HTMLDivElement>(null)
  const {answers}=book.data
  const pool=useMemo(()=>allQuestions.filter(q=>filter==='all'||getChapter(q.section.id).id===filter),[filter])
  // Preserve the original membership of a practice round. Answering a question
  // or reviewing it in the lesson must not shift the rest of the answer sheet.
  const session=useMemo(()=>{
    if(mode==='所有题目')return pool
    const included=new Set(keys)
    return pool.filter(q=>included.has(q.key))
  },[pool,mode,keys])
  const idx=Math.max(0,Math.min(state.idx,session.length-1))
  const current=session[idx]
  const total=pool.length,correct=pool.filter(t=>answers[t.key]===0).length,wrong=pool.filter(t=>answers[t.key]>0).length
  const reset=(mode:string,filter:string)=>{
    const keys=mode==='所有题目'?[]:allQuestions.filter(q=>(filter==='all'||getChapter(q.section.id).id===filter)&&
      (mode==='未作答'?answers[q.key]===undefined:answers[q.key]>0)).map(q=>q.key)
    update({filter,mode,keys,idx:0,showSummary:false})
  }
  const pick=(i:number)=>update({idx:i,showSummary:false})
  const fromGrid=(i:number)=>{
    pick(i)
    requestAnimationFrame(()=>{
      board.current?.focus({preventScroll:true})
      board.current?.scrollIntoView({block:'start',behavior:'instant'})
    })
  }
  return <div className="content-width area-page practice-room">
    <Band title="练习" lead="每道题都有解析。答错的题会留在错题本，直到你重新答对。"/>
    <div className="practice-filters"><div className="segment">
      {['所有题目','未作答','错题本'].map((m,i)=><button key={m} aria-pressed={m===mode} className={cn(m===mode&&'chosen')} onClick={()=>reset(m,filter)}>{m} <small>{[total,total-correct-wrong,wrong][i]}</small></button>)}
    </div><FilterChapters value={filter} change={v=>reset(mode,v)}/></div>
    {!current?<Empty label={mode==='未作答'?'这一组已经全部答过了':'这里暂时没有错题'} description="可以切换章节，或从所有题目中选一道。" action="查看所有题目" onClick={()=>reset('所有题目',filter)}/>:
      showSummary?<div className="quiz-end">
        <CircleCheck size={36}/><h2>本组练习</h2>
        <p>答对 {session.filter(q=>answers[q.key]===0).length} 题，答错 {session.filter(q=>answers[q.key]>0).length} 题，还有 {session.filter(q=>answers[q.key]===undefined).length} 题待完成。</p>
        <Button variant="outline" onClick={()=>pick(0)}>查看答案</Button>
        {session.some(q=>answers[q.key]===undefined)&&<Button onClick={()=>pick(session.findIndex(q=>answers[q.key]===undefined))}>继续未答题</Button>}
        {!!wrong&&<Button onClick={()=>reset('错题本',filter)}>去错题本</Button>}
      </div>:
      <div className="practice-board" ref={board} tabIndex={-1} role="group" aria-label={'第 '+(idx+1)+' 题'}>
        <div className="practice-info"><button onClick={()=>go('learn',current.section.id,'concept')}><BookOpen size={16}/>{current.section.id}　{current.section.title}</button>
          <span>{idx+1} / {session.length}</span></div>
        <QuestionBox book={book} qid={current.key} q={current.q} key={current.key}/>
        <div className="practice-controls"><Button variant="outline" onClick={()=>pick(idx-1)} disabled={idx===0}><ChevronLeft/>上一题</Button>
        <Button variant="ghost" onClick={()=>{if(session.length>1)pick((idx+1+Math.floor(Math.random()*(session.length-1)))%session.length)}} disabled={session.length<2}><Shuffle/>随机一题</Button>
        <Button onClick={()=>idx===session.length-1?update({showSummary:true}):pick(idx+1)}>{idx===session.length-1?'本组结果':'下一题'}<ChevronRight/></Button></div>
      </div>}
    {session.length>0&&<details className="question-grid" open={gridOpen} onToggle={e=>update({gridOpen:e.currentTarget.open})}>
      <summary>答题卡 <span>本组共 {session.length} 题</span></summary><div>{session.map((t,i)=><button key={t.key} onClick={()=>fromGrid(i)} aria-current={i===idx} aria-label={'第 '+(i+1)+' 题，'+(answers[t.key]==null?'未答':answers[t.key]===0?'正确':'错误')} className={cn(answers[t.key]===0?'right':answers[t.key]>0&&'wrong')}>{i+1}</button>)}</div></details>}
  </div>
}
export function Library({book}:{book:Book}){
  const [state,update]=useListHistory('library',{show:'学习进度',opened:[] as string[]})
  const [edit,setEdit]=useState<Section|null>(null)
  const file=useRef<HTMLInputElement>(null)
  const {done,saved,recent,answers,notes}=book.data
  const noteList=Object.keys(notes).filter(k=>notes[k])
  const lists:Record<string,string[]>={'学习进度':done,'最近学习':recent,'我的收藏':saved,'我的笔记':noteList}
  const show=Object.hasOwn(lists,state.show)?state.show:'学习进度'
  return <div className="content-width area-page">
    <Band title="我的学习" lead={book.blocked?'浏览器限制了本地存储。请在关闭页面前导出学习记录。':'进度、收藏、笔记和答题记录保存在当前浏览器，可以导出到其他设备。'}/>
    <div className="stats">{[['已完成',done.length+' / '+sections.length,'节'],['已答对',Object.values(answers).filter(n=>n===0).length+' / '+allQuestions.length,'题'],['已收藏',saved.length,'节'],['学习笔记',noteList.length,'篇']].map(([label,n,unit])=><div key={label}><span>{label}</span><b>{n}<small>{unit}</small></b></div>)}</div>
    <div className="section-line library-tools"><div className="segment">
      {Object.keys(lists).map(k=><button key={k} onClick={()=>update({show:k})} aria-pressed={k===show} className={cn(k===show&&'chosen')}>{k}</button>)}</div>
      <div><Tool label="导出记录" onClick={book.download}><Download/></Tool>
      <Tool label="导入记录" onClick={()=>file.current?.click()}><Upload/></Tool>
      <input type="file" accept="application/json,.json" aria-label="导入学习记录" ref={file} hidden onChange={async e=>{
        const f=e.currentTarget.files?.[0];e.currentTarget.value=''
        if(f)try{await book.restore(f)}catch{toast.error('无法读取，请使用从本书导出的 JSON 文件。')}
      }}/></div>
    </div>
    {show==='学习进度'?<div className="study-list">{chapters.map(c=>{
      const count=c.sections.filter(s=>done.includes(s.id)).length
      return <details className="group-progress" key={c.id} open={state.opened.includes(c.id)} onToggle={e=>{
        const open=e.currentTarget.open
        update(({opened})=>opened.includes(c.id)===open?{}:{opened:open?[...opened,c.id]:opened.filter(id=>id!==c.id)})
      }}>
        <summary><span className="study-num">{Number.isNaN(+c.id)?c.id:c.id.padStart(2,'0')}</span><b>{c.title}</b><div className="group-bar"><ProgressBar done={count} total={c.sections.length}/></div><span>{count} / {c.sections.length}</span><ChevronDown size={17}/></summary>
        {c.sections.map(s=><button key={s.id} onClick={()=>go('learn',s.id)}>{done.includes(s.id)?<CircleCheck size={17}/>:<CircleDashed size={17}/>}{s.id}　{s.title}</button>)}
      </details>
    })}</div>:lists[show].length?<div className="study-list">
      {lists[show].map(id=><div key={id} className="study-item"><button className="study-link" onClick={()=>go('learn',id)}><span className="study-num">{id}</span>
        <div><b>{getSection(id).title}</b>{show==='我的笔记'?<p>{notes[id]}</p>:<small>{getChapter(id).title}</small>}</div></button>
        {show==='我的收藏'?<Tool label="取消收藏" onClick={()=>book.bookmark(id)}><Bookmark fill="currentColor"/></Tool>:show==='我的笔记'?<Tool label="修改笔记" onClick={()=>setEdit(getSection(id))}><NotebookPen/></Tool>:<Tool label="继续学习" onClick={()=>go('learn',id)}><ChevronRight/></Tool>}
      </div>)}
    </div>:<Empty label={show==='我的笔记'?'还没有笔记':show==='我的收藏'?'还没有收藏':'还没有学习记录'} description="在课程标题旁可以收藏小节或写下笔记。"/>}
    {edit&&<NotePad section={edit} book={book} close={()=>setEdit(null)}/>}
  </div>
}
