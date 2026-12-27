import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import type { Edge, Figure } from '@/lab/model'
import type { HeapGraph } from '@/lab/middle/collection'
import type { VisualProps } from './types'
import './Garbage.css'

type Op = HeapGraph['heap']['op']
type Trace = Extract<Op,{kind:'trace'}>
type Point = {x:number; y:number}
type Layout = {width:number; height:number; radius:number; centers:Record<string,Point>}
type Board = {
  graph:HeapGraph
  previous:HeapGraph
  index:number
  reverse:boolean
  time:number
  focus:string
  pinned:string
  preview:(id:string)=>void
  inspect:(id:string)=>void
}
const names = ['A','B','C','D','E']
const address = (id:string) => names.indexOf(id)+10
const position = (n:number) => (20*n)+'%'
const count = (ids:string[],id:string) => ids.filter(x=>x===id).length
const field = (e:Edge) => e.from+e.to
const hot = (g:HeapGraph) => g.nodes.find(n=>n.active)?.id
const tween = (seconds:number,delay=0) => ({duration:seconds,delay,ease:[.2,.7,.24,1] as const})
const travel = (seconds:number,delay=0) => ({duration:seconds,delay,ease:[.45,0,.27,1] as const})
function probe(board:Board,id:string) {
  return {
    'aria-pressed':board.pinned===id,
    onPointerEnter:(event:React.PointerEvent)=>{if(event.pointerType!=='touch')board.preview(id)},
    onPointerLeave:()=>board.preview(''),
    onFocus:(event:React.FocusEvent)=>{if(event.currentTarget.matches(':focus-visible'))board.preview(id)},
    onBlur:()=>board.preview(''),
    onClick:()=>board.inspect(id),
  }
}
function isHeap(fig?:Figure):fig is HeapGraph {
  if(fig?.kind!=='graph'||!('heap' in fig))return false
  const snapshot=(fig as HeapGraph).heap
  return !!snapshot?.op&&['reference','trace','young','cache'].includes(snapshot.op.kind)
    &&fig.nodes.length===5&&names.every(id=>fig.nodes.some(n=>n.id===id))
    &&fig.edges.every(e=>names.includes(e.from)&&names.includes(e.to)&&e.from!==e.to)
}

function layout(width:number,height:number,kind:Op['kind']):Layout {
  const radius=Math.floor(Math.min(43,Math.max(29,width*.093),(height-(kind==='young'?89:72))/4))
  const left=Math.max(radius+12,width*.135), middle=width*.485, right=width-left
  const top=radius+17+(kind==='young'?20:0), bottom=height-radius-18, mid=(top+bottom)/2
  const points=kind==='young'
    ? [[width*.19,top],[width*.19,bottom],[width*.564,top],[right,mid],[width*.564,bottom]]
    : kind==='trace'
    ? [[left,mid],[middle,top],[middle,bottom],[right,top],[right,bottom]]
    : kind==='cache'
    ? [[left,mid],[middle,top],[right,top],[right,bottom],[middle,bottom]]
    : [[left,mid],[middle,top],[right,top],[middle,bottom],[right,bottom]]
  return {width,height,radius,centers:Object.fromEntries(points.map(([x,y],i)=>[names[i],{x,y}]))}
}

function quadratic(a:Point,b:Point,c:Point,t:number) {
  const u=1-t
  return {x:u*u*a.x+2*u*t*b.x+t*t*c.x,y:u*u*a.y+2*u*t*b.y+t*t*c.y}
}

// Route user-defined edges around the other objects. Clip against the circle
// or the rounded root square, leaving space for a fixed-size arrowhead.
function route(g:HeapGraph,box:Layout,e:Edge){
  const {centers,radius:r,width,height}=box
  const a=centers[e.from],c=centers[e.to],dx=c.x-a.x,dy=c.y-a.y,d=Math.hypot(dx,dy)
  const pair=g.edges.some(v=>v.from===e.to&&v.to===e.from)
  const others=names.filter(x=>x!==e.from&&x!==e.to).map(x=>centers[x])
  let cost=Infinity,b:Point=a
  // The two long back-edges must both pass through the center gap, at
  // different offsets. Bending them outward would cross the middle nodes.
  const long=pair&&g.heap.op.kind!=='young'&&Math.abs(dx)>width*.55
  const bends=long?[-Math.sign(dy)*(dx>0?.94:1.68)]
    :pair?[1.55,1.18,2.2,3.25,.82]:[0,1,-1,1.8,-1.8,2.8,-2.8]
  for(const k of bends){
    const p={x:a.x+dx/2-dy*k*r/d,y:a.y+dy/2+dx*k*r/d}
    let score=0
    for(let step=1;step<16;step++){
      const v=quadratic(a,p,c,step/16)
      score+=Math.max(0,5-Math.min(v.x,width-v.x,v.y,height-v.y))*4
      for(const o of others)score+=Math.max(0,r+13-Math.hypot(o.x-v.x,o.y-v.y))
    }
    if(score<cost){cost=score;b=p}
    if(!cost)break
  }
  function boundary(id:string,start:number,end:number,margin:number) {
    const o=centers[id],power=g.heap.roots.includes(id)?3.5:2
    for(let i=0;i<12;i++){
      const t=(start+end)/2, p=quadratic(a,b,c,t)
      const norm=(Math.abs(p.x-o.x)**power+Math.abs(p.y-o.y)**power)**(1/power)
      if(norm<r+margin)start=t
      else end=t
    }
    return end
  }
  const t0=boundary(e.from,0,1,3),t1=boundary(e.to,1,0,6)
  const point=(t:number)=>quadratic(a,b,c,t0+t*(t1-t0))
  const start=point(0),middle=point(.5),end=point(1)
  const control={x:2*middle.x-(start.x+end.x)/2,y:2*middle.y-(start.y+end.y)/2}
  return {point,path:'M '+start.x+' '+start.y+' Q '+control.x+' '+control.y+' '+end.x+' '+end.y}
}

