import {ReadingMusic} from './ReadingMusic'
import {CourseSwitcher, ShelfLink} from './CourseSwitcher'
import {ProjectLinks} from './Credits'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, ChevronRight, CircleCheck, FlaskConical, LibraryBig, ListChecks, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings2, Sun, type LucideIcon } from 'lucide-react'
import { chapters, getChapter, keyForTopic, sections, summaries, type Section, type Chapter } from '@/course'
import { go, type Area, type Book } from '@/lib/useBook'
import { cn } from '@/lib/utils'
import { Logo, ProgressBar, Tool, Pane } from './Common'
import { registry } from '@/lab'
import {AnimatePresence,motion} from 'motion/react'

const tabs:[Area,string,LucideIcon][]=[['learn','课程学习',BookOpen],['labs','实验室',FlaskConical],['practice','练习',ListChecks],['library','我的学习',LibraryBig]]
export function Header({book,toggle,collapsed,search,settings}:{book:Book;toggle:()=>void;collapsed:boolean;search:()=>void;settings:()=>void}){
  const {route,update,dark}=book
  const [reading,hideTabs]=useState(false)
  const inLesson=route.area==='learn'||(route.area==='labs'&&['demo','workbench'].includes(route.anchor))
  useEffect(()=>{
    if(inLesson){hideTabs(false);return}
    let last=window.scrollY
    hideTabs(false)
    const onScroll=()=>{
      const now=window.scrollY
      if(now<55||now<last-9){hideTabs(false);last=now}
      else if(now>last+28){hideTabs(true);last=now}
    }
    window.addEventListener('scroll',onScroll,{passive:true})
    return ()=>window.removeEventListener('scroll',onScroll)
  },[route,inLesson])
  return <header className={cn('app-header',reading&&'on-page',inLesson&&'lesson-bar')}>
    <div className="brand-area">
      <Tool label="打开目录" className="mobile-menu" onClick={toggle}><Menu/></Tool>
      <div className="cs-trail">
        <ShelfLink/>
        <a href="#/home" className="brand" aria-label="编译原理，返回首页"><Logo/><b>编译原理</b><span>第 2 版</span></a>
      </div>
      {collapsed&&<Tool label="展开目录" className="show-toc" onClick={toggle}><PanelLeftOpen/></Tool>}
    </div>
    <nav className="nav-tabs" aria-label="主导航">{tabs.map(([id,label,Icon])=><a key={id} href={'#/'+id+(id==='learn'?'/'+book.data.last:'')} aria-current={route.area===id?'page':undefined}>{route.area===id&&<motion.i className="nav-glass" layoutId="main-tab-lens" transition={book.reduced?{duration:0}:{type:'spring',stiffness:410,damping:36,mass:.95}}/>}<Icon size={18}/><span>{label}</span></a>)}</nav>
    <div className="header-actions">
        <ReadingMusic/>
        <CourseSwitcher current="dragon-book-lab"/>
      <button className="search-launch" onClick={search} aria-label="搜索章节和知识点"><Search size={17}/><span>搜索知识点</span><kbd>{/Mac|iPhone|iPad/i.test(navigator.platform)?'⌘ K':'Ctrl K'}</kbd></button>
      <Tool label={dark?'切换到浅色':'切换到深色'} onClick={()=>update({theme:dark?'light':'dark'})}>{dark?<Sun/>:<Moon/>}</Tool>
      <Tool label="阅读设置" onClick={settings}><Settings2/></Tool>
    </div>
  </header>
}
function ChapterRow({book,chapter,open,toggle,close}:{book:Book;chapter:Chapter;open:boolean;toggle:()=>void;close:()=>void}){
  const cid=chapter.id
  const selected=getChapter(book.route.id)===chapter&&book.route.area==='learn'
  const review=selected&&book.route.anchor==='review'&&!!summaries[cid]?.summary
  const done=chapter.sections.every(s=>book.data.done.includes(s.id))
  const n=Number.isNaN(+cid)?cid:cid.padStart(2,'0')
  return <div className={cn('chapter-row',selected&&'in-chapter',open&&'opened')}>
    <button className="chapter-trigger" aria-expanded={open} title={chapter.title} onClick={toggle}>
      <span className="chapter-no">{done?<CircleCheck size={17}/>:n}</span>
      <span className="chapter-title">{chapter.short}</span><ChevronRight className="disclose" size={15}/>
    </button>
    <AnimatePresence initial={false}>{open&&<motion.div key="toc" initial={{height:0,opacity:.25}} animate={{height:'auto',opacity:1}} exit={{height:0,opacity:0}} transition={{height:{duration:book.reduced?0:.31,ease:[.22,1,.36,1]},opacity:{duration:book.reduced?0:.2}}} className="contents-wrap"><div className="chapter-contents">
      {chapter.sections.map(s=><a key={s.id} href={'#/learn/'+s.id} onClick={close} aria-current={book.route.id===s.id&&selected&&!review?'page':undefined} className={cn(book.data.done.includes(s.id)&&'studied')}>
        <span className="toc-indicator">{book.data.done.includes(s.id)&&<Check size={11} strokeWidth={3}/>}</span>
        <span className="section-no">{s.id}</span>
        <span>{s.title}</span>
      </a>)}
      {summaries[cid]?.summary&&<a className="chapter-summary-link" href={'#/learn/'+chapter.sections.at(-1)!.id+'/review'} aria-current={review?'page':undefined} onClick={close}><span className="toc-indicator"/><span className="section-no">{summaries[cid].summary![0]}</span>本章回顾</a>}
    </div></motion.div>}</AnimatePresence>
  </div>
}

