import { useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { ArrowDown, ArrowRight, ChevronRight } from 'lucide-react'
import { expressionView, grouped, ops, post, priority, valueRoute, type compileExpression, type Expr, type Transfer, type TreeTrace } from '@/lab/front/expression'
import type { VisualProps } from './types'
import { useBoardWidth } from './useBoardWidth'
import './Pipeline.css'

type Compilation = ReturnType<typeof compileExpression>
type Point = {x:number; y:number}
type Box = Point & {w:number}
type Canvas = VisualProps & {width:number; duration:number}
const ease = [0.22,0.72,0.20,1] as const
const num = (n:number) => String(n).padStart(2,'0')
const isName = (s:string) => /^[a-zA-Z_]/.test(s)
const numeric = (s:string) => /^\d/.test(s)
const keyOf = (pos:number) => 'token-'+pos
const center = (b:Box) => ({left:b.x-b.w/2,top:b.y,width:b.w})

// A shared coordinate system keeps labels in CSS pixels, including in the narrow
// reading pane. Tokens wrap at lexical boundaries and never scale down as text.
function arrange(widths:number[], width:number, gap:number, line:number, align:'left'|'center'='center') {
  const boxes:Box[]=[]
  let y=0, x=0, first=0
  function finish() {
    if (align==='center') for(let i=first;i<boxes.length;i++) boxes[i].x+=(width-x)/2
  }
  for (const w of widths) {
    if (x && x+w+gap>width) {
      finish()
      x=0
      y+=line
      first=boxes.length
    }
    if (x) x+=gap
    boxes.push({x:x+w/2,y,w})
    x+=w
  }
  finish()
  return {boxes,height:y+line,wrapped:y>0}
}

function path(a:Point,b:Point) {
  const dy=(b.y-a.y)*.53
  return 'M '+a.x+' '+a.y+' C '+a.x+' '+(a.y+dy)+' '+b.x+' '+(b.y-dy)+' '+b.x+' '+b.y
}

function Wire({from,to,hot=false,delay=0,duration,pulse}:{
  from:Point; to:Point; hot?:boolean; delay?:number; duration:number; pulse:string
}) {
  const d=path(from,to)
  return <>
    <motion.path className="cxp-wire" initial={false} animate={{d}}/>
    {hot&&<motion.path key={pulse} className="cxp-wire is-lit" d={d}
      initial={duration?{pathLength:0}:false} animate={{pathLength:1}}
      transition={{duration:duration*.77,delay,ease}}/>}
  </>
}

type Slot = Box & {lane:'input'|'stack'|'output'|'gone'}
function routing(width:number,view:Transfer,final:Transfer) {
  const {tokens,at,stacked,emitted,calls}=view
  const rail=width>=525
  const narrow=width<390
  const size=narrow?30:width<595?35:39
  const gap=narrow?5:width<595?6:9
  const cell=(t:string)=>Math.max(size,t.length*(narrow?8.55:9.65)+14)
  const inputWidths=[...tokens,'$'].map(cell)
  // In the infix exercise a scrollbar can move just the closing parenthesis
  // to another row. Spend spare space on gaps only after fitting the tokens.
  const inputWidth=inputWidths.reduce((sum,w)=>sum+w,0)
  const inset=!calls&&narrow?Math.min(6,Math.max(2,Math.floor((width-inputWidth)/2))):6
  const left=rail?99:inset
  const usable=width-left-(!calls&&narrow?inset:8)
  const spare=usable-inputWidth
  const inputGap=!calls&&narrow&&spare>=0?Math.min(gap,Math.floor(spare/tokens.length)):gap
  const queue=arrange(inputWidths,usable,inputGap,44,'left')
  const output=arrange(final.emitted.map(pos=>cell(tokens[pos])),usable,gap,44,'left')
  const stack=arrange(calls?calls.map(c=>c.pending===undefined?size:2*size+4):stacked.map(()=>size),usable,gap,44,'left')
  const pad=rail?16:35
  const lanes=[queue,stack,output].map((rack,i,all)=>{
    const y=all.slice(0,i).reduce((total,s)=>total+s.height+pad+16,0)
    return {y,h:rack.height+pad+5,boxes:rack.boxes.map(b=>({...b,x:b.x+left,y:y+pad+b.y}))}
  })
  const slots:Slot[]=lanes[0].boxes.map((b,i)=>({...b,lane:i>=at?'input':'gone'}))
  stacked.forEach((pos,i)=>{slots[pos]={...lanes[1].boxes[i],lane:'stack'}})
  calls?.forEach((c,i)=>{
    if(c.pending===undefined) return
    const b=lanes[1].boxes[i]
    slots[c.pending]={lane:'stack',x:b.x+(b.w-size)/2-1,y:b.y,w:size}
  })
  emitted.forEach((pos,i)=>{slots[pos]={...lanes[2].boxes[i],lane:'output'}})
  return {lanes,slots,size,left,height:lanes[2].y+lanes[2].h,rail}
}

function Decision({p,view,wide}:{p:Canvas;view:Transfer;wide:boolean}) {
  const {calls,stacked,at,tokens}=view
  const top=calls?calls.at(-1)?.name:tokens[stacked.at(-1)??-1]
  const look=tokens[at]??'$'
  const compare=!calls&&top&&ops.includes(top)&&ops.includes(look)
  const relation=compare?(priority(top!)>priority(look)?'>':priority(top!)===priority(look)?'=':'<'):''
  const next=p.frames[p.index+1]
  const inputs=[{label:calls?'当前过程':'栈顶',word:top??'∅'},{label:'向前看',word:look}]
  return <div className={'cxp-decision'+(wide?'':' is-small')}>
    <div className="cxp-compare">
      {inputs.map(({label,word})=><div key={label}>
        <small>{label}</small>
        <motion.code key={word} initial={p.reduced?false:{y:-8,opacity:0}} animate={{y:0,opacity:1}}>
          {word}
        </motion.code>
      </div>)}
      {relation&&<span title="栈顶优先级与新运算符的优先级">{priority(top!)} {relation} {priority(look)}</span>}
    </div>
    {wide?<svg viewBox="0 0 180 46" width="100%" height="46" preserveAspectRatio="none" aria-hidden>
      {[45,135].map(x=><Wire key={x} from={{x,y:1}} to={{x:90,y:40}} hot={!!next} duration={p.duration} pulse={String(p.index)}/>)}
      <circle className="cxp-port is-lit" cx="90" cy="40" r="3"/>
    </svg>:<ArrowRight size={13}/>}
    <div className="cxp-outcome">
      <small>{!next?'翻译完成':relation?'比较优先级':'下一动作'}</small>
      <motion.b key={p.index} initial={p.reduced?false:{opacity:0,y:-8}} animate={{opacity:1,y:0}}
        transition={{delay:p.duration*.35,duration:p.duration*.5}}>
        {next?.title??('共输出 '+view.emitted.length+' 项')}
      </motion.b>
    </div>
  </div>
}
function Transfers({view,p}:{view:Transfer;p:Canvas}) {
  const {frames,index,previous,reduced,jump}=p
  const lastWidth=useRef(p.width)
  const resizing=p.id==='2.1'&&lastWidth.current!==p.width
  useLayoutEffect(()=>{lastWidth.current=p.width},[p.width])
  // Reflow is not a parser step. Only animate the actual token transfers.
  const duration=resizing?0:p.duration
  const wide=p.width>=735
  const width=wide?p.width-Math.min(255,Math.round(p.width*.26)):p.width
  const history=frames.map(f=>expressionView(f.fig) as Transfer)
  const {at,tokens,emitted,stacked,calls}=view
  const final=history.at(-1)!
  const current=routing(width,view,final)
  const last=history[previous]??view
  const before=routing(width,last,final)
  const {slots,lanes,height,left,rail}=current
  const reading=slots[at]
  const source=[...tokens,'$']
  const lastOp=stacked.at(-1)??calls?.at(-1)?.pending
  const lastOut=emitted.at(-1)
  const terminal=index===frames.length-1
  const labels=['中缀输入',calls?'调用栈':'运算符栈','后缀输出']
  const notes=[at+' / '+tokens.length,'栈顶在右',emitted.length+' / '+final.emitted.length]
  const entry=(pos:number)=>{
    const found=history.findIndex(s=>s.at>pos)
    return found===-1?frames.length-1:found
  }
  const emittedAt=(pos:number)=>history.findIndex(s=>s.emitted.includes(pos))
  const stepFor=(pos:number)=>slots[pos].lane==='output'?emittedAt(pos):entry(pos)
  // Draw the specific route taken by this occurrence. At the initial position,
  // preview the first actionable move, even if a parser must first enter T.
  const moved=slots.findIndex((s,pos)=>s.lane!=='gone'&&s.lane!==before.slots[pos]?.lane)
  const preview=index===0&&moved<0?history.find(s=>s.at>0):undefined
  const from=preview?slots[0]:before.slots[moved]
  const to=preview?routing(width,preview,final).slots[0]:slots[moved]
  const draw=from&&to&&from.lane!=='gone'&&to.lane!=='gone'&&from.y!==to.y
  const reverse=draw&&from.y>to.y
  const travel=draw?path({x:from.x,y:from.y+(reverse?0:34)},{x:to.x,y:to.y+(reverse?34:0)}):''
  return <div className={'cxp-sorter'+(wide?'':' is-small')}>
  <div className="cxp-transfer" role="group" aria-label={calls?'递归下降翻译过程':'中缀转后缀过程'} style={{height,width}}>
    {lanes.map(({y,h},i)=><div key={labels[i]} className={'cxp-lane cxp-lane-'+i+(rail?'':' is-small')}
      style={{top:y,height:h}}>
      <span><span>{labels[i]}</span><small>{notes[i]}</small></span>
    </div>)}
    {draw&&<svg aria-hidden className="cxp-wires" width={width} height={height}>
      <motion.path key={'travel-'+previous+'-'+index} d={travel} className={'cxp-route'+(preview?' is-preview':'')}
        initial={reduced?false:{pathLength:0}} animate={{pathLength:1}} transition={{duration,ease}}/>
    </svg>}
    {lanes[0].boxes.map((b,pos)=>pos<at?<button type="button" key={pos} className="cxp-ghost"
      style={center(b)} title={'回到读取 '+tokens[pos]+' 的步骤'} onClick={()=>jump(entry(pos))}>{tokens[pos]}</button>:null)}
    {lanes[2].boxes.map((b,i)=>i>=emitted.length?<button type="button" key={i} className="cxp-socket" style={center(b)}
      title={'跳至输出第 '+(i+1)+' 个单元'} aria-label={'跳至输出第 '+(i+1)+' 个单元'}
      onClick={()=>jump(emittedAt(final.emitted[i]))}>{num(i+1)}</button>:null)}
    {!lanes[1].boxes.length&&<div className="cxp-vacant" style={{left,top:lanes[1].y+(rail?16:35)}}>
      <b>∅</b>{terminal?(calls?'调用已返回':'栈已清空'):calls?'等待调用':'等待压栈'}
    </div>}
    <AnimatePresence initial={false}>
      {calls?.map((c,i)=>{
        const b=lanes[1].boxes[i]
        return <motion.button key={c.id} className={'cxp-call'+(i===calls.length-1?' is-top':'')+(c.pending!==undefined?' has-op':'')}
          type="button" title={c.name+(c.pending!==undefined?' 暂存 '+tokens[c.pending]:' 调用')}
          onClick={()=>jump(history.findIndex(s=>s.calls?.some(k=>k.id===c.id)))}
          initial={reduced?false:{x:b.x-b.w/2,y:b.y-19,opacity:0,width:b.w}}
          animate={{x:b.x-b.w/2,y:b.y,opacity:1,width:b.w}} exit={reduced?undefined:{y:b.y+18,opacity:0}}>
          {c.name}
        </motion.button>
      })}
    </AnimatePresence>
    {source.map((t,pos)=>{
      const q=slots[pos], gone=q.lane==='gone'
      const readingNow=pos===at&&!terminal
      const top=pos===lastOp
      const end=pos===lastOut
      const title=q.lane==='output'?'定位输出 ':q.lane==='stack'?'定位暂存 ':'定位读取 '
      const point={x:q.x-q.w/2,y:q.y}
      const dest=gone?{x:point.x,y:point.y+12}:point
      return <motion.button key={pos} type="button" title={title+t} aria-hidden={gone}
        disabled={gone} tabIndex={gone?-1:0} onClick={()=>jump(stepFor(pos))}
        className={['cxp-packet','in-'+q.lane,readingNow?'is-next':'',top?'is-top':'',end?'is-latest':'',terminal?'is-final':''].join(' ')}
        style={{zIndex:pos===moved?5:gone?0:2,pointerEvents:gone?'none':undefined}}
        initial={false} animate={{...dest,width:q.w,opacity:gone?0:1,scale:gone?.55:1}}
        transition={{duration:duration*(gone?.52:1),ease,
          ...(pos===moved&&draw?{x:{duration,ease:[.53,0,.47,1] as const},y:{duration,ease:'linear' as const}}:{})}}>
        {q.lane==='input'&&q.y>lanes[0].boxes[0].y?<span className="cxp-wrap-label">{t}</span>:t}
      </motion.button>
    })}
    {!terminal&&<motion.i aria-hidden className="cxp-head" initial={false} animate={{x:reading.x-4,y:reading.y-10}}/>}
  </div>
  <Decision p={p} view={view} wide={wide}/>
  </div>
}

function Studio(props:VisualProps) {
  const {ref,width}=useBoardWidth(740)
  const [details,setDetails]=useState(false)
  const [selected,setSelected]=useState<number>()
  const group=useId()
  const view=expressionView(props.fig)
  if(!view) return props.fallback
  if(!width) return <div ref={ref} className="cxp"/>
  const duration=props.reduced?0:.62/Math.max(.5,props.speed)
  const p={...props,width,duration}
  const foot=(props.fig.kind==='trace'||props.fig.kind==='graph')&&props.fig.footer
  const detail=()=>{props.pause();setDetails(v=>!v)}
  return <div ref={ref} className="cxp" data-reduced={props.reduced}>
    <MotionConfig reducedMotion={props.reduced?'always':'never'} transition={{duration,ease}}>
      <LayoutGroup id={group}>
        {details?props.fallback:view.kind==='compilation'?<Compiler data={view} p={p} selected={selected} setSelected={setSelected}/>:
          view.kind==='evaluation'?<Evaluation view={view} p={p}/>:<Transfers view={view} p={p}/>}
      </LayoutGroup>
    </MotionConfig>
    <div className="cxp-footer">
      <span>{!details&&foot}</span>
      <button type="button" title={details?'返回互动画面':'展开这一步的原始数据'} onClick={detail} aria-pressed={details}>
        {details?'返回图解':'查看数据'}
      </button>
    </div>
  </div>
}

export default function Pipeline(props:VisualProps) {
  if(!['1.2','2.1','2.2','2.3','2.5','2.8'].includes(props.id)) return props.fallback
  return <Studio key={props.id+'|'+props.values.mode+'|'+props.values.source} {...props}/>
}


// A drag across the phases or source is a direct seek. Native buttons retain
// keyboard activation, and vertical touch gestures remain available to scroll.
function useScrub(choose:(pos:number)=>void) {
  const gesture=useRef<{id:number;pos:number;start:number;dragging:boolean}|null>(null)
  function pick(e:PointerEvent<HTMLDivElement>){
    const target=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-pick]')
    if(!target||e.button!==0||!e.isPrimary) return
    gesture.current={id:e.pointerId,pos:Number(target.dataset.pick),start:e.clientX,dragging:false}
  }
  function scrub(e:PointerEvent<HTMLDivElement>){
    const g=gesture.current
    if(!g||g.id!==e.pointerId||!e.buttons) return
    if(!g.dragging&&Math.abs(e.clientX-g.start)<5) return
    if(!g.dragging){
      g.dragging=true
      e.currentTarget.setPointerCapture(g.id)
    }
    const choices=e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-pick]')
    let closest=Infinity, value=g.pos
    choices.forEach(el=>{
      const box=el.getBoundingClientRect()
      const distance=Math.hypot(e.clientX-box.left-box.width/2,(e.clientY-box.top-box.height/2)*2)
      if(distance<closest){closest=distance;value=Number(el.dataset.pick)}
    })
    if(g.pos!==value){g.pos=value;choose(value)}
  }
  function stop(){gesture.current=null}
  return {onPointerDown:pick,onPointerMove:scrub,onPointerUp:stop,onPointerCancel:stop}
}