function mark(op:Op,id:string) {
  if(op.kind==='trace')return op.black.includes(id)?'black':op.queue.includes(id)?'grey':'white'
  if(op.kind==='young'&&op.danger.includes(id))return 'danger'
  if(op.kind==='young'&&'AB'.includes(id)||op.kind==='cache'&&id==='A')return 'special'
  if(op.kind==='reference'&&op.counting)return op.reachable.includes(id)?'count':'stranded'
  return op.marked.includes(id)?'live':'white'
}

const colors={wire:'var(--gcv-wire)',hot:'var(--blue)',live:'var(--gcv-traced)',alert:'var(--red)'}

// A copied object can already live at its new address while another incoming
// slot still contains the old address. Label those slots individually.
function PointerLabels({board,box}:{board:Board;box:Layout}){
  const {graph:g,focus,time}=board
  const {op}=g.heap
  if(op.kind!=='trace'||op.method==='sweep'||op.phase==='collect')return null
  const placed:Point[]=[]
  return [...g.edges].sort((a,b)=>Number(!!b.active)-Number(!!a.active)).map(e=>{
    const key=field(e),next=op.forwarding[e.to],old=address(e.to)
    if(!op.addresses[e.from]||!next||next===old)return null
    const updated=op.redirected.includes(key)
    if(focus?!key.includes(focus):!e.active&&updated)return null
    const {x,y}=route(g,box,e).point(.47)
    if(x<23||x>box.width-23||y<12||y>box.height-12||
      Object.values(box.centers).some(o=>Math.abs(o.x-x)<box.radius+28&&Math.abs(o.y-y)<box.radius+21)||
      placed.some(o=>Math.abs(o.x-x)<46&&Math.abs(o.y-y)<26))return null
    placed.push({x,y})
    const addr=updated?next:old
    return <g key={key} transform={'translate('+x+','+y+')'} color={updated?'var(--blue)':'var(--orange)'}>
      <rect x="-18" y="-9" width="36" height="18" fill="var(--gcv-surface)"/>
      <AnimatePresence initial={false}>
        <motion.g key={addr} initial={time?{y:-4,opacity:0}:false} animate={{y:0,opacity:1}} exit={{y:4,opacity:0}} transition={tween(time*.3)}>
          <text y="4.5" fill="currentColor" textAnchor="middle" fontSize="12.5" fontFamily="var(--mono)" fontWeight="650">@{addr}</text>
        </motion.g>
      </AnimatePresence>
    </g>
  })
}

// Draw the traversed portion of the actual Bézier curve. Moving its marker
// with the endpoint keeps the pointer tangent to the wire, even in a cycle.
function strokeFrames(point:(t:number)=>Point,fromEnd:boolean){
  return Array.from({length:19},(_,i)=>{
    const t=i/18
    const a=point(fromEnd?1:0),b=point(fromEnd?1-t/2:t/2),c=point(fromEnd?1-t:t)
    return 'M '+a.x+' '+a.y+' Q '+(2*b.x-(a.x+c.x)/2)+' '+(2*b.y-(a.y+c.y)/2)+' '+c.x+' '+c.y
  })
}