export function Sidebar({book,hide,closeMobile}:{book:Book;hide:()=>void;closeMobile:()=>void}){
  const cid=getChapter(book.route.id).id
  const [open,setOpen]=useState([cid])
  const scroller=useRef<HTMLElement>(null)
  useEffect(()=>{
    setOpen(p=>p.includes(cid)?p:[cid])
    const region=scroller.current
    if(book.route.area!=='learn'||!region)return
    // Reveal on navigation only. An exiting chapter may briefly contain the old link.
    const reveal=()=>{
      const current=region.querySelector('.in-chapter [aria-current="page"]')
      if(!current||!region.clientHeight)return
      const box=region.getBoundingClientRect(), pos=current.getBoundingClientRect()
      if(pos.top<box.top+3||pos.bottom>box.bottom-8)region.scrollTop+=pos.top-box.top-76
    }
    // The second pass accounts for the height animation. Give the user priority
    // if they start browsing before that animation settles.
    const inputs=['wheel','pointerdown','keydown','click']
    const frame=requestAnimationFrame(reveal)
    const end=setTimeout(()=>{reveal();cancel()},335)
    const cancel=()=>{
      cancelAnimationFrame(frame)
      clearTimeout(end)
      for(const event of inputs)region.removeEventListener(event,cancel)
    }
    for(const event of inputs)region.addEventListener(event,cancel,{passive:true})
    return cancel
  },[cid,book.route.id,book.route.area,book.route.anchor==='review'])
  const {done}=book.data
  return <div className="sidebar-content">
    <div className="toc-head"><span>章节目录</span><Tool label="收起目录" className="side-close" onClick={hide}><PanelLeftClose/></Tool></div>
    <nav className="drawer-tabs" aria-label="主导航">
      {tabs.map(([id,label,Icon])=><a key={id} href={'#/'+id+(id==='learn'?'/'+book.data.last:'')}
        aria-current={book.route.area===id?'page':undefined} onClick={closeMobile}>
        <Icon size={18}/>{label}
      </a>)}
    </nav>
    <nav className="chapter-list" aria-label="课程目录" ref={scroller}>
      {chapters.map(c=><ChapterRow chapter={c} book={book} key={c.id} open={open.includes(c.id)} close={closeMobile}
        toggle={()=>setOpen(p=>p.includes(c.id)?p.filter(s=>s!==c.id):[...p,c.id])}/>)}
    </nav>
    <button className="course-progress" onClick={()=>{closeMobile();go('library')}}>
      <span><span>学习进度</span><span className="progress-readout">{done.length} / {sections.length} 节</span></span>
      <ProgressBar done={done.length} total={sections.length}/>
    </button>
    <ProjectLinks/>
  </div>
}