const phaseNames=['词法','语法','语义','中间码','优化','目标码']
function Phases({index,jump,frames,duration}:Canvas) {
  const scrub=useScrub(jump)
  return <div className="cxp-phases" role="group" aria-label="编译阶段" data-pan="" {...scrub}>
    <motion.i aria-hidden initial={false} animate={{x:index*100+'%'}} transition={{duration:duration*.62,ease}}/>
    {phaseNames.map((label,i)=>
      <button key={label} type="button" title={frames[i].title} data-pick={i}
        aria-label={'跳转至'+frames[i].title} aria-current={index===i?'step':undefined} onClick={()=>jump(i)}>
        <span>{num(i+1)}</span>{label}
      </button>)}
  </div>
}

type Word={pos:number; text:string; name:string; tone:string; offset:number; gap:number}
function wordsOf(data:Compilation|TreeTrace,source:string) {
  const compile=data.kind==='compilation'
  const all=compile?[data.target,'=',...data.tokens,...(/;\s*$/.test(source)?[';']:[])]:data.tokens
  const kind:Record<string,string>={'+':'加法','-':'减法','*':'乘法','/':'除法','=':'赋值','(':'左括号',')':'右括号',';':'分号'}
  let cursor=0
  return all.map((text,i):Word=>{
    const offset=Math.max(cursor,source.indexOf(text,cursor)),gap=offset-cursor
    cursor=offset+text.length
    return {pos:i-(compile?2:0),text,offset,gap,
      name:numeric(text)?'整数':isName(text)?(compile?'id'+(data.names.indexOf(text)+1):'名字'):kind[text],
      tone:numeric(text)?'number':isName(text)?'name':'() ;'.includes(text)?'punct':'operator'}
  })
}

