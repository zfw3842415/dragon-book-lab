import {
  createContext, useContext, useId, useState,
  type CSSProperties, type ReactNode, type FocusEvent, type PointerEvent,
} from 'react'
import { LayoutGroup, motion, MotionConfig } from 'motion/react'
import { ArrowDown, ArrowUp, MoveUp } from 'lucide-react'
import type { Figure, Node } from '@/lab/model'
import type { NumberedGraph, TypedGraph } from '@/lab/middle/intermediate'
import type { PatchSnapshot, PatchTable } from '@/lab/middle/control'
import type { VisualProps } from './types'
import {useBoardWidth} from './useBoardWidth'
import './Translation.css'

type Graph = Extract<Figure,{kind:'graph'}>
type Trace = Extract<Figure,{kind:'trace'}>
type Table = Extract<Figure,{kind:'table'}>
type Point = {x:number; y:number}
type Curve = [Point,Point,Point,Point]
type Visual = VisualProps & {w:number}
const View = createContext<Visual>(null!)
const useView = ()=>useContext(View)
const px = (x:number,y:number):Point=>({x,y})
const at = ({x,y}:Point):CSSProperties=>({left:x,top:y})
const color = (tone:string)=>tone==='edge'?'var(--trn-link)':'var(--'+tone+')'
const tint = (tone:string)=>({'--trn-tint':color(tone)} as CSSProperties)
const ease = [.23,.72,.26,1] as const
const pad = (n:number)=>String(n).padStart(2,'0')

// Keep a single, transient selection shared by every occurrence of one
// value. A pointer preview never seeks the lesson or changes the input.
function useProbe() {
  const [pointed,point]=useState('')
  const [focused,focus]=useState('')
  const current=pointed||focused
  const observe=(key:string)=>({
    'data-probe':!!key&&current===key||undefined,
    onPointerEnter:(e:PointerEvent)=>{if(e.pointerType!=='touch')point(key)},
    onPointerLeave:()=>point(''),
    onFocus:(e:FocusEvent)=>{if(e.target.matches(':focus-visible'))focus(key)},
    onBlur:()=>focus(''),
  })
  return {current,observe}
}

function bend(a:Point,b:Point,horizontal=false):Curve {
  const x=(a.x+b.x)/2,y=(a.y+b.y)/2
  return horizontal ? [a,px(x,a.y),px(x,b.y),b] : [a,px(a.x,y),px(b.x,y),b]
}
function treeWire(parent:Point,child:Point,down:boolean,room=25):Curve {
  const side=Math.sign(child.x-parent.x)
  const path=bend(px(parent.x+side*5,parent.y+room),px(child.x,child.y-room))
  return down?path:[path[3],path[2],path[1],path[0]]
}
function along([a,b,c,d]:Curve,t:number) {
  const u=1-t
  return px(
    u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*d.x,
    u*u*u*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t*t*t*d.y,
  )
}
function dPath([a,b,c,d]:Curve) {
  return 'M'+a.x+' '+a.y+'C'+b.x+' '+b.y+' '+c.x+' '+c.y+' '+d.x+' '+d.y
}

function Ink({children,front=false}:{children:ReactNode;front?:boolean}) {
  return <svg className={'trn-ink'+(front?' trn-front':'')} aria-hidden="true" focusable="false">{children}</svg>
}

// Sample the entire curve through a single ease, rather than restarting an
// easing function at each point. A reverse seek retraces the same path.
function Flight({path,token='',tone='blue',delay=0,duration=.78}:{
  path:Curve;token?:string;tone?:string;delay?:number;duration?:number
}) {
  const {reduced,previous,index,speed}=useView()
  if(reduced||previous===index)return null
  const points=Array.from({length:41},(_,i)=>{
    const t=(index<previous?40-i:i)/40
    return along(path,t*t*(3-2*t))
  })
  const width=Math.max(21,10+token.length*8)
  return <motion.g key={index} className="trn-flight"
    initial={{opacity:0,x:points[0].x,y:points[0].y}}
    animate={{x:points.map(p=>p.x),y:points.map(p=>p.y),opacity:[0,1,1,0]}}
    transition={{duration:duration/speed,delay:delay/speed,ease:'linear',opacity:{times:[0,.1,.85,1],duration:duration/speed,delay:delay/speed}}}>
    {token?<><rect x={-width/2} y="-10" width={width} height="20" rx="3" fill={color(tone)}/>
      <text textAnchor="middle" y="4.5" fill="var(--paper)">{token}</text></>:
      <circle r="3.5" fill={color(tone)} stroke="var(--trn-base)" strokeWidth="1"/>}
  </motion.g>
}

function Wire({path,tone='edge',lit=false,dash=false,arrow=.5,flow=false}:{
  path:Curve;tone?:string;lit?:boolean;dash?:boolean;arrow?:number;flow?:boolean
}) {
  const {speed,index,previous,reduced}=useView()
  const p=along(path,arrow),q=along(path,arrow+.002)
  const angle=Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI
  const d=dPath(path)
  const trace=flow&&lit&&!reduced&&index!==previous
  return <g className="trn-wire" stroke={color(tone)} fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} stroke={trace?color('edge'):undefined} strokeWidth={lit&&!trace?1.95:1.25} strokeDasharray={dash?'3 4':undefined} opacity={dash&&!lit?.63:1}/>
    {trace&&<motion.path key={index} d={index<previous?dPath([path[3],path[2],path[1],path[0]]):d}
      strokeWidth="1.95" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:.78/speed,ease:'easeInOut'}}/>}
    {!!arrow&&<path transform={'translate('+p.x+' '+p.y+') rotate('+angle+')'} d="M-4 -3.2L.6 0L-4 3.2" strokeWidth={lit?1.95:1.45}/>}
  </g>
}

function Remark({children}:{children:ReactNode}) {
  return <div className="trn-remark">{children}</div>
}
function TopLine({children,extra}:{children:ReactNode;extra?:ReactNode}) {
  return <div className="trn-top"><code>{children}</code>{extra&&<span className="trn-key">{extra}</span>}</div>
}

// A shallow expression has at most four levels and six leaves. Reserve the
// widest label on each side, independent of which nodes have evaluated.
function treePoints(graph:Graph,left:number,top:number,width:number,height:number) {
  const leaves=Math.max(2,graph.nodes.filter(n=>n.shape==='rect').length)
  const span=Math.min(width,96+(leaves-1)*190)
  left+=(width-span)/2
  width=span
  const gap=Math.min(42,Math.max(22,width*.07))
  return Object.fromEntries(graph.nodes.map(n=>[
    n.id,px(
      left+gap+(width-2*gap)*(n.x-9)/82,
      top+34+(height-68)*(graph.nodes.length===1?.5:(n.y-11)/72),
    ),
  ])) as Record<string,Point>
}
function fromGraph(fig:Figure|undefined) {
  return fig?.kind==='graph'?fig:undefined
}
function asTyped(graph:Graph) {
  return (graph as Partial<TypedGraph>).widened??[]
}
function toneOf(n:Node) {
  return n.tone==='rose'?'red':n.tone==='teal'?'green':n.tone==='violet'?'purple':
    n.note==='假'?'orange':n.active?'blue':n.done&&n.note!=='略'?'body':'sub'
}
function labelOp(s:string) {
  return s==='*'?'×':s==='-'?'−':s==='/'?'÷':s
}