function BarrierGate({board,box}:{board:Board;box:Layout}){
  const {graph:g,time}=board
  const {op}=g.heap
  if(op.kind!=='young'||op.phase==='prepare')return null
  const edge=g.edges.find(e=>field(e)===op.write)
  if(!edge)return null
  const {point}=route(g,box,edge)
  const x=box.width*.375
  let lo=0,hi=1
  for(let i=0;i<12;i++){
    const t=(lo+hi)/2
    if(point(t).x<x)lo=t
    else hi=t
  }
  const y=point(hi).y
  const missed=op.phase!=='write'&&!op.remembered
  return <g transform={'translate('+x+','+y+')'} color={missed?'var(--red)':'var(--blue)'}>
    <rect x="-5" y="-5" width="10" height="10" strokeWidth="1.5" fill="var(--gcv-surface)" stroke="currentColor"/>
    {missed?<path d="M -3 3 L 3 -3" stroke="currentColor" strokeWidth="1.5"/>:
      <motion.rect x="-3" y="-3" width="6" height="6" fill="currentColor" initial={false}
        animate={{scale:op.remembered?1:0}} transition={tween(time*.28)}/>}
  </g>
}

function Wires({board,box}:{board:Board;box:Layout}) {
  const uid='gc'+useId().replace(/[^a-zA-Z0-9_-]/g,'')
  const {graph:g,previous,index,time,reverse,focus}=board
  const {op}=g.heap
  const edges=[...g.edges,...previous.edges.filter(p=>!g.edges.some(e=>field(p)===field(e)))]
  const active=reverse?previous.heap.pointer:g.heap.pointer
  return <svg className="gcv-lines" width={box.width} height={box.height} aria-hidden="true">
    <defs>{Object.entries(colors).map(([id,color])=><marker id={uid+id} key={id} markerWidth="10" markerHeight="10" viewBox="0 0 10 10" refX="8.5" refY="5" markerUnits="userSpaceOnUse" orient="auto">
      <path fill="none" stroke={color} strokeWidth={id==='hot'?2:1.55} strokeLinecap="round" strokeLinejoin="round" d="M2 1.5 8.5 5 2 8.5"/>
    </marker>)}</defs>
    {edges.sort((a,b)=>Number(!!b.dashed)-Number(!!a.dashed)||Number(!!a.active)-Number(!!b.active)).map(e=>{
      const key=field(e),removed=!g.edges.includes(e),fresh=!previous.edges.some(v=>field(v)===key)
      const {path,point}=route(removed?previous:g,box,e)
      const selected=focus?key.includes(focus):!!e.active
      const risk=op.kind==='young'&&op.phase==='risk'&&key===op.write
      const retained=op.kind==='trace'?op.redirected.includes(key)||op.black.includes(e.from)&&op.method!=='copy'
        :op.kind==='reference'&&op.counting?op.reachable.includes(e.from)
        :op.marked.includes(e.from)&&op.marked.includes(e.to)
      const tone=risk?'alert':selected?'hot':retained&&!e.dashed?'live':'wire'
      const changed=time>0&&previous!==g
      const traversal=changed&&key===active&&!fresh&&!removed
      const shape=changed&&(removed||fresh)?strokeFrames(point,false):null
      const trail=traversal?strokeFrames(point,reverse):null
      const keepTrail=!!trail&&!reverse&&!!e.active
      const baseTone=keepTrail&&!focus?'wire':tone
      const start=point(0),dash=e.dashed?'5 5':undefined
      return <g key={key} opacity={focus&&!selected?.26:1}>
        {!removed&&<path d={path} fill="none" stroke="var(--gcv-surface)" strokeWidth={selected?5.5:4.5}/>}
        <motion.path key={shape?index:'steady'} fill="none" stroke={colors[baseTone]} strokeWidth={selected&&baseTone===tone?2:1.45}
          strokeLinecap="round" strokeDasharray={dash} markerEnd={'url(#'+uid+baseTone+')'}
          initial={shape?{d:removed?path:shape[0],opacity:1}:false}
          animate={{d:shape?(removed?[...shape].reverse():shape):path,opacity:removed?0:1}}
          transition={{duration:time*.52,ease:'linear',opacity:{duration:time*.16,delay:time*.36}}}/>
        {!removed&&<circle cx={start.x} cy={start.y} r={selected?2.4:1.9} fill={colors[tone]}/>}
        {trail&&<motion.path key={'walk'+index} fill="none" visibility={focus?'hidden':'visible'} stroke={colors[risk?'alert':'hot']} strokeWidth={2.1}
          strokeDasharray={dash} markerEnd={'url(#'+uid+(risk?'alert':'hot')+')'}
          initial={{d:trail[0],opacity:0}} animate={{d:trail,opacity:[0,1,1,keepTrail?1:0]}}
          transition={{duration:time*.58,ease:'linear',opacity:{duration:time*.63,times:[0,.08,.85,1]}}}/>}
      </g>
    })}
    <BarrierGate board={board} box={box}/>
    <PointerLabels board={board} box={box}/>
  </svg>
}