function columns(w:Word){
  return w.text.length===1?'第 '+(w.offset+1)+' 列':'第 '+(w.offset+1)+'–'+(w.offset+w.text.length)+' 列'
}
function sourceLine(words:Word[],width:number){
  const unit=width<460?9.7:11.3
  const widths=words.map((w,i)=>{
    const gap=Math.min(i?w.gap:0,3)+Math.min(words[i+1]?.gap??0,3)
    return Math.max(width<290?24:28,unit*(w.text.length+gap*.5)+4)
  })
  const usable=width-8,gap=width<460?1:2
  const strip=arrange(widths,usable,gap,34)
  if(!strip.wrapped)return strip
  // Balance wrapped expressions without changing the token hit areas. Prefer
  // keeping an opening parenthesis with its operand and closing marks with it.
  const n=words.length,score=new Array<number>(n+1).fill(Infinity),next:number[]=[]
  score[n]=0
  for(let i=n-1;i>=0;i--){
    let used=0
    for(let j=i;j<n;j++){
      used+=widths[j]+(j>i?gap:0)
      if(used>usable&&j>i)break
      const poorBreak=words[j].text==='('||[')', ';'].includes(words[j+1]?.text)
      const cost=(usable-used)**2+score[j+1]+(poorBreak?usable**2:0)
      if(cost<score[i]){score[i]=cost;next[i]=j+1}
    }
  }
  const boxes:Box[]=[]
  let y=0
  for(let i=0;i<n;i=next[i]){
    const line=arrange(widths.slice(i,next[i]),usable,gap,34)
    boxes.push(...line.boxes.map(b=>({...b,y:b.y+y})))
    y+=line.height
  }
  return {boxes,height:y,wrapped:true}
}