type SpotProps = {
  node:Node;point:Point;small?:boolean;caption?:string;jumpTo?:number;wait?:number
  quiet?:boolean;widened?:boolean;related?:boolean
  probe?:ReturnType<ReturnType<typeof useProbe>['observe']>
}
function Spot({node:n,point,small,caption,jumpTo,wait=0,quiet,widened,probe,related}:SpotProps) {
  const {jump,reduced,speed,index,previous}=useView()
  const skip=n.note==='略', destination=jumpTo??n.jump
  const info=n.label+(n.note?' · '+n.note:'')+(widened?'，使用时拓宽为 real':'')
  const title=(caption??info)+(destination!=null?' · 查看第 '+(destination+1)+' 步':'')
  const active=!!n.active
  const style={...at(point),...tint(toneOf(n))}
  return <button type="button" className="trn-spot" style={style} data-small={small||undefined}
    {...probe} data-related={related||undefined}
    data-kind={n.shape} data-done={n.done||undefined} data-hot={active||undefined}
    data-skip={skip||undefined} data-quiet={quiet||undefined} data-wide={widened||undefined}
    title={title} aria-label={title} aria-current={active?'step':undefined}
    disabled={destination==null} onClick={()=>destination!=null&&jump(destination)}>
    <span className="trn-token">{labelOp(n.label)}</span>
    {n.note!=null&&<motion.span className="trn-note" data-long={n.note.length>4||undefined} key={n.note}
      initial={reduced||index===previous||!n.done?false:{opacity:0,y:index<previous?-4:4}}
      animate={{opacity:1,y:0}} transition={{delay:wait/speed,duration:.24/speed,ease}}>
      {n.note}{widened&&<MoveUp size={10} aria-hidden="true"/>}
    </motion.span>}
  </button>
}

// Token positions are assigned by occurrence. Two identical literals must
// travel to different leaves, and a prefix ! comes before its only child.
function lexicalTape(fig:Graph,width:number) {
  const order:Node[]=[]
  function visit(n:Node) {
    const children=fig.nodes.filter(other=>other.y>n.y&&fig.edges.some(e=>
      e.from===n.id&&e.to===other.id||e.from===other.id&&e.to===n.id))
    if(children.length===2)visit(children[0])
    order.push(n)
    if(children.length)visit(children.at(-1)!)
  }
  visit(fig.nodes.at(-1)!)
  const symbols=fig.caption?.match(/&&|\|\||\d+|[^\s]/g)??[]
  const brackets=symbols.filter(s=>s==='('||s===')').length
  const wide=symbols.filter(s=>s.length>1).length
  const single=symbols.length-brackets-wide
  // Widen single-glyph buttons using the free space while keeping one row
  // and the same centres for both the buttons and their token flights.
  const cell=single?Math.max(25,Math.min(34,Math.floor((width-4-brackets*13-wide*32)/single))):0
  let i=0,cursor=0
  const tape=symbols.map(symbol=>{
    const node=symbol==='('||symbol===')'?undefined:order[i++]
    const size=!node?13:symbol.length>1?32:cell
    const x=cursor+size/2
    cursor+=size
    return {symbol,node,x,size}
  })
  if(cursor>width-4||i!==fig.nodes.length)return null
  const wrap=cursor+199>width
  return {slots:tape.map(t=>({...t,x:t.x+(wrap?(width-cursor)/2:4)})),wrap}
}