function ObjectMap({board}:{board:Board}){
  const holder=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({width:400,height:260})
  useLayoutEffect(()=>{
    const element=holder.current!
    const measure=()=>{
      const {clientWidth:width,clientHeight:height}=element
      if(width&&height)setSize(v=>v.width===width&&v.height===height?v:{width,height})
    }
    measure()
    const ro=new ResizeObserver(measure)
    ro.observe(element)
    return ()=>ro.disconnect()
  },[])
  const {graph:g,previous,focus,time}=board
  const {roots,erased,op}=g.heap
  const box=layout(size.width,size.height,op.kind)
  const {centers,radius:r}=box
  return <div className="gcv-map" ref={holder} role="group" aria-label={g.caption} style={{'--gcv-r':r+'px'} as CSSProperties}>
    {op.kind==='young'&&<div className="gcv-zones"><span>老年代</span><span>年轻代</span></div>}
    <Wires board={board} box={box}/>
    {g.nodes.map(n=>{
      const id=n.id,{x,y}=centers[id],root=count(roots,id),gone=erased.includes(id)
      const previousNote=previous.nodes.find(v=>v.id===id)?.note
      const highlighted=focus?focus===id:!!n.active
      const note=n.note==='误回收风险'?'误收风险':n.note?.replace('年轻 · ','')
      const sweep=op.kind==='trace'&&op.method==='sweep'
      const wait=sweep?time*.18*names.indexOf(id):0
      const pin=y<box.height*.38?'top':y>box.height*.62?'bottom':x>box.width*.6?'right':'left'
      const related=focus&&g.edges.some(e=>field(e)===focus+id||field(e)===id+focus)
      return <button key={id} type="button" className="gcv-object" style={{left:x-r,top:y-r}} {...probe(board,id)}
        data-root={!!root} data-hot={highlighted} data-mark={n.tone==='rose'?'danger':mark(op,id)} data-gone={gone}
        data-dim={!!focus&&!highlighted&&!related} aria-label={'检查对象 '+id+'，'+n.note+(root?'，根引用 '+root+' 个':'')}
        title={id+' · '+n.note+'，点击查看引用'}>
        {gone&&<motion.span className="gcv-vacancy" initial={time&&previous!==g?{opacity:0}:false}
          animate={{opacity:1}} transition={tween(time*.28,wait)}><b>{id}</b>已释放</motion.span>}
        <AnimatePresence initial={false}>
          {!gone&&<motion.span className="gcv-body" key="body" initial={time?{opacity:0,scale:.86}:false}
            animate={{opacity:1,scale:1}} exit={{opacity:0,scale:.86,transition:tween(time*.3,wait)}} transition={tween(time*.36)}>
            <b>{n.label}</b>
            <motion.span key={n.note} initial={time&&previousNote!==n.note?{y:-5,opacity:.2}:false} animate={{y:0,opacity:1}}
              transition={tween(time*.34,time*.18)}>{note}</motion.span>
          </motion.span>}
          {!!root&&<motion.span key={'root'+root} className="gcv-root-pin" data-pin={pin} initial={time?{y:-12,opacity:0}:false} animate={{y:0,opacity:1}}
            exit={{y:-12,opacity:0}} transition={tween(time*.38)}>根{root>1?'×'+root:''}</motion.span>}
        </AnimatePresence>
      </button>
    })}
  </div>
}

// A pointer slot is physically distinct from the object. Cutting the wire can
// leave that object alive through a second root, a cycle or another client.
function Cable({left,right,cut,weak=false,waiting=false,time}:{
  left:string;right:string;cut:boolean;weak?:boolean;waiting?:boolean;time:number
}){
  const open=cut||waiting
  return <div className="gcv-cable" data-weak={weak} data-open={open} data-wait={waiting}>
    <b>{left}</b>
    <div>
      <svg width="100%" height="34" viewBox="0 0 140 34" preserveAspectRatio="none" aria-hidden="true">
        <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={weak?'5 4':undefined}
          vectorEffect="non-scaling-stroke" d="M 0 19 H 56 M 84 19 H 138"/>
        <motion.path initial={false} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
          vectorEffect="non-scaling-stroke" strokeDasharray={weak?'5 4':undefined}
          animate={{d:open?'M 56 19 L 79 4':'M 56 19 L 84 19'}} transition={travel(time*.39)}/>
      </svg>
      <i/><i/>
      {!open&&<span className="gcv-tip"/>}
    </div>
    <b><motion.span key={right} initial={time?{y:-5,opacity:0}:false} animate={{y:0,opacity:1}} transition={tween(time*.3)}>{right}</motion.span></b>
  </div>
}