function lexicalLine(words:Word[],width:number) {
  const gap=width<480?3:6, usable=width-16
  const lengths=words.map(w=>Math.max(41,w.text.length*10+9))
  const slack=usable-lengths.reduce((sum,n)=>sum+n,0)-(words.length-1)*gap
  if(slack>=0){
    const pad=Math.min(31,Math.floor(slack/words.length))
    return arrange(lengths.map(w=>w+pad),usable,gap,67)
  }
  // Spread the words over balanced lines so one bracket can't be stranded.
  const fit=Math.max(1,Math.floor((usable+gap)/(Math.max(...lengths)+gap)))
  const columns=Math.ceil(words.length/Math.ceil(words.length/fit))
  const cell=Math.floor((usable+gap)/columns)-gap
  return arrange(words.map(()=>cell),usable,gap,71)
}

// On small screens only the selected lexeme gets a leader. A wrapped
// destination is reached through the side gutter, never through the text.
function wrappedLeader(a:Point,b:Point,width:number) {
  if(b.y===0)return path({x:a.x+4,y:1},{x:b.x+8,y:24})
  const x=a.x+4, y=b.y+24, dest=b.x+8
  const edge=x+dest<width?2:width-2
  const dir=edge===2?1:-1
  return 'M '+x+' 1 q 0 8 '+(-8*dir)+' 8 H '+(edge+6*dir)+
    ' q '+(-6*dir)+' 0 '+(-6*dir)+' 6 V '+(y-12)+
    ' q 0 6 '+(6*dir)+' 6 H '+(dest-6*dir)+' q '+(6*dir)+' 0 '+(6*dir)+' 6'
}

function Ribbon({words,selected,choose,width,compile,duration}:{
  words:Word[]; selected:number; choose:(pos:number)=>void; width:number; compile?:Compilation; duration:number
}) {
  const strip=sourceLine(words,width)
  const active=strip.boxes[words.findIndex(w=>w.pos===selected)]
  const scrub=useScrub(choose)
  const action=compile?'追踪':'定位'
  return <div className="cxp-source" style={{height:strip.height+2}} role="group" data-pan="" {...scrub}
    aria-label={compile?'点按或滑动以追踪词法单元':'选择要定位的子式'}>
    {active&&<motion.i className="cxp-underline" aria-hidden initial={false}
      animate={{x:active.x-active.w/2+6,y:active.y+32,width:active.w-4}} transition={{duration:duration*.28,ease}}/>}
    {words.map((w,i)=>
      <button type="button" key={w.pos} data-pick={w.pos} data-tone={w.tone}
        style={center({...strip.boxes[i],x:strip.boxes[i].x+4})} className={selected===w.pos?'is-tracked':''}
        title={action+' '+w.text+' · '+w.name+' · '+columns(w)} aria-label={action+columns(w)+'的 '+w.text}
        aria-pressed={w.pos===selected} onClick={()=>choose(w.pos)}>{w.text}</button>)}
  </div>
}

function Lexical({data,words,choose,selected,p}:{
  data:Compilation;words:Word[];choose:(pos:number)=>void;selected:number;p:Canvas
}) {
  const {duration,width,reduced}=p
  const inputs=sourceLine(words,width)
  const chips=lexicalLine(words,width)
  const routes=!chips.wrapped&&!inputs.wrapped
  const rise=routes?56:24
  const unit=duration/.62
  const integers=words.filter(w=>numeric(w.text))
  const active=words.find(w=>w.pos===selected)
  const scrub=useScrub(choose)
  function next(name:string) {
    const matches=words.filter(w=>w.text===name)
    choose(matches[(matches.findIndex(w=>w.pos===selected)+1)%matches.length].pos)
  }
  return <div className="cxp-lexical">
    <div className="cxp-lex-grid" style={{height:rise+chips.height}} role="group" aria-label="词素与类别" data-pan="" {...scrub}>
      <svg aria-hidden className="cxp-wires" width="100%" height={rise+chips.height}>
        {words.map(({pos},i)=>{
          const a=inputs.boxes[i],b=chips.boxes[i]
          const from={x:a.x+4,y:1},to={x:b.x+8,y:rise+b.y}
          if(!routes){
            if(pos!==selected)return null
            return <g key={pos}>
              {a.y===inputs.height-34&&<motion.path className="cxp-wire is-lit"
                d={wrappedLeader(a,b,width)} initial={reduced?false:{pathLength:0}} animate={{pathLength:1}}
                transition={{duration:duration*.72,ease}}/>}
              <path className="cxp-tick is-lit" d={'M '+(to.x-5)+' '+to.y+' h 10'}/>
            </g>
          }
          return <g key={pos}>
            <Wire from={from} to={to} hot={pos===selected} duration={duration} pulse={String(selected)}/>
            <path className={'cxp-tick'+(pos===selected?' is-lit':'')} d={'M '+(to.x-4)+' '+rise+' h 8'}/>
          </g>
        })}
      </svg>
      {words.map(({text,pos,name,tone},i)=>{
        const a=inputs.boxes[i], b=chips.boxes[i], delay=i*unit*Math.min(.039,.42/words.length)
        const shared=tone==='name'&&text===active?.text
        return <motion.button key={pos} type="button" data-pick={pos}
          className={'cxp-lexeme'+(pos===selected?' is-tracked':shared?' is-related':'')}
          layoutId={reduced?undefined:keyOf(pos)} layout={!reduced&&'position'} data-tone={tone}
          style={center({...b,x:b.x+8,y:b.y+rise})}
          title={columns(words[i])+' · '+name} aria-pressed={pos===selected} onClick={()=>choose(pos)}>
          <b>{Array.from(text).map((char,j)=><motion.span key={j}
            initial={reduced?false:{x:a.x-b.x-4,y:a.y-b.y-inputs.height-rise,opacity:.12}}
            animate={{x:0,y:0,opacity:1}} transition={{duration:.51*unit,delay:delay+j*.022*unit,ease}}>{char}</motion.span>)}</b>
          <motion.small initial={reduced?false:{y:-5,opacity:0}} animate={{y:0,opacity:1}}
            transition={{duration:.22*unit,delay:delay+.28*unit}}>{name}</motion.small>
        </motion.button>
      })}
    </div>
    <div className="cxp-symbols">
      <div><span>符号表</span>
        {data.names.map((n,i)=><button type="button" key={n} title={'定位 '+n+' 的下一次出现'}
          className={active?.text===n?'is-tracked':''} onClick={()=>next(n)}>
          <b>id{i+1}</b><span>↦</span>{n}
        </button>)}
      </div>
      {integers.length>0&&<div><span>整数</span>{integers.map(w=>
        <button type="button" className={w.pos===selected?'is-tracked':''} key={w.pos}
          title={columns(w)+' · 整数常量 '+w.text} onClick={()=>choose(w.pos)}>{Number(w.text)}</button>)}</div>}
    </div>
  </div>
}