function Expression({fig}:{fig:Graph}) {
  const {id,w,values,index,previous,frames,jump,reduced,speed}=useView()
  const {current,observe}=useProbe()
  const emit=id==='5.4', bool=id==='6.6', typed=id==='6.5'
  const compact=w<440
  const rows=new Set(fig.nodes.map(n=>n.y)).size
  const tape=emit?null:lexicalTape(fig,w)
  const header=tape?43:0
  const height=(rows===4?(compact?298:304):rows===3?242:rows===2?204:165)+header
  const points=treePoints(fig,4,header,w-8,height-header)
  const nodes=Object.fromEntries(fig.nodes.map(n=>[n.id,n]))
  const parentOf=new Map<string,string>()
  for(const e of fig.edges){
    const a=nodes[e.from],b=nodes[e.to]
    parentOf.set(a.y>b.y?a.id:b.id,a.y>b.y?b.id:a.id)
  }
  // Never match by spelling. A repeated literal can have a different
  // enclosing operation, or be on the omitted side of a short circuit.
  const ancestry=new Set<string>()
  for(let k:string|undefined=current;k&&nodes[k];k=parentOf.get(k))ancestry.add(k)
  const feeds=(node:Node)=>ancestry.has(node.id)||parentOf.get(node.id)===current
  const old=fromGraph(frames[previous]?.fig)??fig, backwards=index<previous
  const event=backwards?old:fig, before=backwards?fig:old
  const prevNodes=Object.fromEntries(before.nodes.map(n=>[n.id,n]))
  const hot=event.nodes.find(n=>n.active)
  const widened=asTyped(fig)
  const entered=asTyped(event).find(k=>!asTyped(before).includes(k))
  const flights:{path:Curve;token:string;tone:string;delay?:number;duration?:number}[]=[]
  const stamps:{id:string;label:string;point:Point;step:number}[]=[]
  const reading=hot?.shape==='rect'&&hot.done&&!prevNodes[hot.id]?.done&&hot.note!=='略'
  const origin=reading?tape?.slots.find(t=>t.node?.id===hot?.id):undefined
  const compressed=compact&&fig.nodes.length>7
  const room=emit?17:compressed?23:26
  if(origin&&hot)flights.push({path:bend(px(origin.x,29),px(points[hot.id].x,points[hot.id].y-room)),token:hot.label,tone:'blue'})
  const marks=fig.edges.map((edge,i)=>{
    const a=nodes[edge.from],b=nodes[edge.to]
    const parent=a.y<b.y?a:b, child=parent===a?b:a
    const muted=child.note==='略'
    const returned=!!child.done&&!muted
    const selected=!!(parent.active&&parent.done&&returned)
    const receiving=!!(parent.active&&!parent.done||child.active&&!child.done)
    const down=emit||bool&&(!returned||muted)
    const path=treeWire(points[parent.id],points[child.id],down,room)
    const carried=widened.includes(child.id)
    const tracing=feeds(child)&&feeds(parent)
    const live=selected||receiving||!!(carried&&child.active)
    const lit=!muted&&(current?tracing:live)
    const tone=muted?'edge':lit?'blue':carried?'purple':returned?'trn-traced':'edge'
    const nowChild=event.nodes.find(n=>n.id===child.id)!
    const nowParent=event.nodes.find(n=>n.id===parent.id)!
    if(!emit&&hot){
      if(nowParent.active&&nowParent.done&&nowChild.done&&nowChild.note!=='略'&&nowParent.note!==prevNodes[parent.id]?.note){
        flights.push({path:treeWire(points[parent.id],points[child.id],false,room),
          token:asTyped(event).includes(child.id)?'real':nowChild.note??'',tone:'blue',
          delay:child.x>parent.x?.09:0})
      } else if(nowChild.note==='略'&&prevNodes[child.id]?.note!=='略'){
        flights.push({path:treeWire(points[parent.id],points[child.id],true,room),token:'',tone:'edge',delay:(parent.y-hot.y)*.005})
      } else if(bool&&!origin&&nowChild.active&&(!nowChild.done||!prevNodes[child.id]?.done)){
        flights.push({path:treeWire(points[parent.id],points[child.id],true,room),token:'',tone:'blue'})
      } else if(entered===child.id){
        const route=treeWire(points[parent.id],points[child.id],false,room)
        flights.push({path:[route[0],along(route,.17),along(route,.33),along(route,.5)],token:'real',tone:'purple',duration:.55})
      }
    }
    const stamp=muted&&parent.note!=='略'?'短路':carried?'real':''
    if(stamp){
      const step=frames.findIndex(f=>{
        const g=fromGraph(f.fig)
        return g&&(muted?g.nodes.find(n=>n.id===child.id)?.note==='略':asTyped(g).includes(child.id))
      })
      stamps.push({id:child.id,label:stamp,point:along(path,.5),step})
    }
    return <Wire key={i} path={path} tone={tone} lit={lit} flow={live} dash={muted} arrow={stamp?0:.5}/>
  })

  // One output position belongs to a semantic action, not to a syntax node.
  // In infix form the left parenthesis, operator and right parenthesis share a node.
  const actions=emit?frames.slice(1,-1).map(f=>fromGraph(f.fig)):[]
  const symbols=actions.map(f=>f?.footer?.split(' ').at(-1)??'')
  const itemWidth=Math.min(34,Math.max(23,Math.floor((w-9)/Math.max(1,symbols.length))))
  const perRow=Math.max(1,Math.floor((w-9)/itemWidth))
  const slot=(i:number)=>{
    const r=Math.floor(i/perRow),num=Math.min(perRow,symbols.length-r*perRow)
    return px(w/2+(i%perRow-(num-1)/2)*itemWidth,height+24+r*33)
  }
  const writing=(backwards?previous:index)-1
  if(emit&&hot&&symbols[writing])flights.push({path:bend(points[hot.id],slot(writing)),token:symbols[writing],tone:'blue'})
  const key=emit?'输出动作':bool?'真值集  { '+[...new Set((values.values??'').match(/[a-z]/g))].join(', ')+' }':
    typed?'↑ 表示拓宽为 real':values.mode==='计数'?'综合属性  count':'综合属性  val'
  const separate=tape?.wrap||key.length>18
  const destination=(n:Node)=>{
    if(n.jump!=null||!bool)return n.jump
    const skipped=frames.findIndex(f=>fromGraph(f.fig)?.nodes.find(x=>x.id===n.id)?.note==='略')
    return skipped>=0?skipped:undefined
  }
  return <>
    {!tape?<TopLine extra={key}>{fig.caption}</TopLine>:separate?<div className="trn-key">{key}</div>:null}
    <div className="trn-field" style={{height:height+(emit?Math.ceil(symbols.length/perRow)*33+10:0)}}>
      {tape&&<div className="trn-symbols" role="group" aria-label={fig.caption}>
        {tape.slots.map(({symbol,node,x,size},i)=>{
          const step=node?destination(node):undefined
          return node?<button type="button" key={i} title={symbol+(step!=null?' · 查看第 '+(step+1)+' 步':'')}
            style={{left:x,width:size-2}} disabled={step==null} onClick={()=>step!=null&&jump(step)}
            {...observe(node.id)} data-related={feeds(node)||undefined}
            data-hot={node.active||undefined} data-read={node.done||undefined} data-skip={node.note==='略'||undefined}>{symbol}</button>
            :<span key={i} style={{left:x}}>{symbol}</span>
        })}
        {!separate&&<div className="trn-key">{key}</div>}
      </div>}
      <Ink>{marks}</Ink>
      {stamps.map(s=><button type="button" key={s.id} className="trn-stamp" {...observe(s.id)}
        data-skip={s.label==='短路'||undefined} style={at(s.point)}
        title={s.label==='短路'?'查看略过这棵子树的时刻':'查看 int 拓宽为 real 的时刻'}
        disabled={s.step<0} onClick={()=>jump(s.step)}>{s.label}</button>)}
      {fig.nodes.map(n=>{
        const out=emit?n:{...n,note:n.note??'?',jump:destination(n)}
        return <Spot key={n.id} node={out} point={points[n.id]} small={compressed}
          probe={observe(n.id)} related={feeds(n)}
          widened={widened.includes(n.id)}
          wait={n.active&&n.done&&!emit&&!backwards?(n.shape==='circle'?.79:origin?.68:0):0}/>
      })}
      {emit&&symbols.map((s,i)=><button key={i} type="button" className="trn-output"
        {...observe(actions[i]?.nodes.find(n=>n.active)?.id??'')}
        data-hot={index===i+1||undefined} data-used={index>i||undefined} title={'第 '+(i+1)+' 个输出动作'}
        aria-label={'查看第 '+(i+1)+' 个输出动作'} style={{...at(slot(i)),width:itemWidth-3}}
        onClick={()=>jump(i+1)}>
        {index>i&&<motion.span initial={!reduced&&i===writing&&!backwards&&index!==previous?{opacity:0,y:-7}:false}
          animate={{opacity:1,y:0}} transition={{delay:.59/speed,duration:.22/speed}}>{s}</motion.span>}
      </button>)}
      <Ink front>{flights.map((f,i)=><Flight key={i} {...f}/>)}</Ink>
    </div>
    {emit?<div className="trn-label">
      <span>输出序列</span><b>{Math.min(index,symbols.length)} / {symbols.length}</b>
      <span className="sr-only">{fig.footer}</span>
    </div>:<Remark>{fig.footer}</Remark>}
  </>
}