function References({board,op}:{board:Board;op:Extract<Op,{kind:'reference'}>}){
  const {graph:g,focus,time}=board
  return <div className="gcv-ledger">
    <div className="gcv-cut">
      <Cable left="根" right="A" cut={op.cut} time={time}/>
      <span data-cut={op.cut}>{op.cut?'已断开':'准备断开'}</span>
    </div>
    <div className="gcv-account gcv-columns"><span>对象</span><span>根</span><span>入边</span><span>计数</span><span>{op.counting?'从根可达':'追踪结果'}</span></div>
    {g.nodes.map(n=>{
      const id=n.id,gone=g.heap.erased.includes(id)
      const roots=count(g.heap.roots,id),incoming=g.edges.filter(e=>e.to===id).length
      const reached=op.reachable.includes(id),marked=op.marked.includes(id)
      const label=gone?'已释放':op.counting?reached?'是':'否':marked?'已标记':'未标记'
      const warning=op.counting&&!reached&&roots+incoming>0&&!gone
      return <button type="button" className="gcv-account" key={id} data-hot={focus?focus===id:n.active}
        data-gone={gone} data-warn={warning} data-live={op.counting?reached:marked}
        {...probe(board,id)} title={'查看 '+id+' 的根、入边与出边'}>
        <b>{id}</b><span>{gone?'—':roots}</span><span>{gone?'—':incoming}</span>
        <strong><motion.span key={gone?'gone':roots+incoming} initial={time&&board.previous!==g?{y:-8,opacity:.2}:false}
          animate={{y:0,opacity:1}} transition={tween(time*.38,time*.17)}>{gone?'—':roots+incoming}</motion.span></strong>
        <span>{label}</span>
      </button>
    })}
  </div>
}

// The physical heap and the queue share the same five-column scale. During
// Cheney collection the queue *is* the destination range [scan,free).
function Cells({ids,board}:{ids:string[];board:Board}){
  const {time,graph,focus}=board
  return <div className="gcv-rail gcv-order">
    {names.map(id=><i key={id}/>)}
    <AnimatePresence initial={false}>
      {ids.map((id,i)=><motion.button type="button" className="gcv-cell" key={id} title={'检查对象 '+id} {...probe(board,id)}
        data-mark={mark(graph.heap.op,id)} data-hot={id===(focus||hot(graph))}
        initial={time?{left:position(i),x:7,opacity:.2}:false} animate={{left:position(i),x:0,opacity:1}}
        exit={{x:-9,opacity:0}} transition={travel(time*.4)}>{id}</motion.button>)}
    </AnimatePresence>
  </div>
}

// Both scales use slot centers. A Bézier joins the old address to its new
// location. This table stays put as the real objects slide within the heap.
function Forwarding({board,op,copy=false}:{board:Board;op:Trace;copy?:boolean}){
  const {graph:g,focus,time,previous}=board
  const selected=focus||hot(g)
  const from=previous.heap.op.kind==='trace'?previous.heap.op:op
  const maps=names.filter(id=>op.forwarding[id]&&(!copy||id===selected))
  return <div className={copy?'gcv-copy-route':'gcv-plan'}>
    {!copy&&<div className="gcv-origins">
      {names.map(id=><button type="button" key={id} {...probe(board,id)}
          data-dropped={!op.forwarding[id]} data-hot={selected===id}
          title={id+' 原地址 '+address(id)+(op.forwarding[id]?'，新地址 '+op.forwarding[id]:'，无转发地址')}>
        <b>{id}</b>{address(id)}
      </button>)}
    </div>}
    <svg width="100%" height="34" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
      {maps.map(id=>{
        const x=(address(id)%10)*20+10,y=(op.forwarding[id]%10)*20+10
        const active=selected===id,changed=x!==y
        const line='M '+x+' 0 C '+x+' 16 '+y+' 18 '+y+' 34'
        const draw=time>0&&from.forwarding[id]!==op.forwarding[id]
        return <motion.path key={id} d={line} fill="none" vectorEffect="non-scaling-stroke"
          stroke={active?'var(--blue)':changed?'var(--gcv-traced)':'var(--gcv-wire)'} strokeWidth={active?1.8:1.1}
          initial={draw?{pathLength:.001}:false} animate={{pathLength:1}} transition={travel(time*.55)}/>
      })}
    </svg>
    {maps.map(id=><i key={id} data-hot={selected===id} style={{left:position(op.forwarding[id]%10+.5)}}/>)}
  </div>
}

function FreeExtents({op,time}:{op:Trace;time:number}){
  const live=Object.values(op.addresses)
  const gaps:{start:number;size:number}[]=[]
  for(let i=0;i<names.length;i++){
    if(live.includes(10+i))continue
    const tail=gaps.at(-1)
    if(tail&&tail.start+tail.size===i)tail.size++
    else gaps.push({start:i,size:1})
  }
  return <div className="gcv-extents">
    {gaps.map(({start,size})=><motion.span key={start} style={{left:position(start),width:position(size)}}
      initial={time?{opacity:0}:false} animate={{opacity:1}} transition={tween(time*.18,time*.6)}>
      {size>1?'空闲 '+size+' 格':'空闲'}
    </motion.span>)}
  </div>
}