// Conversion nodes live on the edge where the type changes. Their identity is
// independent from the arithmetic operation that produced the integer.
type Branch={
  id:string; pos:number; label:string; note?:string; prim:'op'|'value'|'cast'|'fold'
  children:Branch[]; source:number[]; done?:boolean
}
function asTree(node:Expr,view:Compilation|TreeTrace,index:number):Branch {
  const {pos,op}=node
  const branch:Branch={id:keyOf(pos),pos,label:op,prim:node.children.length?'op':'value',source:[pos],children:[]}
  if(view.kind==='compilation'){
    const block=index<4?view.raw:view.result
    const site=block.sites[pos]
    const temp=(s:string)=>index===5?s.replace(/^%/,'R'):s
    if(index>=4&&(site.origins.length>1||numeric(op)&&site.type==='real')) {
      return {...branch,label:site.name,source:site.origins,prim:'fold'}
    }
    branch.children=node.children.map(n=>asTree(n,view,index))
    if(index===2) branch.note=site.type
    else if(index>2&&branch.children.length) branch.note=temp(site.name)
    const cast=index>=2&&block.code.find(line=>line.pos===pos&&line.op==='i2r')
    if(cast) return {pos,id:'cast-'+pos,label:'i2r',note:index===2?'real':temp(cast.result),
      prim:'cast',children:[branch],source:[pos]}
  }else{
    branch.children=node.children.map(n=>asTree(n,view,index))
    branch.done=view.values[pos]!==undefined
    if(branch.done&&branch.children.length) branch.note=view.values[pos]
  }
  return branch
}

// Allocate disjoint horizontal intervals to sibling subtrees, then center each
// operator above its actual operands. This also works for the unary i2r nodes.
type Knot = Point & {node:Branch; w:number; children:Knot[]; hot:boolean; feed:boolean}
function plant(root:Branch,room:number,focus:number,compile:boolean,duplicate?:number) {
  let leaves=0, depth=0, notes=false
  function count(n:Branch,d:number){
    if(!n.children.length) leaves++
    if(n.note) notes=true
    depth=Math.max(depth,d)
    n.children.forEach(c=>count(c,d+1))
  }
  count(root,0)
  const tight=room<410||leaves>=5
  const nodeWidth=(n:Branch)=>Math.max(n.prim==='op'?36:42,n.label.length*9.6+18)
  const extent=(n:Branch)=>Math.max(nodeWidth(n),n.note?Math.min(tight?6:9,n.note.length)*7.8+14:0)
  const full=(n:Branch,gap:number):number=>Math.max(extent(n),n.children.reduce((v,c)=>v+full(c,gap),0)+Math.max(0,n.children.length-1)*gap)
  const gap=Math.min(115,Math.max(10,(room-full(root,0)-26)/Math.max(1,leaves)))
  const width=Math.max(room,full(root,gap)+18)
  const stride=notes?(depth>3?58:65):(depth>3?51:61)
  const content=depth*stride+(notes?66:51)
  const height=Math.max(172,content)
  const knots:Knot[]=[]
  function locate(n:Branch,left:number,d:number,feed=false):Knot{
    const hot=n.source.includes(focus)
    const w=full(n,gap)
    const kids=n.children.reduce((v,c)=>v+full(c,gap),0)+Math.max(0,n.children.length-1)*gap
    let cursor=left+(w-kids)/2
    const children=n.children.map(c=>{
      const child=locate(c,cursor,d+1,hot&&!compile)
      cursor+=full(c,gap)+gap
      return child
    })
    const x=children.length?(children[0].x+children.at(-1)!.x)/2:left+w/2
    const y=25+(height-content)/2+d*stride
    const k={x,y,w:nodeWidth(n),node:n,children,hot,feed:feed||n.pos===duplicate}
    knots.push(k)
    return k
  }
  const top=locate(root,(width-full(root,gap))/2,0)
  const trail=new Set<string>()
  function mark(k:Knot):boolean{
    const lit=k.children.map(mark).some(Boolean)||k.hot
    if(lit) trail.add(k.node.id)
    return lit
  }
  mark(top)
  return {knots,width,height,trail,tight}
}

function WorkTree({root,focus,choose,room,compile,p,duplicate}:{
  root:Branch; focus:number; choose:(pos:number)=>void; room:number; compile:boolean; p:Canvas; duplicate?:number
}) {
  const {index,duration,reduced}=p
  const {knots,width,height,trail,tight}=plant(root,room,focus,compile,duplicate)
  const region=useRef<HTMLDivElement>(null)
  const current=knots.find(k=>k.hot)
  const old=knots.find(k=>k.node.pos===duplicate)
  useLayoutEffect(()=>{
    const box=region.current
    if(box&&current&&box.scrollWidth>box.clientWidth+1){
      const low=current.x-current.w/2-10, high=current.x+current.w/2+10
      if(low<box.scrollLeft||high>box.scrollLeft+box.clientWidth)
        box.scrollLeft=Math.max(0,current.x-box.clientWidth/2)
    }
  },[current?.x,current?.w,width,room])
  return <div data-pan="" className="cxp-tree-scroll" ref={region} style={{overflow:width<=room?'visible':undefined}}>
    <div className="cxp-tree" style={{width,height}} role="group" aria-label="表达式树">
      <svg aria-hidden className="cxp-wires" width={width} height={height}>
        {knots.map(k=>k.children.map(c=>{
          const hot=compile?trail.has(c.node.id):k.hot
          return <g key={k.node.id+'-'+c.node.id} className={c.node.done?'is-evaluated':''}>
            <Wire from={{x:c.x,y:c.y-13}} to={{x:k.x,y:k.y+11}} hot={hot} duration={duration}
              delay={compile?(height-c.y)/height*duration*.55:0} pulse={index+'-'+focus}/>
          </g>
        }))}
        {current&&old&&<motion.path className="cxp-alias" d={'M '+old.x+' '+old.y+' Q '+(old.x+current.x)/2+' '+(Math.min(old.y,current.y)-39)+' '+current.x+' '+current.y}
          initial={reduced?false:{pathLength:0}} animate={{pathLength:1}}/>}
      </svg>
      <AnimatePresence initial={false} custom={knots}>
        {knots.map(k=>{
          const {node:n,hot,feed}=k
          const copy=n.note&&n.note.length>(tight?6:9)?n.note.slice(0,tight?5:8)+'…':n.note
          const title=n.label+(n.note?' → '+n.note:'')
          return <motion.button type="button" key={n.id} data-kind={n.prim} data-link={current===k?index:undefined}
            aria-label={(compile?'追踪 ':'定位 ')+title} title={title} aria-pressed={hot}
            className={['cxp-node',n.done?'is-ready':'',hot?'is-tracked':'',feed?'is-feeding':''].join(' ')}
            style={{left:k.x-k.w/2,top:k.y-18,width:k.w}} onClick={()=>choose(n.pos)}
            layout={!reduced&&'position'} layoutId={reduced?undefined:n.id}
            initial={reduced?false:{scale:.97,opacity:0}} animate={{scale:1,opacity:1}}
            exit={reduced?undefined:'collapse'}
            variants={{collapse:(next:Knot[])=>{
              const target=next?.find(o=>o.node.prim==='fold'&&o.node.source.includes(n.pos))
              return {opacity:0,scale:.5,x:target?target.x-k.x:0,y:target?target.y-k.y:-15,transition:{duration:duration*.68,ease}}
            }}}>
            <span>{n.label}</span>
            {n.note&&<motion.small key={n.note} initial={reduced?false:{y:9,opacity:0}}
              animate={{y:0,opacity:1}} transition={{duration:duration*.48,delay:duration*.28}}>{copy}</motion.small>}
          </motion.button>
        })}
      </AnimatePresence>
    </div>
  </div>
}