function Dependencies({fig}:{fig:Graph}) {
  const {w,index,previous,jump,frames,values,reduced,speed}=useView()
  const {current,observe}=useProbe()
  const xx=Math.min(w*.195,132)
  const points:Record<string,Point>={w:px(xx,44),n:px(xx,194),s:px(w*.46,119),p:px(w-xx,44),e:px(w-xx,194)}
  const byId=Object.fromEntries(fig.nodes.map(n=>[n.id,n]))
  const cycle=values.mode==='循环依赖'
  const ready=(n:Node)=>!n.done&&fig.edges.filter(e=>e.to===n.id).every(e=>byId[e.from].done)
  const event=fromGraph(frames[Math.max(index,previous)]?.fig)??fig
  const wires=fig.edges.map(e=>{
    const a=byId[e.from],b=byId[e.to],opposite=cycle&&(a.id==='p'||a.id==='e')
    const bad=opposite&&b.tone==='rose'
    const start=points[e.from],end=points[e.to]
    const side=(e.from==='p'?1:-1)*Math.min(62,w*.16)
    const path:Curve=opposite?[start,px(start.x+side,start.y),px(end.x+side,end.y),end]:bend(start,end,true)
    const lit=current?b.id===current||a.id===current:!!b.active
    return {key:a.id+b.id,path,lit,flow:!!b.active,dash:!a.done,tone:bad?'red':lit?'blue':a.done?'trn-traced':'edge',
      carry:event.nodes.some(n=>n.id===b.id&&n.active&&n.done)?event.nodes.find(n=>n.id===a.id)?.note?.split(' ')[1]:undefined}
  })
  return <>
    <TopLine extra={cycle?'循环依赖':'拓扑排序'}>{fig.caption}</TopLine>
    <div className="trn-field" style={{height:238}}>
      <Ink>{wires.map(({key,...wire})=><Wire key={key} {...wire}/>)}</Ink>
      {fig.nodes.map(n=>{
        const [label,value]=n.note!.split(' ')
        const tip=(ready(n)?'可以求值':n.tone==='rose'?'循环依赖':n.done?'已经算出':'等待输入')+' · '+n.note
        return <button type="button" key={n.id} className="trn-attr" title={tip} aria-label={tip}
          {...observe(n.id)}
          disabled={n.jump==null} data-ready={ready(n)||undefined} data-hot={n.active||undefined} data-done={n.done||undefined}
          style={{...at(points[n.id]),...tint(n.tone==='rose'?'red':n.active||ready(n)?'blue':'body')}}
          onClick={()=>n.jump!=null&&jump(n.jump)}>
          <span>{label} <b>{n.label}</b></span>
          <motion.strong key={value}
            initial={!reduced&&index>previous&&n.active&&n.done?{opacity:0,y:4}:false}
            animate={{opacity:1,y:0}} transition={{delay:fig.edges.some(e=>e.to===n.id)?.65/speed:0,duration:.25/speed,ease}}>
            {value}
          </motion.strong>
        </button>
      })}
      <Ink front>{wires.map((f,i)=>f.carry&&<Flight key={f.key} path={f.path} token={f.carry} delay={.08*(i%2)}/>)}</Ink>
    </div>
    <div className="trn-outcome">
      <Remark>{fig.footer}</Remark>
      <span>{fig.nodes.some(ready)?'已就绪  '+fig.nodes.filter(ready).map(n=>n.id).join('、'):
        fig.nodes.every(n=>n.done)?'全部已求值':'p 与 e 互相等待'}</span>
    </div>
  </>
}

function Dimensions({fig}:{fig:Trace}) {
  const {w,frames,index,previous,jump,values,speed,reduced}=useView()
  const {current,observe}=useProbe()
  const ds=fig.rows[0].cells, n=ds.length, type=values.mode
  const left=.2*w,right=w-left
  const rowH=n===4?53:n===3?60:74
  const rowY=(i:number)=>23+i*rowH
  const point=(i:number,up=false)=>px(up?right:left,rowY(i))
  const curr=Math.min(index,2*n-index)
  const links:Curve[]=[
    ...ds.map((_,i)=>bend(point(i),point(i+1))),
    bend(point(n),point(n,true),true),
    ...ds.map((_,i)=>bend(point(n-i,true),point(n-i-1,true))),
  ]
  const event=Math.max(index,previous), leg=index<n?'down':index===n?'base':'up'
  const widthAt=(i:number)=>(frames[2*n-i]?.fig as Trace)?.rows?.[3]?.cells[0]??''
  const wrappers=ds.map((factor,i)=>({factor:factor.slice(1,-1),step:2*n-i})).filter(row=>row.step<=index)
  return <>
    <TopLine extra={leg==='base'?'空后缀 ε':leg==='up'?'返回外层':'进入内层'}>{fig.caption}</TopLine>
    <div className="trn-dimkey">
      <span><ArrowDown size={15}/>继承类型</span>
      <span>维度</span>
      <span><ArrowUp size={15}/>综合宽度</span>
    </div>
    <div className="trn-field" style={{height:rowY(n)+23}}>
      <Ink>
        {ds.map((_,i)=><line key={i} x1={left} x2={right} y1={rowY(i)} y2={rowY(i)}
          stroke={current===String(i)?color('blue'):'var(--trn-rule)'} strokeWidth="1"
          strokeDasharray={index<2*n-i?'2 4':undefined}/>)}
        {links.map((path,i)=>{
          const step=i+Number(i<n),active=index===step
          return <Wire key={i} path={path} tone={active?'blue':index<step?'edge':'trn-traced'}
            arrow={i===n?0:.5} lit={active} flow={active} dash={index<step}/>
        })}
      </Ink>
      {Array.from({length:n+1},(_,i)=>{
        const done=index>=2*n-i
        return <div key={i}>
          <button type="button" className="trn-step" style={{...at(point(i)),...tint('blue')}} title={'进入'+(i===n?'空后缀':'第 '+(i+1)+' 维')}
            {...observe(String(i))}
            data-hot={index===i||undefined} data-used={index>=i||undefined} onClick={()=>jump(i)}>
            <code>{index>=i?type:'?'}</code>
          </button>
          <button type="button" className="trn-step trn-size" style={at(point(i,true))} {...observe(String(i))}
            title={i===n?'查看基本类型宽度':'查看第 '+(i+1)+' 维的返回值'}
            data-hot={index===2*n-i||undefined} data-used={done||undefined} onClick={()=>jump(2*n-i)}>
            <code>{done?<motion.span key={widthAt(i)} initial={!reduced&&index!==previous&&index===2*n-i?{y:7,opacity:0}:false}
              animate={{opacity:1,y:0}} transition={{delay:(i===n?.84:.51)/speed,duration:.23/speed}}>{widthAt(i)} B</motion.span>:'?'}</code>
          </button>
          <button className="trn-factor" type="button" style={at(px((left+right)/2,rowY(i)))}
            {...observe(String(i))}
            data-current={i===curr||undefined} data-queued={i>=index+1||done?undefined:true} data-done={done||undefined}
            title={i===n?'查看空后缀':ds[i]+' · '+(index<i?'进入这一维':done?'重新进入':'查看构造结果')}
            onClick={()=>jump(index>=i&&!done?2*n-i:i)}>
            {i===n?'ε':done?'× '+ds[i].slice(1,-1):ds[i]}
          </button>
        </div>
      })}
      <Ink front>{links.map((path,i)=>{
        const transition=i+Number(i<n)
        return event===transition&&<Flight key={i} path={path}
          token={i<n?type:widthAt(2*n-i+Number(i>n))} delay={i===n?.41:0} duration={i===n?.62:.58}/>
      })}
        {event>n&&event<=2*n&&<Flight path={bend(px(w/2,rowY(2*n-event)),point(2*n-event,true),true)}
          token={'×'+ds[2*n-event].slice(1,-1)} duration={.43}/>}
      </Ink>
    </div>
    <div className="trn-type">
      <span>当前类型</span><code aria-label={fig.rows[2].cells[0]}>
        {wrappers.map(({factor,step})=><motion.span key={step} data-new={step===index||undefined} data-probe={current===String(2*n-step)||undefined}
          initial={!reduced&&step>previous?{opacity:0,x:13}:false} animate={{opacity:1,x:0}}
          transition={{duration:.4/speed,delay:.2/speed}}>array({factor},</motion.span>)}
        {type}
        {wrappers.slice().reverse().map(({step})=><motion.span key={'close'+step} data-new={step===index||undefined} data-probe={current===String(2*n-step)||undefined}
          initial={!reduced&&step>previous?{opacity:0,x:-13}:false} animate={{opacity:1,x:0}}
          transition={{duration:.4/speed,delay:.2/speed}}>)</motion.span>)}
      </code>
      <span>{fig.rows[3].cells[0]} B</span>
      <span className="sr-only">待构造 {fig.rows[1].cells.join('，')}</span>
    </div>
    <Remark>{fig.footer}</Remark>
  </>
}