function Memory({board,op}:{board:Board;op:Trace}){
  const {graph:g,previous,focus,time}=board
  const copy=op.method==='copy',done=op.phase==='collect',sliding=op.phase==='plan'||op.phase==='redirect'
  const from=previous.heap.op.kind==='trace'?previous.heap.op:op
  const previousDone=from.phase==='collect'
  const active=focus||hot(g)
  const scan=op.black.length,free=scan+op.queue.length
  const sweeping=op.method==='sweep'&&done!==previousDone&&time>0
  const moving=names.filter(id=>op.addresses[id]!==undefined&&from.addresses[id]!==op.addresses[id])
  return <div className="gcv-memory" data-copy={copy}>
    <div className="gcv-addresses">{names.map(id=><span key={id}>{address(id)}</span>)}</div>
    <div className="gcv-bank">
      <div className="gcv-rail" data-released={copy&&done}>
        {names.map(id=>{
          const next=op.forwarding[id]
          return <i key={id} data-free={!copy&&done&&!Object.values(op.addresses).includes(address(id))}>
            {copy&&next&&!done?<button type="button" {...probe(board,id)} className="gcv-forward" data-hot={active===id}
              title={'原 '+id+' 转发到 '+next}>↪{next}</button>:null}
          </i>
        })}
      </div>
      {!copy&&done&&<FreeExtents op={op} time={previousDone?0:time}/>}
      {copy&&<>
        {!done&&<Forwarding board={board} op={op} copy/>}
        <div className="gcv-rail gcv-destination">{names.map(id=><i key={id}/>)}</div>
        <div className="gcv-addresses gcv-high">{names.map(id=><span key={id}>{address(id)+10}</span>)}</div>
        {(['scan','free'] as const).map(pointer=>{
          const value=pointer==='scan'?scan:free
          const timing=travel(time*.42,time*(pointer==='free'&&!board.reverse?.36:.08))
          return <motion.div className={'gcv-cursor gcv-'+pointer} key={pointer} initial={false}
            animate={{left:position(value)}} transition={timing}>
            <motion.code initial={false} animate={{x:position(-value)}} transition={timing}>{pointer} {20+value}</motion.code>
          </motion.div>
        })}
      </>}
      <AnimatePresence initial={false}>
        {names.filter(id=>!g.heap.erased.includes(id)).map(id=>{
          const addr=op.addresses[id]??address(id),slot=addr%10
          const before=from.addresses[id]??address(id)
          const inTransit=addr!==before&&!!time
          const title=id+' · @'+addr+(sliding?(op.forwarding[id]?' → @'+op.forwarding[id]:' · 待回收'):'')
          const order=(board.reverse?[...moving].reverse():moving).indexOf(id)
          const delay=inTransit&&op.method==='slide'?time*((previousDone?0:.17)+.085*Math.max(0,order)):0
          const enterAfter=op.method==='slide'&&previousDone&&!op.addresses[id]?time*.62:0
          const exitAfter=op.method==='sweep'?time*.18*names.indexOf(id):0
          return <motion.button key={id} type="button" className="gcv-cell" title={title} aria-label={'检查 '+title} {...probe(board,id)}
            data-mark={mark(op,id)} data-hot={id===active} style={{zIndex:inTransit?4:2}}
            initial={time?{left:position(slot),top:addr>=20?104:0,opacity:0}:false}
            animate={{left:position(slot),top:addr>=20?104:0,opacity:1}}
            exit={{opacity:0,transition:tween(time*.23,exitAfter)}}
            transition={{...travel(time*(copy?.68:.54),delay),top:{duration:time*.68,ease:'linear'},opacity:tween(time*.23,enterAfter)}}>
            {id}
          </motion.button>
        })}
      </AnimatePresence>
      {sweeping&&<motion.div aria-hidden="true" className="gcv-broom" initial={{left:done?'0%':'100%',opacity:0}}
        animate={{left:done?'100%':'0%',opacity:[0,1,1,0]}}
        transition={{duration:time*.93,ease:'linear',opacity:{duration:time*.93,times:[0,.08,.92,1]}}}/>}
    </div>
  </div>
}