function parentOf(tree:Expr,pos:number):Expr|undefined {
  return post(tree).find(n=>n.children.some(c=>c.pos===pos))
}
function relevant(data:Compilation|TreeTrace,pos:number) {
  // Parentheses select their interior subtree. Delimiters never become new
  // nodes. Selecting the assignment target instead follows the final result.
  const token=data.tokens[pos]
  if(token==='('||token===')'){
    const dir=token==='('?1:-1
    let end=pos,depth=1
    while(depth&&end>=-1&&end<=data.tokens.length){
      end+=dir
      if(data.tokens[end]===token) depth++
      else if('()'.includes(data.tokens[end])) depth--
    }
    return post(data.tree).filter(n=>n.pos>Math.min(end,pos)&&n.pos<Math.max(end,pos)).at(-1)??data.tree
  }
  return post(data.tree).find(n=>n.pos===pos)??data.tree
}

// Give every printable field a stable role. In the target instruction the
// opcode precedes the result, but the two operands keep their original slots.
type Field='op'|'left'|'right'|'out'|'assign'
type CodeRow={
  id:string; text:string; focus:boolean; pos:number; mark?:Field
  slots?:Partial<Record<Field,number>>; ir?:string
}
const splitCode=(s:string)=>s.split(/(\[[a-zA-Z_]\w*\]|#-?\d+(?:\.\d+)?|%\d+|[a-zA-Z_]\w*|-?\d+(?:\.\d+)?|[+*/=-])/)
function orderOf(row:CodeRow,target:boolean):Field[] {
  if(target) return ['op','out','left','right']
  if(row.id==='write') return ['out','op','left']
  return row.id.startsWith('conversion')?['out','assign','op','left']:['out','assign','left','op','right']
}

function CodeFields({row,p,choose,source=false}:{row:CodeRow;p:Canvas;choose:(pos:number)=>void;source?:boolean}){
  const target=!!row.ir&&!source
  const fields=orderOf(row,target)
  const parts=splitCode(source?row.ir!:row.text)
  return <>{parts.map((piece,i)=>{
    if(i%2===0) return piece
    const role=fields[(i-1)/2]
    const pos=row.slots?.[role]??row.pos
    const marked=role===row.mark
    const produced=!!row.mark&&role==='out'
    if(source) return marked?<mark key={role}>{piece}</mark>:<span key={role} className={produced?'is-result':undefined}>{piece}</span>
    const key=row.focus&&marked?'carrier-'+pos:row.id+'-'+role
    return <motion.button type="button" key={role}
      data-field={role} className={marked?'is-marked':produced?'is-result':''}
      onClick={()=>choose(pos)} title={'追踪 '+piece+' 的来源'} aria-label={'在 '+row.text+' 中追踪 '+piece}
      layout={p.reduced?false:'position'} layoutId={p.reduced?undefined:'field-'+key}
      transition={{layout:{duration:p.duration*.86,ease}}}>
      <motion.span key={piece} initial={p.reduced?false:{opacity:.45,y:-3}} animate={{opacity:1,y:0}}
        transition={{duration:p.duration*.52,ease}}>{piece}</motion.span>
    </motion.button>
  })}</>
}

function Listing({items,p,choose}:{items:CodeRow[];p:Canvas;choose:(pos:number)=>void}) {
  const {duration,reduced}=p
  const first=items.findIndex(row=>row.focus)
  const last=items.reduce((at,row,i)=>row.mark===undefined?at:i,-1)
  return <div className="cxp-program">
    <AnimatePresence mode="popLayout">
      {items.map((row,i)=>{
        const {id,pos,text,focus,ir}=row
        const link=first>=0&&i>=first&&i<=last
        return <motion.div key={id} role="group" aria-label={text}
          className={'cxp-line'+(focus?' is-tracked':'')+(ir?' is-paired':'')}
          layout={!reduced&&'position'} initial={reduced?false:{x:-12,opacity:0}}
          animate={{x:0,opacity:1}} exit={reduced?undefined:{x:9,opacity:0,transition:{duration:duration*.38}}}
          transition={{duration:duration*.67,delay:i*duration*.049,ease}}>
          {link&&<motion.i aria-hidden className="cxp-join"
            style={{top:i===first?'50%':'0%',bottom:i===last?'50%':'0%'}}
            initial={reduced?false:{scaleY:0}} animate={{scaleY:1}}
            transition={{delay:(i-first)*duration*.075,duration:duration*.49,ease}}/>}
          <button type="button" className="cxp-line-no" aria-pressed={focus} data-link={first===i?p.index:undefined}
            onClick={()=>choose(pos)} title={text} aria-label={'定位第 '+(i+1)+' 行 '+text}>{num(i+1)}</button>
          {ir&&<motion.div className="cxp-origin-code" initial={reduced?false:{opacity:0}} animate={{opacity:1}}>
            <code><CodeFields row={row} p={p} choose={choose} source/></code><span>→</span>
          </motion.div>}
          {row.slots?<code className="cxp-expression"><CodeFields row={row} p={p} choose={choose}/></code>:
            <button type="button" title={text} className="cxp-expression" onClick={()=>choose(pos)}>
              <code>{text}</code>
            </button>}
        </motion.div>
      })}
    </AnimatePresence>
  </div>
}

// Attach the tree to the first instruction which consumes the chosen value.
// Offset coordinates ignore in-flight layout transforms. The link follows
// wrapped code lines and is omitted when the tree must scroll horizontally.
function AssignmentLink({p,focus}:{p:Canvas;focus:number}) {
  const svg=useRef<SVGSVGElement>(null)
  const [d,setPath]=useState('')
  useLayoutEffect(()=>{
    const pair=svg.current?.parentElement
    if(!pair) return
    const node=pair.querySelector<HTMLElement>('.cxp-node[data-link="'+p.index+'"]')
    const line=pair.querySelector<HTMLElement>('.cxp-line-no[data-link="'+p.index+'"]')
    const scroll=pair.querySelector<HTMLElement>('.cxp-tree-scroll')
    const tree=scroll?.querySelector<HTMLElement>('.cxp-tree')
    if(!node||!line||!scroll||!tree){setPath('');return}
    function locate(el:HTMLElement){
      let x=0,y=0
      for(let current:HTMLElement|null=el;current&&current!==pair;current=current.offsetParent as HTMLElement|null){
        x+=current.offsetLeft
        y+=current.offsetTop
      }
      return {x,y}
    }
    const update=()=>{
      if(tree.offsetWidth>scroll.clientWidth+2){setPath('');return}
      const a=locate(node),b=locate(line)
      const start=a.x+node.offsetWidth/2, top=a.y+node.offsetHeight
      const y=top+(node.querySelector('small')?19:4)
      const mid=scroll.offsetLeft+scroll.clientWidth+5
      const end=b.x-4, endY=b.y+line.offsetHeight/2
      if(mid>=end||start>=mid){setPath('');return}
      setPath('M '+start+' '+(y-4)+' q 0 4 5 4 H '+(mid-9)+' C '+(mid+7)+' '+y+' '+(mid-7)+' '+endY+' '+(mid+9)+' '+endY+' H '+end)
    }
    const observer=new ResizeObserver(update)
    observer.observe(pair)
    observer.observe(tree)
    observer.observe(line)
    observer.observe(node)
    update()
    return ()=>observer.disconnect()
  },[p.index,p.width,focus])
  return <svg ref={svg} aria-hidden className="cxp-relay">
    {d&&<motion.path key={p.index+'-'+focus} d={d} className="cxp-relay-line"
      initial={p.reduced?false:{pathLength:0}} animate={{pathLength:1}}
      transition={{duration:p.duration*.72,delay:p.duration*.14,ease}}/>}
  </svg>
}

function Report({children,title}:{children:ReactNode;title:string}) {
  return <div className="cxp-report">
    <div className="cxp-report-title">{title}</div>
    {children}
  </div>
}

function CompileReport({data,selected,focus,choose,p,route}:{
  data:Compilation;selected:number;focus:Expr;choose:(pos:number)=>void;p:Canvas;route:ReturnType<typeof valueRoute>
}) {
  const {index}=p
  if(index===1) {
    const chain:Expr[]=[]
    let node:Expr|undefined=focus
    while(node){chain.push(node);node=parentOf(data.tree,node.pos)}
    return <Report title="从子式到赋值">
      <div className="cxp-chain">
        {chain.map((n,i)=><button type="button" key={n.pos} className={!i?'is-tracked':''}
          onClick={()=>choose(n.pos)} title={'追踪 '+grouped(n)}>
          <span className="cxp-rank">{num(i+1)}</span><code>{grouped(n)}</code>
        </button>)}
        <button type="button" onClick={()=>choose(-2)} title={'写入 '+data.target}>
          <span className="cxp-rank">↳</span><code>{data.target}</code><span>赋值目标</span>
        </button>
      </div>
    </Report>
  }
  if(index===2){
    return <Report title="类型检查">
      <div className="cxp-types">
        <p>实数变量 <code>{data.names.join(' · ')}</code></p>
        {data.converted.length>0?<div className="cxp-casts">
          {data.converted.map(c=><button type="button" key={c.pos}
            title={grouped(relevant(data,c.pos))+' 转为实数'} onClick={()=>choose(c.pos)}
            className={post(relevant(data,c.pos)).some(e=>e.pos===focus.pos)?'is-tracked':''}>
            <code>int</code><ArrowRight size={14}/><b>i2r({c.args[0]})</b><ArrowRight size={14}/><code>real</code>
          </button>)}
        </div>:<p>无须进行类型转换</p>}
        <p>写入 <code>{data.target} ∶ real</code></p>
      </div>
    </Report>
  }
  const block=index===3?data.raw:data.result
  const lines=index===3?data.before:index===4?data.after:data.machine
  const store=selected<0||selected===data.tokens.length
  const origin=(positions:number[])=>positions.includes(focus.pos)?focus.pos:positions.at(-1)!
  const rows:CodeRow[]=lines.map((text,i)=>{
    const inst=block.code[i]
    const ir=index===5?data.after[i]:undefined
    if(!inst) return {
      text,ir,id:'write',pos:-2,focus:store||!route.rows.length,
      mark:store?(selected===-2?'out':'op'):'left',
      slots:{out:-2,op:-1,left:origin(block.origins)}
    }
    const step=route.rows.find(s=>s.line===i)
    const mark=!step?undefined:step.operand<0?'op':step.operand===0?'left':'right'
    return {
      text,ir,id:(inst.op==='i2r'?'conversion':'arithmetic')+inst.pos,pos:inst.pos,
      focus:!!step&&step===route.rows[0],mark,
      slots:{op:inst.pos,out:inst.pos,left:origin(inst.inputs[0]),right:inst.inputs[1]?origin(inst.inputs[1]):undefined}
    }
  })
  const folded=post(data.tree).filter(n=>{
    const site=block.sites[n.pos]
    return site.type==='real'&&numeric(n.op)||site.origins.length>1&&site.type==='real'
  })
  return <Report title={index===3?'三地址代码':index===4?p.values.mode:'三地址码 → 目标指令'}>
    <Listing items={rows} choose={choose} p={p}/>
    {index===4&&folded.length>0&&<div className="cxp-mappings">
      {folded.map(n=><button type="button" key={n.pos} onClick={()=>choose(n.pos)} title="此子树已折叠">
        <code>{grouped(n)} → {block.sites[n.pos].name}</code>
      </button>)}
    </div>}
    {index===5&&block.code.length>0&&<div className="cxp-mappings">
      {block.code.map(c=><button type="button" key={c.result} onClick={()=>choose(c.pos)} title="查看虚拟寄存器的来源">
        <code>{c.result} → R{c.result.slice(1)}</code>
      </button>)}
    </div>}
  </Report>
}

function treeAreas(width:number,machine=false) {
  const stacked=width<590
  const report=stacked?width:machine&&width>=808?Math.round(width*.6):Math.min(446,Math.max(265,Math.round(width*.45)))
  return {stacked,room:stacked?width:width-report-22}
}

function Compiler({data,p,selected=post(data.tree).find(n=>numeric(n.op))?.pos??post(data.tree)[0].pos,setSelected}:{
  data:Compilation;p:Canvas;selected?:number;setSelected:(value:number)=>void
}){
  function choose(pos:number) {
    p.pause()
    setSelected(pos)
  }
  const {index,width}=p
  const words=wordsOf(data,p.values.source)
  const focus=relevant(data,selected)
  const {stacked,room}=treeAreas(width,index===5)
  const tracked=words.find(w=>w.pos===selected)
  const destination=selected<0||selected===data.tokens.length
  const route=valueRoute(data,destination?selected:focus.pos,index===5?'target':index===4?'optimized':'raw')
  const trail=index>=3?route.path:index===2?[destination?'real':data.raw.sites[focus.pos].type]:
    tracked?[tracked.name]:[]
  return <>
    <Phases {...p}/>
    <Ribbon words={words} selected={selected} choose={choose} width={width} compile={data} duration={p.duration}/>
    {index===0?<Lexical data={data} words={words} choose={choose} selected={selected} p={p}/>:
      <div className={'cxp-pair'+(stacked?' is-stacked':'')} style={{gridTemplateColumns:stacked?'100%':room+'px minmax(0,1fr)'}}>
        <WorkTree root={asTree(data.tree,data,index)} focus={focus.pos} choose={choose} room={room} compile p={p}/>
        {!stacked&&index>=3&&<AssignmentLink p={p} focus={selected}/>}
        <CompileReport data={data} selected={selected} focus={focus} choose={choose} p={p} route={route}/>
      </div>}
    <div className="cxp-tracking" title="点选或滑动追踪词素"><span>{tracked?columns(tracked):'追踪'}</span><code>{tracked?.text}</code>
      {trail.map((part,i)=><motion.span key={index+'-'+selected+'-'+i} className="cxp-hop"
        initial={p.reduced?false:{opacity:0,x:-8}} animate={{opacity:1,x:0}}
        transition={{duration:p.duration*.48,delay:i*p.duration*.14}}>
        <ChevronRight size={13}/>{index>1?<code>{part}</code>:part}
      </motion.span>)}
    </div>
  </>
}

function EvaluationReport({p,view,focus,order,choose}:{
  p:Canvas;view:TreeTrace;focus:Expr;order:Expr[];choose:(pos:number)=>void
}) {
  const current=view.active!==undefined?view.active:p.index===0?undefined:view.tree.pos
  const ready=view.values[focus.pos]!==undefined
  const valueOf=(n:Expr)=>view.values[n.pos]??(!n.children.length&&p.id!=='2.3'?n.op:'?')
  const op=focus.op
  const postfix=p.id==='2.3'&&p.values.mode==='后缀串'
  const result=valueOf(focus)
  const inputs=focus.children.map(valueOf)
  const groupedInputs=inputs.map(s=>s.includes('/')||s.startsWith('-')?'('+s+')':s)
  const text=inputs.length?(postfix?[...inputs,op].join('  '):groupedInputs.join(' '+op+' ')):op
  if(view.lines) {
    const items=view.lines.map((line,i)=>{
      const temp='%'+(i+1)
      const node=order.find(n=>view.values[n.pos]===temp)!
      return {text:line,id:temp,focus:result===temp,pos:node.pos}
    })
    const same=order.filter(n=>!!n.children.length&&view.values[n.pos]===result)
    return <Report title="三地址代码">
      {items.length?<Listing items={items} p={p} choose={choose}/>:<div className="cxp-draft">
        <span>{focus.children.length?'下一条指令':'直接取值'}</span>
        <code>{focus.children.length?'%1 = '+text:op}</code>
      </div>}
      {same.length>1&&<p className="cxp-reuse">相同子式共用 <code>{result}</code></p>}
      {order.length>0&&<div className="cxp-order">
        {order.map((n,i)=><button key={n.pos} type="button" title={'跳到 '+grouped(n)} onClick={()=>choose(n.pos)}
          aria-current={current===n.pos?'step':undefined} className={view.values[n.pos]?'is-filled':''}>
          {n.op}<small>{i+1}</small>
        </button>)}
      </div>}
    </Report>
  }
  return <Report title={p.id==='2.2'?'计算顺序':'后序遍历'}>
    <div className="cxp-order">
      {order.map((n,i)=><button key={n.pos} type="button" title={'第 '+(i+1)+' 步 · '+grouped(n)}
        onClick={()=>choose(n.pos)} aria-current={current===n.pos?'step':undefined}
        className={view.values[n.pos]!==undefined?'is-filled':''}>
        {n.op}<small>{i+1}</small>
      </button>)}
    </div>
    <div className="cxp-math">
      <motion.code key={'input-'+focus.pos} initial={p.reduced?false:{y:-11,opacity:0}}
        animate={{y:0,opacity:1}}>{text}</motion.code>
      <ArrowDown size={15}/>
      <motion.b key={'result-'+focus.pos+result} initial={p.reduced?false:{y:-20,opacity:0,scale:.88}}
        animate={{y:0,opacity:1,scale:1}} transition={{duration:p.duration*.6,delay:p.duration*.36,ease}}>
        {ready||(!focus.children.length&&p.id==='2.2')?result:'?'}
      </motion.b>
    </div>
  </Report>
}

function Evaluation({view,p}:{view:TreeTrace;p:Canvas}) {
  const tree=view.tree
  const order=post(tree).filter(n=>p.id==='2.3'||n.children.length>0)
  const target=view.active??(p.index===0?order[0]?.pos:tree.pos)??tree.pos
  const focus=relevant(view,target)
  function choose(pos:number) {
    let node=relevant(view,pos)
    if(!node.children.length&&p.id!=='2.3') node=parentOf(tree,node.pos)??node
    const at=order.findIndex(n=>n.pos===node.pos)
    p.jump(at<0?p.frames.length-1:at+1)
  }
  const same=view.lines&&view.values[focus.pos]?order.find(n=>n.pos!==focus.pos&&view.values[n.pos]===view.values[focus.pos]):undefined
  const {stacked,room}=treeAreas(p.width)
  return <>
    <Ribbon words={wordsOf(view,p.values.source)} selected={target} choose={choose} width={p.width} duration={p.duration}/>
    <div className={'cxp-pair'+(stacked?' is-stacked':'')} style={{gridTemplateColumns:stacked?'100%':room+'px minmax(0,1fr)'}}>
      <WorkTree root={asTree(tree,view,p.index)} focus={target} choose={choose} room={room}
        compile={false} p={p} duplicate={same?.pos}/>
      {!stacked&&!!view.lines?.length&&<AssignmentLink p={p} focus={target}/>}
      <EvaluationReport p={p} view={view} focus={focus} order={order} choose={choose}/>
    </div>
  </>
}