function Inherited({fig}:{fig:Trace}) {
  const {w,frames,index,previous,jump,values,reduced,speed}=useView()
  const {current,observe}=useProbe()
  const [input,stack,passed,symbols]=fig.rows
  const names=input.cells.slice(1,-1).filter(t=>t!==','),n=names.length
  const type=values.t, compact=w/(n+1)<70
  const tileW=Math.min(132,(w-6)/(n+Number(!compact)))
  const left=(w-(n+Number(!compact))*tileW)/2+tileW/2
  const y=compact?79:36
  const point=(i:number,below=false)=>px(left+(i+Number(!compact))*tileW,y+(below?88:0))
  const source=compact?px(left,21):point(-1)
  const first=(i:number)=>1+4*i
  const record=(i:number)=>4+4*i
  const latest=Math.max(index,previous)
  const stored=symbols.cells[0]==='—'?0:symbols.cells.length
  const paths=names.flatMap((name,i)=>[
    {step:first(i),path:bend(i?point(i-1):source,point(i),true),token:type,linked:current===type||names.indexOf(current)>=i},
    {step:record(i),path:bend(point(i),px(point(i).x,point(i,true).y+10)),token:type,linked:current===name},
  ])
  return <>
    <TopLine>
      <span className="trn-productions">
        {fig.caption?.split(/\s{2,}/).map(rule=><span key={rule}>{rule}</span>)}
      </span>
    </TopLine>
    <div className="trn-stream">
      <span>输入</span>
      {input.cells.map((token,i)=>{
        const step=frames.findIndex(f=>f.fig.kind==='trace'&&f.fig.rows[0].mark?.[0]===i)
        return <button key={i} type="button" data-hot={i===input.mark?.[0]||undefined}
          {...observe(token===type||names.includes(token)?token:'')}
          data-used={i<input.mark![0]||undefined} disabled={step<0} onClick={()=>jump(step)}
          title={'从 '+token+' 开始读取'}>{token}</button>
      })}
    </div>
    <div className="trn-field" style={{height:y+125}} data-compact={compact||undefined}>
      <Ink>{paths.map(p=>{
        const lit=current?p.linked:index===p.step
        return <Wire key={p.step} path={p.path} lit={lit} flow={index===p.step} tone={lit?'blue':index>=p.step?'trn-traced':'edge'}
          dash={index<p.step} arrow={.5}/>
      })}</Ink>
      <button className="trn-parent" style={at(source)} type="button" onClick={()=>jump(0)} title="类型说明符 T"
        data-hot={index===0||undefined} data-related={!!current||undefined} {...observe(type)}>
        <span>T</span><code>{type}</code>
      </button>
      {names.map((name,i)=>{
        const active=index>=first(i)&&index<=record(i), matched=index===record(i)-1
        const expanding=index===first(i)+1
        return <div key={name}>
          <button className="trn-list" style={at(point(i))} type="button" title={'传给第 '+(i+1)+' 个列表 L 的值'}
            {...observe(name)}
            data-hot={active||undefined} data-available={index>=first(i)||undefined}
            onClick={()=>jump(first(i))}>
            <span>L<sub>{i+1}</sub></span><code>{index>=first(i)?type:'?'}</code>
          </button>
          {(expanding||matched)&&<motion.button type="button" className="trn-action"
            style={at(px(point(i).x,y+44))} title={'执行登记动作 @ · '+name}
            onClick={()=>jump(record(i))} key={index}
            initial={!reduced&&index!==previous?{opacity:0,y:index>previous?-13:13}:false}
            animate={{opacity:1,y:0}} transition={{duration:.42/speed,ease}}>
            {matched?name:'@'}
          </motion.button>}
          <button className="trn-entry" style={at(point(i,true))} type="button" title={'查看 '+name+' 的登记动作'}
            {...observe(name)}
            data-recent={index===record(i)||undefined}
            data-hot={matched||undefined} data-saved={stored>i||undefined} onClick={()=>jump(record(i))}>
            <strong>{name}</strong>
            <motion.span key={stored>i?type:'idle'}
              initial={!reduced&&index===record(i)&&index!==previous?{opacity:0,y:-8}:false}
              animate={{opacity:1,y:0}} transition={{delay:.55/speed,duration:.29/speed}}>{stored>i?type:'—'}</motion.span>
          </button>
        </div>
      })}
      <Ink front>{paths.map(p=>latest===p.step&&<Flight key={p.step} path={p.path} token={p.token}/>)}
        {latest===frames.length-2&&names.map((name,i)=>
          (i===n-1||values.mode==='递归下降')&&<Flight key={name} path={bend(point(i),i?point(i-1):source,true)}
            token={i===n-1?'ε':''} delay={.12*(n-i-1)} duration={.45}/>)}
      </Ink>
    </div>
    <div className="trn-stream trn-stack">
      <span>{stack.label}</span>
      {stack.cells.map((key,i)=><motion.code key={i+key} initial={!reduced&&index!==previous?{x:9,opacity:0}:false}
        animate={{x:0,opacity:1}} transition={{duration:.38/speed}} data-top={stack.mark?.includes(i)||undefined}>{key}</motion.code>)}
    </div>
    <div className="trn-inherit-meta">
      <span>传递值 <b>{passed.cells[0]}</b></span><span>符号表 <b>{stored} / {n}</b></span>
    </div>
    <Remark>{fig.footer}</Remark>
  </>
}

type Instruction={line:number;command:string;target?:number;result?:boolean;pending?:boolean}
function listing(snapshot:PatchSnapshot):Instruction[] {
  const list:Instruction[]=snapshot.tests.flatMap((test,i)=>[
    {line:i*2+1,command:'if '+test.atom+' goto',target:test.yes},
    {line:i*2+2,command:'goto',target:test.no},
  ])
  for(let i=0;i<snapshot.returns;i++) list.push({line:list.length+1,command:i?'return false':'return true',result:i===0})
  if(list.some(row=>row.target===list.length+1)) list.push({line:list.length+1,command:'右侧入口',pending:true})
  return list
}
function patchData(fig:Figure|undefined) {
  return fig?.kind==='table'?(fig as Partial<PatchTable>).patch:undefined
}
const actionNames:Record<PatchSnapshot['action'],string>={
  emit:'建链',invert:'交换',join:'合并',patch:'回填',exit:'接入出口',
}