function Tracing({board,op}:{board:Board;op:Trace}){
  const {graph:g}=board
  const copy=op.method==='copy',done=op.phase==='collect'
  const plan=op.method==='slide'&&(done||op.phase==='plan'||op.phase==='redirect')
  const redirect=op.phase==='redirect'||copy&&(op.phase==='discover'||op.phase==='repeat')
  const [src,dst]=g.heap.pointer
  const white=5-op.queue.length-op.black.length-g.heap.erased.length
  const relocation=names.filter(id=>op.forwarding[id]&&op.forwarding[id]!==address(id)).length
  const status=redirect?<code>{src}→{dst}　{address(dst)}→{op.forwarding[dst]}</code>:
    copy?op.phase==='scan'?'扫描 '+hot(g):op.queue.length?'待扫描 '+op.queue.join(' '):'队列为空':
    done?'空闲 '+g.heap.erased.length+' 格':plan?relocation?'待搬移 '+relocation+' 个':'无需移动':
    op.phase==='repeat'?'跳过重复引用':'每格一个对象'
  return <div className="gcv-trace" data-copy={copy} data-plan={plan}>
    <div className="gcv-heading">
      <strong>{copy?'拷贝与扫描':'三色标记'}</strong>
      <div className="gcv-key">
        <span data-mark="white">白 {white}</span><span data-mark="grey">灰 {op.queue.length}</span><span data-mark="black">黑 {op.black.length}</span>
      </div>
    </div>
    {!copy&&!plan&&<div className="gcv-queue">
      <div className="gcv-subhead"><span>扫描队列</span><span>{op.queue.length?'队首在左':'空'}</span></div>
      <Cells ids={op.queue} board={board}/>
    </div>}
    <div key="heap">
      <div className="gcv-subhead">
        <span>{copy?done?'源空间已交还':'源空间 → 目标空间':plan?'旧址 → 新址':'堆地址'}</span><span>{status}</span>
      </div>
      {plan&&<Forwarding board={board} op={op}/>}
      <Memory key="storage" board={board} op={op}/>
    </div>
  </div>
}

function Generations({board,op}:{board:Board;op:Extract<Op,{kind:'young'}>}){
  const {graph:g,time}=board
  const idle=op.phase==='prepare',pending=idle||op.phase==='write'
  const [parent,child]=op.write
  const direct=g.heap.roots.filter(id=>id!=='A')
  const gathered=!pending&&op.phase!=='barrier'
  const seeds=[...new Set([...direct,...(op.remembered?[child]:[])])]
  const missing=!pending&&!op.remembered
  return <div className="gcv-generations" data-miss={missing}>
    <div className="gcv-heading">
      <strong>老年代指针槽</strong>
      <span>{idle?'等待写入':pending?'刚写入':missing?'漏记':'已登记'}</span>
    </div>
    <Cable left={parent+'.f'} right={idle?'∅':child} cut={false} waiting={idle} time={time}/>
    <div className="gcv-registers">
      <div>
        <span>记忆集</span>
        <div className="gcv-socket" data-empty={!op.remembered}>
          <motion.code key={String(op.remembered)} initial={time&&op.remembered?{y:-42,opacity:0}:false}
            animate={{y:0,opacity:1}} transition={tween(time*.48)}>{op.remembered?parent+'.f → '+child:'∅'}</motion.code>
        </div>
      </div>
      <div>
        <span>年轻代直接根</span>
        <div className="gcv-socket" data-empty={!direct.length}><code>{direct.join(' ')||'∅'}</code></div>
      </div>
    </div>
    <svg className="gcv-merge" viewBox="0 0 100 25" width="100%" height="25" preserveAspectRatio="none" aria-hidden="true">
      {[op.remembered,!!direct.length].map((source,i)=>{
        const route=i?'M 75 1 V 7 H 50 V 24':'M 25 1 V 7 H 50 V 24'
        return <g key={i} fill="none" strokeLinejoin="round">
          <path d={route} stroke="var(--gcv-rule)" vectorEffect="non-scaling-stroke"/>
          <motion.path d={route} stroke="var(--blue)" strokeWidth="1.4" vectorEffect="non-scaling-stroke"
            initial={false} animate={{pathLength:gathered&&source?1:0}} transition={travel(time*.47)}/>
        </g>
      })}
    </svg>
    <div className="gcv-entry">
      <span>局部入口</span>
      <motion.code key={gathered?'ready':'wait'} initial={time&&gathered?{y:-7,opacity:0}:false} animate={{y:0,opacity:1}}
        transition={tween(time*.35,time*.31)}>{gathered?seeds.join(' · ')||'∅':'待合并'}</motion.code>
      {op.danger.length>0&&<strong>漏标 {op.danger.join('、')}</strong>}
    </div>
  </div>
}

