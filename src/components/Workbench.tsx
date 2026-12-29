import { Choice, SpeedChoice } from '@/components/Choice'
import {useEffect,useMemo,useRef,useState} from 'react'
import {AnimatePresence,motion} from 'motion/react'
import {ArrowRight,Check,ChevronDown,ChevronLeft,ChevronRight,CircleHelp,CornerDownLeft,FastForward,Pause,Play,RotateCcw,TriangleAlert,Undo2} from 'lucide-react'
import {toast} from 'sonner'
import {analyze,replay} from '@/compiler/ir'
import type {Token} from '@/compiler/lexer'
import {getChapter} from '@/course'
import {cn} from '@/lib/utils'
import {go,type Book} from '@/lib/useBook'
import {Button} from './ui/button'
import {Tool,Pane} from './Common'
import {SourceEditor} from './SourceEditor'
import Inspector,{type Inspection} from './Inspector'
import '@/styles/workbench.css'

const samples=[
  ...getChapter('A').sections.map(s=>({id:s.id,label:s.example.title,code:s.example.code})),
  {id:'sum',label:'累加 1 到 5',code:'{\n  int i;\n  int sum;\n  i = 1;\n  sum = 0;\n  while (i <= 5) {\n    sum = sum + i;\n    i = i + 1;\n  }\n}'},
  {id:'error',label:'检查数组越界',code:'{\n  int[3] a;\n  int i;\n  i = 3;\n  a[i] = 10;\n}'}
]
const sampleOf=(id:string)=>samples.find(item=>item.id===id)??samples[8]
const cache=new Map<string,string>()
function Help({close}:{close:()=>void}){
  return <Pane title="如何使用编译工作台" open close={close} className="wb-guide">
    <h3>写一段程序</h3>
    <p>采用附录 A 的块结构语言。用大括号包住整个程序。每个块先声明变量，再写语句。可使用中文变量名、行注释和块注释。</p>
    <pre>{'{\n  int[3] a;\n  int i;\n  i = 1;\n  if (i < 3) a[i] = 6 * 7;\n}'}</pre>
    <h3>读懂编译结果</h3>
    <p>用 Ctrl 或 ⌘ 加回车重新编译。点击一个词法单元、树结点、符号或指令，编辑区会标出对应位置。点击树旁的箭头，收起一整棵子树。</p>
    <p>三地址码中的 %t 表示临时变量，L 表示标号。数组用字节偏移寻址，变量区按源程序下标显示。为了看清作用域和越界，额外显示 local、end 和 check。</p>
    <h3>停在关键一步</h3>
    <p>点击指令序号设置断点。播放或快速运行会在这条指令执行后停下。左右单步键和进度条可以回放。深色标记指示当前指令，变量旁的数值是该步执行后的值。</p>
    <h3>教学模型的范围</h3>
    <p>支持赋值、if / else、while、do / while、break、算术、比较、短路逻辑、嵌套块和定长数组。声明和初始化分两句写。比较两侧类型须相同。</p>
    <p>布局按 int 4 字节、float 8 字节、char 和 bool 各 1 字节计算，未插入对齐空隙。运算用浏览器数值，整数除法向零取整，不模拟机器溢出。char 可取 0 到 255。</p>
    <p>程序在本页运行。每次最多处理 12,000 个字符、2,500 个词法单元和 3,000 条执行记录。修改过的示例在本页切换时保留，刷新后恢复原样。</p>
  </Pane>
}

// The header can open a modal between instructions. Stop at the instruction
// already displayed, even if focus has not yet moved into the portal.
export function scheduleInstruction(delay:number,advance:()=>void,pause:()=>void,
  page:EventTarget&{hidden:boolean;querySelector:(selector:string)=>unknown}=document){
  let timer:ReturnType<typeof setTimeout>|undefined
  const clean=()=>{
    clearTimeout(timer)
    page.removeEventListener('visibilitychange',blocked)
    page.removeEventListener('focusin',blocked)
  }
  function blocked(){
    if(!page.hidden&&!page.querySelector('[role="dialog"]'))return false
    clean()
    pause()
    return true
  }
  if(blocked())return
  page.addEventListener('visibilitychange',blocked)
  page.addEventListener('focusin',blocked)
  timer=setTimeout(()=>{
    if(blocked())return
    clean()
    advance()
  },delay)
  return clean
}