function Backpatch({patch}:{patch:PatchSnapshot}) {
  const {w,frames,index,previous,values,speed,reduced,jump}=useView()
  const group=useId()
  const [hover,setHover]=useState(0)
  const prev=patchData(frames[previous]?.fig)??patch
  const snap=index<previous?prev:patch
  const rows=listing(patch), old=listing(prev)
  const recent=index<previous?old:rows
  const narrow=w<558, tiny=w<380
  const boardW=narrow?w:Math.min(493,Math.floor(.65*w))
  const codeW=Math.min(235,Math.round(boardW*.687))
  const final=patchData(frames.at(-1)?.fig)??patch
  const maxRows=final.tests.length*2+2
  const lineH=32
  const height=Math.max(156,maxRows*lineH+16), offset=(height-lineH*maxRows)/2
  const point=(line:number)=>px(codeW-3,offset+lineH*(line-.5))
  const target=snap.action==='patch'||snap.action==='exit'?recent[snap.focus[0]-1]?.target:undefined
  const kept=rows.filter(row=>!row.target&&row.result==null&&!row.pending&&
    !patch.lists.yes.includes(row.line)&&!patch.lists.no.includes(row.line)).map(r=>r.line)
  const groups=[
    {name:'真链',ids:patch.lists.yes,tone:'green'},
    {name:'假链',ids:patch.lists.no,tone:'orange'},
    ...(kept.length?[{name:'外层保留',ids:kept,tone:'sub'}]:[]),
  ]
  const location=(line:number)=>groups.find(g=>g.ids.includes(line))
  const emitStep=(line:number)=>frames.findIndex(f=> {
    const p=patchData(f.fig)
    return p?.action==='emit'&&p.focus.includes(line)
  })
  const patchStep=(line:number)=>frames.findIndex(f=>{
    const p=patchData(f.fig)
    return (p?.action==='patch'||p?.action==='exit')&&p.focus.includes(line)
  })
  function lane({line,target}:Instruction):Curve {
    const dest=target!,a=point(line),b=point(dest)
    const reach=Math.min(.92,.17+Math.sqrt((dest-line)/14)*.72)*(boardW-codeW)
    return [a,px(a.x+1.29*reach,a.y),px(b.x+1.29*reach,b.y),b]
  }
  const highlight=rows.find(r=>r.line===hover)
  const linked=(row:Instruction)=>hover?row.line===hover||row.target===hover:patch.focus.includes(row.line)
  const routes=rows.filter(r=>r.target!=null).sort((a,b)=>
    Number(linked(a))-Number(linked(b)))
  const focus=(line:number)=>({
    onFocus:()=>setHover(line),onBlur:()=>setHover(0),
    onPointerEnter:(e:PointerEvent)=>{if(e.pointerType!=='touch')setHover(line)},onPointerLeave:()=>setHover(0),
  })
  const total=patch.tests.length*2
  const patched=routes.length
  return <>
    <TopLine extra={actionNames[patch.action]+'  '+patch.expression}>{values.source}</TopLine>
    <div className="trn-patch">
      <div className="trn-codeboard" style={{width:boardW,height}}>
        {Array.from({length:maxRows-rows.length},(_,i)=>{
          const line=rows.length+i+1
          const step=line<=maxRows-2?emitStep(line):frames.length-(maxRows-line)-1
          return <button type="button" key={line} className="trn-pending"
            style={{top:point(line).y-lineH/2+1,width:codeW-4,height:lineH-2}}
            title={'查看第 '+line+' 行的生成过程'} aria-label={'查看第 '+line+' 行的生成过程'}
            onClick={()=>jump(step)} disabled={step<0}>
            {pad(line)}<span/>{i===0&&<small>待生成</small>}
          </button>
        })}
        <Ink>
          {routes.map(r=>{
            const active=linked(r)
            const path=lane(r)
            const tone=active?'blue':'edge'
            return <g key={r.line}>
              <Wire path={path} lit={active} tone={tone} arrow={0}/>
              <path d={'M'+(codeW+4)+' '+(point(r.target!).y-3.5)+' l-6 3.5 6 3.5'} fill="none" stroke={color(tone)} strokeWidth={active?1.9:1.35} strokeLinecap="round" strokeLinejoin="round"/>
            </g>
          })}
        </Ink>
        {rows.map(row=>{
          const {line,command,target:dest,result,pending}=row
          const chain=location(line)
          const active=patch.focus.includes(line)
          const mark=linked(row)||highlight?.target===line
          const receiving=hover?highlight?.target===line:rows.some(r=>r.target===line&&linked(r))
          const atom=line%2&&!pending&&result==null?patch.tests[Math.floor((line-1)/2)]?.atom:undefined
          const first=emitStep(line)
          const to=pending?index+1:result!=null?frames.length-(result?2:1):dest?patchStep(line):first
          const tip='第 '+line+' 行 · '+command+(result!=null||pending?'':' '+(dest??'?'))+
            (chain?' · '+chain.name:'')+(dest?' · 查看回填':'')
          const tone=mark?'blue':result!=null?result?'green':'orange':chain?.tone??'sub'
          return <button type="button" key={line} className="trn-op"
            data-hot={mark||undefined} data-ghost={pending||undefined} data-filled={dest!=null||undefined}
            data-receiving={receiving||undefined}
            data-pair={line%2?'first':'second'} data-return={result!=null||undefined}
            style={{...tint(tone),top:point(line).y-lineH/2+1,width:codeW-4,height:lineH-2}}
            title={tip} aria-label={tip} disabled={to<0||to>=frames.length} onClick={()=>jump(to)} {...focus(line)}>
            <span>{pad(line)}</span>
            <motion.code key={command} initial={reduced||index===previous?false:{x:-6,opacity:0}}
              animate={{x:0,opacity:1}} transition={{duration:.28/speed,ease}}>
              {atom?<>if <em>{atom}</em> goto</>:command}
            </motion.code>
            {result==null&&!pending&&<motion.b key={dest??'blank'}
              data-new={active&&!!dest||undefined}
              initial={!reduced&&active&&dest&&index>previous?{opacity:0,x:6}:false}
              animate={{opacity:1,x:0}} transition={{duration:.2/speed,delay:.68/speed}}>
              {dest??'?'}
            </motion.b>}
          </button>
        })}
        <Ink front>{target!=null&&recent.filter(r=>snap.focus.includes(r.line)&&r.target===target).map((r,i)=>{
          if(target>maxRows)return null
          const [a,b,c,d]=lane(r)
          return <Flight key={r.line} path={[d,c,b,px(a.x-24,a.y)]} token={String(target)} delay={.06*i}/>
        })}</Ink>
      </div>
      <div className="trn-chains">
        <LayoutGroup id={group}>
          {groups.map(({name,tone,ids})=><div className="trn-chain" key={name} style={tint(tone)}>
            <div><span>{name}</span><code>{ids.length}</code></div>
            <div className="trn-members">{!ids.length?<span>∅</span>:ids.map(line=>{
              const to=emitStep(line)
              return <motion.button type="button" key={line} title={'查看第 '+line+' 行的生成过程'}
                aria-label={'查看第 '+line+' 行的生成过程'} data-hover={line===hover||undefined}
                layoutId={reduced?undefined:'pending-'+line} layout={reduced?false:'position'}
                initial={!reduced&&previous!==index?{opacity:0}:false}
                animate={{opacity:1}} transition={{duration:.5/speed,ease}}
                onClick={()=>jump(to)} disabled={to<0} {...focus(line)}>{pad(line)}</motion.button>
            })}</div>
          </div>)}
        </LayoutGroup>
      </div>
    </div>
    <div className="trn-outcome">
      <Remark>{patch.action==='invert'?'只交换链，指令不变':narrow&&tiny?'链中存放行号':'链中存放待填目标的指令行号'}</Remark>
      <span>{patched===total?'目标已填满':'已回填  '+patched+' / '+total}</span>
    </div>
  </>
}