function Cache({board,op}:{board:Board;op:Extract<Op,{kind:'cache'}>}){
  const {graph:g,time}=board
  const reached=op.marked.includes(op.target)
  const checked=op.phase==='check'||op.phase==='collect'
  const direct=g.heap.roots.filter(id=>id!=='A')
  return <div className="gcv-cache">
    <div className="gcv-heading">
      <strong>常驻缓存 A</strong>
      <span>{op.cleared?'槽已清空':op.weak?'虚线为弱引用':'实线为强引用'}</span>
    </div>
    <Cable left="A" right={op.cleared?'∅':op.target} cut={op.cleared} weak={op.weak} time={time}/>
    <div className="gcv-queue">
      <div className="gcv-subhead"><span>强标记顺序</span><span>业务根 {direct.join(' ')||'∅'}</span></div>
      <Cells ids={op.marked} board={board}/>
    </div>
    <div className="gcv-entry" data-kept={reached} data-lost={op.cleared}>
      <span>{op.target} 的强可达性</span>
      <strong>{reached?'已确认':checked?'不可达':'尚未确认'}</strong>
    </div>
  </div>
}

function Inspect({board,jump,close}:{board:Board;jump:(n:number)=>void;close:()=>void}){
  const {graph:g,pinned:focus,index}=board
  const node=g.nodes.find(n=>n.id===focus)
  if(!node)return <div className="gcv-foot">
    <span className="gcv-caption" title={g.caption}><span className="gcv-square"/>根指向 {g.heap.roots.join('、')||'∅'}</span>
    <span className="gcv-output">{g.footer}</span>
    <span className="gcv-hint">点选对象查看引用</span>
  </div>
  const op=g.heap.op
  function pointer(e:Edge){
    if(op.kind!=='trace')return (e.to===focus?e.from:e.to)+(e.dashed?'（弱）':'')
    const addr=op.redirected.includes(field(e))?op.forwarding[e.to]:address(e.to)
    return (e.to===focus?e.from+'→':e.to)+'@'+addr
  }
  const roots=count(g.heap.roots,focus)
  function links(incoming:boolean) {
    const adjacent=g.edges.filter(e=>(incoming?e.to:e.from)===focus)
    return adjacent.length?adjacent.map(e=>{
      const id=incoming?e.from:e.to
      return <button type="button" key={field(e)} className="gcv-link" title={'查看 '+id+' 的引用'} onClick={()=>board.inspect(id)}>
        {pointer(e)}
      </button>
    }):'∅'
  }
  const rootAddress=op.kind==='trace'&&roots?' @'+(op.redirected.includes('根'+focus)?op.forwarding[focus]:address(focus)):''
  return <div className="gcv-foot gcv-inspection">
    <strong>{focus} · {node.note}</strong>
    <span>根 × {roots}{rootAddress}</span>
    <span>入边 {links(true)}</span>
    <span>出边 {links(false)}</span>
    <span className="gcv-actions">
      {node.jump!==undefined&&<button type="button" disabled={node.jump===index} onClick={()=>jump(node.jump!)} title={'跳到首次操作 '+focus+' 的步骤'}>
        定位到第 {node.jump+1} 步</button>}
      <button type="button" onClick={close} title="收起对象详情" aria-label="收起对象详情"><X size={15}/></button>
    </span>
  </div>
}

function Collection({props,graph}:{props:VisualProps;graph:HeapGraph}){
  const [pinned,setPinned]=useState('')
  const [preview,setPreview]=useState('')
  const {index,previous,frames,playing,speed,reduced,pause,jump}=props
  useEffect(()=>{if(playing){setPinned('');setPreview('')}},[playing])
  const last=frames[previous]?.fig
  const focus=playing?'':pinned||preview
  const op=graph.heap.op
  const board:Board={
    graph,previous:isHeap(last)&&last.heap.op.kind===op.kind?last:graph,
    index,reverse:previous>index,time:reduced?0:1/Math.max(.5,speed),focus,
    pinned:playing?'':pinned,
    preview:id=>{if(!playing&&!pinned)setPreview(id)},
    inspect:id=>{pause();setPreview('');setPinned(id===pinned?'':id)},
  }
  return <div className="gcv" data-still={reduced} style={{'--gcv-speed':board.time+'s'} as CSSProperties}>
    <div className="gcv-main">
      <ObjectMap board={board}/>
      <div className="gcv-console">
        {op.kind==='reference'?<References op={op} board={board}/>:op.kind==='trace'?<Tracing op={op} board={board}/>:
          op.kind==='young'?<Generations op={op} board={board}/>:<Cache op={op} board={board}/>}
      </div>
    </div>
    <Inspect board={board} jump={jump} close={()=>setPinned('')}/>
  </div>
}

export default function Garbage(props:VisualProps) {
  if(!isHeap(props.fig)||!['7.5','7.6','7.7','7.8'].includes(props.id))return props.fallback
  return <Collection key={props.id+JSON.stringify(props.values)} graph={props.fig} props={props}/>
}