export default function Workbench({book}:{book:Book}){
  const first=sampleOf(book.route.id)
  const [sample,choose]=useState(first)
  const [source,edit]=useState(cache.get(first.id)??first.code)
  const [compiled,commit]=useState(source)
  const [tab,select]=useState<Inspection>('ir')
  const [step,seek]=useState(0)
  const [playing,play]=useState(false)
  const [speed,pace]=useState(1)
  const [target,point]=useState<Token>()
  const [fromCode,focusCode]=useState(false)
  const [breaks,mark]=useState<Set<number>>(()=>new Set())
  const [temps,showTemps]=useState(true)
  const [help,explain]=useState(false)
  const [fold,foldEditor]=useState(false)
  const [revision,reset]=useState(0)
  const watch=useRef<HTMLDivElement>(null)
  const result=useMemo(()=>analyze(compiled),[compiled])
  const {run,program,diagnostic}=result
  const stale=compiled!==source
  const events=run?.events
  const count=stale?0:events?.length??0
  const index=stale?0:Math.min(step,count)
  const current=events?.[index-1]
  const error=stale?undefined:diagnostic??current?.failure
  const atEnd=index===count
  const pc=current?.pc??-1
  const command=program?.code[pc]
  const token=stale?undefined:target??error?.at??command?.at
  const memory=useMemo(()=>events?replay(events,index,temps):new Map(),[events,index,temps])
  const stopped=breaks.has(pc)&&!atEnd
  const status=stale?'尚未编译':error?error.stage+'错误':!count?'空程序':atEnd?'运行结束':playing?'运行中':stopped?'已到断点':index?'已暂停':'编译成功'

  function visit(n:number){
    play(false);point(undefined);focusCode(false)
    seek(Math.max(0,Math.min(n,count)))
  }
  function toggle(){
    if(playing){play(false);return}
    if(!count)return
    if(atEnd)seek(0)
    point(undefined);focusCode(false);play(true)
  }
  function toBreak(){
    const n=events?.findIndex((e,i)=>i>=index&&breaks.has(e.pc))??-1
    visit(n<0?count:n+1)
  }
  function changeStop(n:number){
    const next=new Set(breaks)
    if(next.has(n))next.delete(n);else next.add(n)
    mark(next)
  }
  function compile(code:string,change=false){
    if(change||code!==compiled)mark(new Set())
    play(false);point(undefined);focusCode(false);seek(0);commit(code);edit(code)
    reset(n=>n+1)
    if(change)select('ir')
    else if(code===compiled&&!diagnostic)toast.success('编译成功',{description:'已回到执行起点。'})
    foldEditor(false)
  }
  function editCode(code:string){
    play(false);edit(code);cache.set(sample.id,code);point(undefined);focusCode(false)
  }
  function inspect(at:Token){
    play(false);point(at);focusCode(false);foldEditor(false)
  }
  function locate(pos:number){
    if(stale)return
    const hit=result.tokens.find(t=>t.start<=pos&&t.start+t.word.length>pos)
    play(false);point(hit);focusCode(true)
  }
  useEffect(()=>{
    if(!playing||!events)return
    return scheduleInstruction(720/speed,()=>{
      const next=index+1
      seek(next)
      if(next>=count||breaks.has(events[index]?.pc))play(false)
    },()=>play(false))
  },[playing,index,events,breaks,speed,count])
  useEffect(()=>{
    const box=watch.current,item=box?.querySelector<HTMLElement>('.wb-written')
    if(!box||!item)return
    if(item.offsetTop<box.scrollTop||item.offsetTop+item.clientHeight>box.scrollTop+box.clientHeight)box.scrollTop=item.offsetTop-12
  },[index,temps])
  const helpText=stale?'编译后可以检查这次修改。':current?.effects??(count?'从第一条指令开始，逐步观察变量值。':'没有要执行的语句。')

  return <section className="workbench">
    <div className="wb-heading">
      <h1>编译工作台</h1>
      <Button size="sm" variant="ghost" onClick={()=>{play(false);explain(true)}}><CircleHelp/>使用说明</Button>
    </div>
    <div className="wb-window">
      <div className="wb-tools">
        <label className="wb-select">
          <Choice label="切换源程序示例" value={sample.id}
            options={samples.map(s => ({
              value: s.id,
              label: s.id.startsWith('A.') ? s.id+'　'+s.label : s.label,
            }))}
            onChange={id => {
              const next = sampleOf(id)
              choose(next)
              compile(cache.get(next.id) ?? next.code, true)
            }}/>
        </label>
        <Tool label="还原示例源码" disabled={source===sample.code} onClick={()=>{
          const prev=source
          cache.delete(sample.id);compile(sample.code)
          toast('已还原示例',{action:{label:'撤销',onClick:()=>{cache.set(sample.id,prev);if(watch.current?.dataset.sample===sample.id)compile(prev)}}})
        }}><Undo2/></Tool>
        <Button onClick={()=>compile(source)} size="sm" title="Ctrl / ⌘ + Enter" className="wb-build">编译<CornerDownLeft/></Button>
      </div>
      <div className={cn('wb-panels',fold&&'wb-fold')}>
        <div className="wb-source">
          <div className="wb-strip">
            <div className="wb-source-label"><span>源程序</span>{source!==sample.code&&<small>已改动</small>}</div>
            <button className="wb-fold-btn" aria-expanded={!fold} onClick={()=>foldEditor(!fold)}>{fold?'展开':'收起'}<ChevronDown size={14}/></button>
            <span className="wb-key">Ctrl / ⌘ ↵</span>
          </div>
          <SourceEditor value={source} focusAt={token} follow={!fromCode} error={error?.at===token&&!!error} update={editCode} compile={()=>compile(source)} inspect={locate}/>
          <div className="wb-foot">
            <span>{token?'第 '+token.line+' 行，第 '+token.col+' 列':'共 '+source.split('\n').length+' 行'}</span>
            <span>{source.length} / 12000</span>
          </div>
        </div>
        <Inspector key={revision} tab={tab} setTab={select} result={result} token={target??error?.at??(tab==='ir'?undefined:command?.at)} pc={pc} inspect={inspect} toggle={changeStop} marked={breaks} running={playing} stale={stale}/>
      </div>
      <div className={cn('wb-action',!!error&&'wb-issue')}>
        <div className="wb-controls">
          <div className="wb-buttons">
            <Tool label="回到执行起点" disabled={!index&&!playing} onClick={()=>visit(0)}><RotateCcw/></Tool>
            <Tool label="后退一条指令" disabled={!index} onClick={()=>visit(index-1)}><ChevronLeft/></Tool>
            <Tool className="wb-play" label={playing?'暂停执行':atEnd&&count?'重新播放指令':'播放指令'} disabled={!count} onClick={toggle}>{playing?<Pause fill="currentColor"/>:<Play fill="currentColor"/>}</Tool>
            <Tool label="执行下一条指令" disabled={atEnd} onClick={()=>visit(index+1)}><ChevronRight/></Tool>
            <Tool label={breaks.size?'运行至下一断点或结束':'运行到结束'} className="wb-fast" disabled={atEnd} onClick={toBreak}><FastForward/></Tool>
          </div>
          <div className="wb-timeline">
            <input type="range" aria-label="执行进度" value={index} min={0} max={count||1} disabled={!count} onChange={e=>visit(+e.target.value)}/>
            <span>{index} / {count}</span>
          </div>
          <label className="wb-select wb-pace">
            <SpeedChoice label="执行速度" speed={speed} speeds={[0.5, 1, 2, 4, 8]} change={pace}/>
          </label>
        </div>
        <div className="wb-status" role="status" aria-live={playing?'off':'polite'}>
          <strong className={cn(!stale&&!error&&(!index||atEnd)&&'wb-ok')}>
            {error?<TriangleAlert size={16}/>:!stale&&(!index||atEnd)?<Check size={16}/>:playing?<Play size={13} fill="currentColor"/>:null}{status}
          </strong>
          {error?<button onClick={()=>inspect(error.at)}>第 {error.at.line} 行，第 {error.at.col} 列　{error.detail}</button>:
          <span>{command&&<code>{command.text}　</code>}{helpText}</span>}
        </div>
      </div>
      <div className="wb-values">
        <div className="wb-var-title"><h2>变量值</h2>
          <label><input type="checkbox" checked={temps} onChange={e=>showTemps(e.target.checked)}/>显示临时变量</label>
        </div>
        <div className="wb-watch" ref={watch} data-sample={sample.id}>
          {!memory.size&&<p>{stale?'等待编译':index&&run?.error&&atEnd?'出错前没有写入变量。':'变量在首次赋值后出现。'}</p>}
          {[...memory].map(([key,value])=><div className={cn('wb-var',current?.write?.key===key&&'wb-written',current?.read.includes(key)&&'wb-read')} key={key}>
            <code>{key}</code>
            <span><AnimatePresence initial={false} mode="popLayout"><motion.b key={String(value)} initial={book.reduced?false:{y:7,opacity:0}} animate={{y:0,opacity:1}} exit={{y:book.reduced?0:-7,opacity:0}} transition={{duration:book.reduced?0:.16}}>{String(value)}</motion.b></AnimatePresence></span>
          </div>)}
        </div>
      </div>
    </div>
    <div className="wb-notes">
      <p>程序在浏览器内编译和执行。点击指令序号设置断点，拖动进度条可回看每次赋值。</p>
      <Button variant="ghost" onClick={()=>go('learn',sample.id.startsWith('A.')?sample.id:'A.1','concept')}>回到附录 A<ArrowRight/></Button>
    </div>
    {help&&<Help close={()=>explain(false)}/>}
  </section>
}