function numbered(fig:Figure|undefined) {
  return fig?.kind==='graph'?(fig as Partial<NumberedGraph>).numbering:undefined
}

function TranslationPair({source,dag}:{source:Graph;dag:boolean}) {
  const {fig,frames,index,previous,values,w,jump,reduced,speed}=useView()
  const {current,observe}=useProbe()
  const last=frames.at(-1)!.fig
  const finalGraph=dag?fromGraph(last):undefined
  const finalTable=!dag&&last.kind==='table'?last:undefined
  const now=fig.kind==='table'?fig:undefined
  const numberedNow=numbered(fig)??[], numbering=numbered(last)??[]
  const hot=numberedNow.at(-1)
  const event=Math.max(index,previous)-1
  const ops=source.nodes.filter(n=>n.shape==='circle')
  const res=(i:number)=>values.mode==='四元式'?'t'+(i+1):'('+i+')'
  const folded=dag?finalGraph:undefined
  const single=!dag&&!ops.length
  const stacked=w<596
  const small=w<400||!stacked&&w<790
  const h=new Set(source.nodes.map(n=>n.y)).size
  const height=h===4?(small?252:268):h===3?(small?196:223):h===2?163:138
  const tableH=finalTable?39+finalTable.data.length*36+Number(values.mode==='间接三元式')*35:0
  const sideHeight=dag?height:tableH
  const sideW=single?0:stacked?w:Math.floor(w*.483)
  const mainW=single||stacked?w:w-sideW-24
  const sideX=stacked?0:w-sideW
  const sideY=stacked?height+45:28+Math.max(0,height-sideHeight)/2
  const mainY=28+(stacked?0:Math.max(0,sideHeight-height)/2)
  const a=treePoints(source,0,mainY,mainW,height)
  const b=folded?treePoints(folded,sideX,sideY,sideW,height):{}
  const leftFooter=fig.kind==='graph'?fig.footer:now?.footer
  const preset=values.source??source.caption
  const extra=dag?fig.kind==='graph'?fig.caption?.slice((source.caption??'').length).trim():'':values.mode
  const transfer=dag?numbering[event]?.occurrence:ops[event]?.id
  const dest=dag?b[numbering[event]?.number]:px(sideX+sideW*(values.mode==='四元式'?.9:.125),sideY+54+36*event)
  const token=dag?'#'+numbering[event]?.number:res(event)
  const currentDag=dag&&fig.kind==='graph'&&index?fig:undefined
  const isThere=(key:string)=>!!currentDag?.nodes.some(n=>n.id===key)
  const valueKey=(id:string)=>{
    const assigned=numberedNow.find(n=>n.occurrence===id)
    return assigned?'#'+assigned.number:id
  }
  const match=ops.findIndex(op=>op.id===current)
  const linked=(from:string,to:string)=>current===from||current===to
  const room=small?21:24
  return <>
    <TopLine extra={extra}>{preset}</TopLine>
    <div className="trn-field" style={{height:stacked&&!single?height+sideHeight+50:Math.max(height,sideHeight)+31}}>
      <div className="trn-side-label" style={{top:0,width:mainW}}>语法树</div>
      {!single&&<div className="trn-side-label" style={{top:stacked?height+23:0,left:sideX,width:sideW}}>
        {dag?'共享结点的 DAG':'运算记录'}
      </div>}
      {!stacked&&!single&&<div className="trn-divider" style={{left:sideX-12}}/>}
      <Ink>
        {source.edges.map((e,i)=>{
          const step=dag?source.nodes.findIndex(n=>n.id===e.from)+1:ops.findIndex(n=>n.id===e.from)+1
          const active=current?linked(valueKey(e.from),valueKey(e.to)):index===step
          return <Wire key={i} path={treeWire(a[e.from],a[e.to],dag,room)}
            lit={active} flow={index===step} tone={active?'blue':index>step?'trn-traced':'edge'}/>
        })}
        {folded?.edges.map((e,i)=>{
          const live=isThere(e.from)
          const selected=current?live&&linked('#'+e.from,'#'+e.to):e.from===hot?.number
          const start=b[e.from],end=b[e.to]
          const path=treeWire(start,end,true,room)
          if(e.bend){
            const shift=Math.min(37,sideW*.08)*Math.sign(e.bend)
            path[1].x+=shift
            path[2].x+=shift
          }
          return <Wire key={'dag'+i} path={path} lit={selected} flow={e.from===hot?.number}
            tone={selected?'blue':live?'trn-traced':'edge'} dash={!live} arrow={live?.5:0}/>
        })}
      </Ink>
      {source.nodes.map((n,i)=>{
        const order=dag?i:ops.findIndex(op=>op.id===n.id)
        const done=order>=0&&index>order
        const note=dag?numberedNow[i]?'#'+numberedNow[i].number:'?':order<0?undefined:done?res(order):'?'
        const active=(order>=0&&order===index-1)||!dag&&index===frames.length-1&&n.id===source.nodes.at(-1)!.id
        const destStep=order>=0?order+1:ops.findIndex(op=>source.edges.some(e=>e.from===op.id&&e.to===n.id))+1
        return <Spot point={a[n.id]} key={n.id} small={small} node={{...n,active,done,note}}
          probe={observe(valueKey(n.id))} jumpTo={single?1:destStep}
          related={dag?hot?.reused&&numberedNow[i]?.number===hot.number:source.edges.some(e=>e.from===current&&e.to===n.id)}/>
      })}
      {folded?.nodes.map(n=>{
        const live=isThere(n.id)
        const active=n.id===hot?.number
        const target=numbering.findIndex(r=>r.number===n.id)+1
        return <Spot key={'target'+n.id} node={{...n,label:live?n.label:'·',note:live?n.note:undefined,done:live,active}}
          quiet={!live} small={small} point={b[n.id]} jumpTo={target}
          probe={observe('#'+n.id)}
          caption={live?'值编号 #'+n.id+' · '+n.label:'查看这个结点的建立过程'}
          wait={active&&index>previous?.64:0}/>
      })}
      {finalTable&&<div className="trn-records" style={{left:sideX,width:sideW,top:sideY}}>
        <div className="trn-record" data-head="true" style={{gridTemplateColumns:'repeat('+finalTable.head.length+',1fr)'}}>
          {finalTable.head.map(head=><span key={head}>{head}</span>)}
        </div>
        {finalTable.data.map((row,i)=>{
          const shown=!!now?.data[i]
          return <button key={i} type="button" className="trn-record" data-hot={now?.row===i||undefined}
            {...observe(ops[i].id)}
            data-blank={shown?undefined:true} onClick={()=>jump(i+1)} title={'查看记录 '+i+' 的生成过程'}
            style={{gridTemplateColumns:'repeat('+row.length+',1fr)'}}>
            {row.map((v,j)=><motion.span key={j+(shown?'shown':'empty')}
              data-reference={shown&&((match>=0&&v===res(match))||((j===2||j===3)&&source.edges.filter(e=>e.from===ops[i].id)[j-2]?.to===current))||undefined}
              initial={!reduced&&i===event&&shown&&index>previous?{opacity:0,x:-9}:false}
              animate={{x:0,opacity:1}} transition={{duration:.3/speed,delay:(.22+j*.08)/speed}}>
              {j===0||shown?v:'·'}
            </motion.span>)}
          </button>
        })}
        {values.mode==='间接三元式'&&<code>{now?.caption??'执行指针  ∅'}</code>}
      </div>}
      {transfer&&dest&&<Ink front>
        <Flight path={bend(a[transfer],dest,!stacked)} token={token}/>
      </Ink>}
    </div>
    <Remark>{leftFooter??(dag?'按后序分配值编号':'等待两个操作数')}</Remark>
  </>
}