type Hit={id:string;key:string;name:string;description:string;anchor:string;score:number;page:number}
const ascii=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·\-‐]/g,'')
const keywords:Record<string,string>={
  '1.1':'JIT 虚拟机 编译器 compiler 解释器 interpreter 链接 加载 预处理 汇编',
  '1.2':'compiler pipeline tokens AST phases IR',
  '2.2':'CFG grammar 优先级 二义性 推导',
  '2.7':'作用域 symbol table scope',
  '3.1':'token lexer scanner lexeme 词元 单词',
  '3.2':'双缓冲 哨兵 sentinel',
  '3.3':'regex 正规式 正规表达式 RE 词法规则','3.4':'状态转移图 最长匹配','3.6':'有限自动机 finite automata NFA DFA 状态图','3.7':'Thompson 子集构造 ε闭包 nfa dfa 正规式','3.9':'DFA 最小化 followpos',
  '4.2':'上下文无关语法 CFG 文法 歧义','4.3':'左因子 左递归','4.4':'LL(1) FIRST FOLLOW 递归下降 预测分析','4.5':'shift reduce 移进 归约 句柄','4.6':'LR(0) SLR 项目集 项集 closure goto','4.7':'LR(1) LALR','4.8':'dangling else 悬空','4.9':'Yacc Bison',
  '5.1':'属性文法 SDD 综合属性 继承属性','5.3':'AST 抽象语法树','5.4':'SDT',
  '6.1':'DAG 值编号 有向无环图','6.2':'TAC quadruples SSA 三元式 四元式','6.4':'数组 寻址 偏移','6.5':'类型推断 多态 类型检查 合一','6.6':'短路 布尔表达式','6.7':'backpatching',
  '7.2':'stack 栈帧 活动记录 递归','7.3':'静态链 访问链','7.5':'GC 垃圾收集 引用计数','7.6':'标记 清扫 复制 垃圾收集 GC',
  '8.4':'CFG 控制流图 基本块','8.7':'peephole 窥孔','8.8':'寄存器 图着色 溢出',
  '9.1':'CSE 强度削弱 代码移动 死代码','9.2':'live 活跃变量 可用表达式 到达定值 数据流 reaching definitions','9.3':'半格 不动点','9.5':'PRE 惰性代码移动','9.6':'支配树 dominator 自然循环',
  '10.1':'ILP 指令级并行性','10.5':'software pipelining','11.2':'cache 缓存 矩阵乘法','11.6':'依赖 GCD ILP','11.9':'Farkas 波前','11.11':'SIMD 向量化',
  '12.1':'调用图 过程间分析 上下文敏感','12.3':'Datalog','12.4':'指针 points to 别名','12.7':'binary decision diagram BDD 二分决策图'
}
function indexSection(s:Section){
  const chapter=getChapter(s.id)
  const records=[{key:s.id,name:s.title,page:s.page,body:[s.lead,s.example.code,...s.quiz.map(q=>q[0]),keywords[s.id]??'',registry[s.id]?.title??'',s.example.title,s.example.explain].join(' '),anchor:''},
    ...s.topics.map(t=>({key:t[0],name:t[1],page:t[2],body:t[3]+t[4],anchor:keyForTopic(t[0])}))]
  const m=summaries[chapter.id]
  if(chapter.sections.at(-1)===s){
    if(m?.summary)records.push({key:m.summary[0],name:chapter.title+' · 本章总结',page:m.summary[1],body:m.takeaways.join(' '),anchor:'review'})
    if(m?.references)records.push({key:m.references[0],name:chapter.title+' · 参考文献',page:m.references[1],body:m.reading,anchor:'review'})
  }
  if(s.exercise)records.push({key:s.exercise[0],name:s.title+' · 练习',page:s.exercise[1],body:s.quiz.map(q=>q[0]).join(' '),anchor:'quiz'})
  return records.map(it=>({...it,id:s.id,term:ascii(it.name),content:ascii(it.body),description:chapter.title+' · 第 '+it.page+' 页'}))
}
const searchIndex=sections.flatMap(indexSection)
export function findHits(query:string):Hit[]{
  const q=ascii(query.toUpperCase().replace(/^([AB])\s+(?=\d)/,'$1.'))
  if(!q)return []
  return searchIndex.map(r=>({...r,score:ascii(r.key)===q?0:r.term===q?1:r.term.startsWith(q)?2:ascii(r.key).startsWith(q+'.')?3:r.term.includes(q)?4:ascii(keywords[r.id]??'').includes(q)&&!r.anchor?5:r.content.includes(q)?6:99})).filter(h=>h.score<99).sort((a,b)=>a.score-b.score).slice(0,80)
}
export function SearchBox({book,close}:{book:Book;close:()=>void}){
  const [query,change]=useState('')
  const [choice,select]=useState(0)
  const hits=useMemo(()=>findHits(query),[query])
  const active=hits[choice]
  const empty=!!query.trim()&&!hits.length
  const listId=useId()
  const optionId=(hit:Hit)=>listId+'-'+hit.id+'-'+hit.key+'-'+hit.anchor
  const input=useRef<HTMLInputElement>(null)
  const results=useRef<HTMLDivElement>(null)
  const search=(value:string)=>{change(value);select(0)}
  const choose=(h:Hit)=>{go('learn',h.id,h.anchor);close()}
  useLayoutEffect(()=>{
    const list=results.current
    if(!list)return
    if(choice===0)list.scrollTop=0
    else list.children[choice]?.scrollIntoView({block:'nearest'})
  },[choice,query])
  return <Pane open className="search-dialog" title="搜索课程" close={close} hideHeading>
    <div className="search-field">
      <Search size={21} aria-hidden/>
      <input ref={input} type="search" role="combobox" placeholder="输入章节、知识点或术语" aria-label="搜索内容"
        aria-autocomplete="list" aria-expanded={!!hits.length} aria-controls={listId}
        aria-activedescendant={active?optionId(active):undefined} aria-describedby={listId+'-help'}
        autoComplete="off" autoFocus value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{
          if(e.nativeEvent.isComposing||e.nativeEvent.keyCode===229||!active||e.ctrlKey||e.metaKey||e.altKey)return
          if(e.key==='Enter'){e.preventDefault();choose(active)}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault()
            select((choice+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length)
          }
        }}/>
      <span id={listId+'-help'} className="sr-only">用上下方向键选择搜索结果，按回车打开。</span>
    </div>
    {!query.trim()&&<div className="search-start">
      <h3>常用知识点</h3>
      <div className="chips">{['有限自动机','语法分析树','FIRST','LR(1)','三地址代码','寄存器分配','数据流分析','Datalog'].map(k=><button key={k} onClick={()=>{search(k);input.current?.focus({preventScroll:true})}}>{k}</button>)}</div>
      {book.data.recent.length>0&&<><h3>最近学习</h3>
      {book.data.recent.slice(0,4).map(id=><button key={id} className="recent-link" onClick={()=>{go('learn',id);close()}}><BookOpen size={17}/>{id}　{getChapter(id).sections.find(s=>s.id===id)?.title}</button>)}</>}
    </div>}
    <div id={listId} hidden={!hits.length} className={hits.length?'search-results':undefined} ref={results} role="listbox" aria-label="搜索结果">
      {hits.map((r,i)=><button key={optionId(r)} id={optionId(r)} role="option" tabIndex={-1}
        aria-selected={i===choice} onFocus={()=>select(i)} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(r)}>
        <span>{r.key}</span><div><b>{r.name}</b><small>{r.description}</small></div><ChevronRight size={16} aria-hidden/>
      </button>)}
    </div>
    <div className={empty?'empty-small':'sr-only'} role="status">
      {empty?'没有找到“'+query+'”。可以换用章节号或更短的术语。':hits.length?'显示 '+hits.length+' 条搜索结果。':''}
    </div>
  </Pane>
}