type Field={name:string;type:string;size:number;align:number;offset:number;pad:number}
function RecordLayout({fig,last}:{fig:Table;last:Table}) {
  const {w,index,previous,frames,reduced,speed,jump}=useView()
  const {current,observe}=useProbe()
  const fields:Field[]=last.data.map(([name,type,size,align,offset,pad])=>
    ({name,type,size:+size,align:+align,offset:+offset,pad:+pad}))
  const tail=fields.at(-1)!
  const end=tail.offset+tail.size
  const alignment=Math.max(...fields.map(f=>f.align))
  const total=Math.ceil(end/alignment)*alignment
  const done=index===frames.length-1
  const visible=done?total:fields[index].offset+fields[index].size
  const cols=8, rows=Math.ceil(total/cols)
  const stacked=w<620
  const tableW=stacked?w:Math.floor(w*.49)
  const boardW=stacked?w:w-tableW-18
  const cellW=Math.min(53,(boardW-42)/cols)
  const cellH=Math.min(rows<4?56:42,cellW*1.19)
  const gridW=cols*cellW, offsetX=(boardW-gridW+29)/2
  const tableH=35+fields.length*34
  const gridH=32+rows*cellH
  const start=stacked?0:(Math.max(tableH,gridH)-gridH)/2
  const tableY=stacked?gridH+12:(Math.max(tableH,gridH)-tableH)/2
  const tableX=stacked?0:w-tableW
  const event=Math.max(previous,index)
  const point=(i:number)=>px(offsetX+(i%cols+.5)*cellW,start+29+(Math.floor(i/cols)+.5)*cellH)
  const grid='1.1fr 1.2fr repeat(4,.87fr)'
  return <>
    <TopLine extra={<><i className="trn-crosshatch"/>填充字节</>}>{fig.caption}</TopLine>
    <div className="trn-field" style={{height:stacked?gridH+12+tableH:Math.max(gridH,tableH)}}>
      {Array.from({length:cols},(_,i)=><span key={i} style={at(px(point(i).x,start+13))} className="trn-ruler">+{i}</span>)}
      {Array.from({length:rows},(_,i)=><span key={i} className="trn-ruler trn-address" style={at(px(offsetX-20,point(i*cols).y))}>{pad(i*cols)}</span>)}
      {Array.from({length:total},(_,i)=>{
        const field=fields.findIndex(f=>f.offset<=i&&i<f.offset+f.size)
        const owner=field<0?fields.findIndex(f=>i<f.offset):field
        const step=owner<0?frames.length-1:owner
        const shown=i<visible, blank=field<0
        const tip='偏移 '+i+' · '+(blank?i>=end?'尾部填充':'对齐填充':fields[field].name+' · '+fields[field].type)
        const wait=i-(owner<0?end:fields[owner].offset-fields[owner].pad)
        return <button type="button" key={i} title={tip} aria-label={tip}
          {...observe(String(step))}
          style={{...at(point(i)),width:cellW-1,height:cellH-3}}
          className="trn-byte" data-hot={step===index||undefined} data-empty={!shown||undefined}
          data-pad={shown&&blank||undefined} onClick={()=>jump(step)}>
          {shown&&<motion.span initial={!reduced&&index===step&&index>previous?{scaleX:.1,opacity:0}:false}
            animate={{scaleX:1,opacity:1}} transition={{duration:.29/speed,delay:(.28+.046*wait)/speed,ease}}/>}
        </button>
      })}
      {fields.slice(0,fig.data.length).flatMap(({name,size,offset},i)=>{
        const span=Math.min(size,cols-offset%cols)
        return [span,size-span].filter(Boolean).map((length,k)=>{
          const start=point(offset+k*span)
          return <motion.span key={name+'-'+k} aria-hidden="true" className="trn-byte-label"
            data-current={index===i||undefined} data-probe={current===String(i)||undefined}
            initial={!reduced&&index===i&&index>previous?{opacity:0,y:-6}:false}
            animate={{opacity:1,y:0}} transition={{duration:.24/speed,delay:.58/speed}}
            style={{left:start.x+(length-1)*cellW/2,top:start.y,maxWidth:length*cellW-5}}>
            {name}
          </motion.span>
        })
      })}
      <div className="trn-fields" style={{top:tableY,left:tableX,width:tableW}}>
        <div className="trn-record" data-head="true" style={{gridTemplateColumns:grid}}>
          {last.head.map(name=><span key={name}>{name}</span>)}
        </div>
        {last.data.map((row,i)=><button key={i} className="trn-record" type="button" style={{gridTemplateColumns:grid}}
          {...observe(String(i))}
          onClick={()=>jump(i)} title={'查看字段 '+row[0]+' 的布局'} data-hot={fig.row===i||undefined} data-blank={i>index||undefined}>
          {row.map((value,j)=><span key={j}>{i<=index||j<2?value:'·'}</span>)}
        </button>)}
      </div>
      {fields[event]&&<Ink front>
        <Flight path={bend(px(tableX+30,tableY+52+event*34),point(fields[event].offset),!stacked)} token={fields[event].name}
          duration={.63}/>
      </Ink>}
    </div>
    <Remark>{fig.footer}</Remark>
  </>
}

function Illustration() {
  const {fig,id,frames,fallback}=useView()
  const first=frames[0]?.fig, last=frames.at(-1)?.fig
  if(id==='6.7'){
    const patch=patchData(fig)
    if(patch)return <Backpatch patch={patch}/>
  }
  if(id==='5.2'&&fig.kind==='graph')return <Dependencies fig={fig}/>
  if(id==='5.3'&&fig.kind==='trace')return <Dimensions fig={fig}/>
  if(id==='5.5'&&fig.kind==='trace')return <Inherited fig={fig}/>
  if((id==='6.1'||id==='6.2')&&first?.kind==='graph'&&(id!=='6.1'||numbered(last)))
    return <TranslationPair source={first} dag={id==='6.1'}/>
  if(id==='6.3'&&fig.kind==='table'&&last?.kind==='table')return <RecordLayout fig={fig} last={last}/>
  if(['5.1','5.4','6.5','6.6'].includes(id)&&fig.kind==='graph')return <Expression fig={fig}/>
  return fallback
}

export default function Translation(props:VisualProps) {
  const {ref,width:w}=useBoardWidth(700)
  return <div className="trn" ref={ref} data-reduced={props.reduced||undefined}
    style={{'--trn-time':(.26/props.speed)+'s'} as CSSProperties}>
    <View.Provider value={{...props,w}}>
      <MotionConfig reducedMotion={props.reduced?'always':'never'}>
        {w>0&&<Illustration key={props.id+JSON.stringify(props.values)}/>}
      </MotionConfig>
    </View.Provider>
  </div>
}
