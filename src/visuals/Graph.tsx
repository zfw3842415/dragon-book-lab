import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Minus, Plus, X } from 'lucide-react'
import type { VisualProps } from './types'
import {useBoardWidth} from './useBoardWidth'
import {
  graphLayouts, layoutGraph, noteLines, route, traversal,
  type Drawing, type GraphFigure, type PlacedEdge, type PlacedNode, type Point, type Traversal
} from './graph-layout'
import './Graph.css'

type Props = VisualProps<'graph'>
type Pace = { reduced:boolean; speed:number; index:number }
const levels=[1,1.35,1.8,2.5,3.5]
const tween=({speed,reduced}:Pace,duration=.49,delay=0)=>({
  duration:reduced?0:duration/speed,delay:reduced?0:delay/speed,ease:[.23,.74,.24,1] as const
})
const toneOf=(n:PlacedNode)=>n.card?'blue':n.tone??(n.done?'teal':'blue')

function Arrowheads({prefix}:{prefix:string}) {
  return <defs>
    {['base','hot','in','out'].map(style=><marker key={style} id={prefix+'-'+style}
      markerUnits="userSpaceOnUse" viewBox="0 0 11 12" markerWidth="11" markerHeight="12"
      refX="8.5" refY="6" orient="auto">
      <path className={'dgx-arrow dgx-'+style} d="M2 2 9 6 2 10"/>
    </marker>)}
  </defs>
}

type Trail = {edges:PlacedEdge[]; ids:string[]}

// A pinned vertex and a second vertex under the pointer define a route query.
// Traverse a directed graph in its actual direction, even for a reverse query.
function pathBetween(d:Drawing,a:string,b:string,plain:boolean):Trail|undefined {
  function find(from:string,to:string) {
    const queue:Trail[]=[{edges:[],ids:[from]}], seen=new Set([from])
    for(const trail of queue) {
      const id=trail.ids.at(-1)
      for(const edge of d.edges) {
        const next=edge.from===id?edge.to:plain&&edge.to===id?edge.from:undefined
        if(!next||seen.has(next)) continue
        const extended={edges:[...trail.edges,edge],ids:[...trail.ids,next]}
        if(next===to) return extended
        seen.add(next)
        queue.push(extended)
      }
    }
  }
  return find(a,b)??find(b,a)
}

type Probe = {
  focus?:string; end?:string; pinned?:string; trail?:Trail
  preview:(id?:string)=>void
  choose:(n:PlacedNode)=>void
}

function hover(probe:Probe,n:PlacedNode) {
  return {
    onPointerEnter:(e:PointerEvent)=>{ if(!e.buttons||e.pointerType==='touch') probe.preview(n.id) },
    onPointerLeave:()=>probe.preview(),
    onFocus:()=>probe.preview(n.id),
    onBlur:()=>probe.preview()
  }
}

function edgeState(edge:PlacedEdge,probe:Probe,plain?:boolean) {
  const {focus,trail}=probe
  if(trail) return trail.edges.includes(edge)?'out':'base'
  if(focus===edge.from) return 'out'
  if(focus===edge.to) return plain?'out':'in'
  return !focus && edge.active?'hot':'base'
}

type CableProps={
  edge:PlacedEdge; previous?:PlacedEdge; prefix:string; probe:Probe; plain?:boolean
  signal?:Traversal; pace:Pace
}

// Grow the line itself, preserving ε, dependency and return dashes. A hover
// query has its own life cycle, so leaving the node never replays the lesson.
function Stroke({edge,pace,time,reverse=false,query=false}:{
  edge:PlacedEdge;pace:Pace;time:Traversal;reverse?:boolean;query?:boolean
}) {
  const points=useMemo(()=>{
    const [a,b,c,d]=edge.curve
    return Array.from({length:13},(_,i)=>route(reverse?[d,c,b,a]:edge.curve,Math.max(i/12,.001)))
  },[edge,reverse])
  const delay=time.delay/pace.speed, duration=time.duration/pace.speed
  return <motion.path className={query?'dgx-trace dgx-query':'dgx-trace dgx-step'}
    strokeDasharray={edge.dashed?'5 5':undefined}
    initial={{d:points[0],opacity:0}} animate={{d:points,opacity:[0,1,1,0]}}
    transition={{d:{delay,duration:duration*.86,ease:'easeInOut'},
      opacity:{delay,duration,times:[0,.12,.86,1]}}}/>
}

function Cable({edge,previous,prefix,probe,plain,signal,pace}:CableProps) {
  const state=edgeState(edge,probe,plain)
  const path=route(edge.curve), old=previous?route(previous.curve):path
  const fresh=!pace.reduced && !previous
  // Keep the marker attached to the target. Only the overlaid pulse travels
  // along a new edge. Existing edges follow their nodes when the graph moves.
  const wire={initial:{d:pace.reduced?path:old},animate:{d:path},transition:tween(pace,.41)}
  const step=probe.trail?.edges.indexOf(edge)??-1
  const duration=Math.min(.34,.72/(probe.trail?.edges.length||1))
  const time=step>=0?{delay:step*duration*.94,duration}:signal
  return <motion.g className={'dgx-cable dgx-'+state} aria-hidden="true"
    style={{'--dgx-follow':!pace.reduced&&time&&(state==='hot'||step>=0)?(time.delay+time.duration*.57)/pace.speed+'s':'0s'} as CSSProperties}
    initial={fresh?{opacity:0}:false} animate={{opacity:probe.focus&&state==='base'?.32:1}}
    exit={{opacity:0}} transition={tween(pace,.19)}>
    <motion.path {...wire} className="dgx-separation"/>
    <motion.path {...wire} className="dgx-wire" strokeDasharray={edge.dashed?'5 5':undefined}
      markerEnd={plain?undefined:'url(#'+prefix+'-'+state+')'}/>
    {signal&&!pace.reduced&&<Stroke key={pace.index} edge={edge} pace={pace} time={signal}/>}
    {step>=0&&time&&!pace.reduced&&<Stroke key={'path'+probe.trail?.ids.join(',')} query
      reverse={probe.trail?.ids[step]===edge.to} edge={edge} pace={pace} time={time}/>}
  </motion.g>
}

function EdgeTag({edge,probe,pace}:Pick<CableProps,'edge'|'probe'|'pace'>) {
  const box=edge.labelBox
  if(!box || !edge.label) return null
  const {x,y,w,h,font}=box, related=edgeState(edge,probe)!=='base'
  return <motion.g aria-hidden="true"
    className={'dgx-edge-tag'+(related?' is-on':'')}
    initial={pace.reduced?false:{opacity:0,x,y}} animate={{x,y,opacity:!probe.focus||related?1:.56}}
    transition={tween(pace)}>
    {edge.anchor&&<line x2={edge.anchor.x-x} y2={edge.anchor.y-y}/>}
    <rect x={-w/2} y={-h/2} width={w} height={h}/>
    <text fontSize={Math.max(12,font)} dy=".34em">{edge.label}</text>
  </motion.g>
}

function Shape({n,kind,inset=0}:{n:PlacedNode;kind:string;inset?:number}) {
  const w=n.w-2*inset,h=n.h-2*inset
  if(n.shape==='diamond') return <path className={kind} d={'M0 '+(-h/2)+'L'+w/2+' 0 0 '+h/2+' '+(-w/2)+' 0Z'}/>
  return <rect className={kind} x={-w/2} y={-h/2} width={w} height={h}
    rx={n.shape==='circle'?w/2:Math.max(1,(n.card?3.5:5)-inset)}/>
}

const lexicalLevel:Record<string,number>={P:0,Q:1,R:1,S:2}

function NodeFace({n,pace,arrival}:{n:PlacedNode;pace:Pace;arrival:number}) {
  const record=n.card==='record', y=n.card?-n.h*.24:n.inlineNote?-n.h*.15:0
  const left=11-n.w/2, mark=n.card?n.w/2-10:n.w*.23
  return <>
    <Shape n={n} kind="dgx-face"/>
    {n.final&&<Shape n={n} inset={4.5} kind="dgx-final"/>}
    {n.card&&<>
      {record&&<text className="dgx-depth" x={-left} y={y} dy=".34em" textAnchor="end" fontSize={Math.max(12,n.font*.77)}>
        第 {lexicalLevel[n.id]} 层
      </text>}
      <path d={'M'+left+' 0H'+(-left)} className="dgx-rule"/>
      <text className="dgx-slot-text" x={record?left:0} textAnchor={record?'start':'middle'}
        y={n.h*.23} dy=".34em" fontSize={Math.max(12,Math.min(n.font*.91,15))}>{n.note}</text>
    </>}
    <motion.text key={n.label} className="dgx-node-text" x={record?left:0} textAnchor={record?'start':'middle'} dy=".34em"
      initial={pace.reduced?false:{y:y+2,opacity:0}} animate={{y,opacity:1}} transition={tween(pace,.21)}
      fontSize={Math.max(13,n.font)+(record?2:0)}>{n.label}</motion.text>
    {n.inlineNote&&<text className="dgx-slot-text" y={n.h*.18} dy=".34em" fontSize={Math.max(12,n.font*.78)}>{noteLines(n)[0]}</text>}
    {n.note&&!n.card&&!n.noteBox&&!n.inlineNote&&<circle className="dgx-more" r={2.6} cx={n.w*.34} cy={n.h*.34}/>}
    {arrival>=0&&!pace.reduced&&!n.inlineNote&&<motion.path key={pace.index} className="dgx-arrival"
      d={'M'+(-mark)+' '+(n.card?0:n.h*.28)+'H'+mark}
      initial={{pathLength:0,opacity:0}} animate={{pathLength:1,opacity:[0,1,1,0]}} transition={tween(pace,.4,arrival)}/>}
  </>
}

type VertexProps={
  n:PlacedNode; pace:Pace; origin?:Point; selected:boolean; dimmed:boolean
  probe:Probe; arrival:number; plain?:boolean
}
function Vertex({n,pace,origin,selected,dimmed,probe,arrival,plain}:VertexProps) {
  const name=n.label+(n.card==='record'?' · 第 '+lexicalLevel[n.id]+' 层':'')+(n.note?' · '+n.note:'')
  const linked=n.id===probe.focus || n.id===probe.end || probe.trail?.ids.includes(n.id)
  const cls=['dgx-vertex','dgx-tone-'+toneOf(n),n.active?'is-active':(n.tone||n.done)?'is-marked':'',
    selected?'is-selected':'',linked?'is-linked':'',n.card?'is-record':''].join(' ')
  const {x,y}=n
  return <motion.g className={cls} role="button" tabIndex={0} aria-expanded={selected}
    aria-label={name+'，'+(plain?'查看邻接点':'查看前驱和后继')}
    initial={pace.reduced?false:{x:origin?.x??x,y:origin?.y??y,opacity:0}}
    animate={{x,y,opacity:dimmed?.48:1}}
    exit={{opacity:0}} transition={{...tween(pace,.41),opacity:tween(pace,.14)}}
    {...hover(probe,n)}
    onClick={()=>probe.choose(n)} onKeyDown={e=>{
      if(e.key==='Enter'||e.key===' ') {e.preventDefault(); e.stopPropagation(); probe.choose(n)}
    }}>
    <title>{name+' · '+(selected?'收起详情':'选中后移到其他结点可追踪路径')}</title>
    <NodeFace n={n} pace={pace} arrival={arrival}/>
  </motion.g>
}

function Note({n,pace,dimmed,probe}:Pick<VertexProps,'n'|'pace'|'dimmed'|'probe'>) {
  if(!n.noteBox||!n.note) return null
  const {x,y,w,h}=n.noteBox, font=Math.max(12,n.noteBox.font)
  const lines=noteLines(n)
  const linked=n.id===probe.focus||n.id===probe.end
  return <motion.g aria-hidden="true" className={'dgx-note dgx-tone-'+toneOf(n)+(n.active?' is-active':'')+(linked?' is-linked':'')}
    {...hover(probe,n)} onClick={()=>probe.choose(n)}
    initial={pace.reduced?false:{x,y,opacity:0}}
    animate={{x,y,opacity:dimmed?.52:1}} transition={tween(pace,.41)}>
    <rect x={-w/2} y={-h/2} width={w} height={h} fill="transparent"/>
    <motion.text key={n.note} fontSize={font}
      initial={pace.reduced?false:{y:2,opacity:0}} animate={{y:0,opacity:1}}
      transition={tween(pace,.23,.14)}>
      {lines.map((line,i)=><tspan key={i} x={0} y={(i-(lines.length-1)/2)*font*1.15} dy=".34em">{line}</tspan>)}
    </motion.text>
  </motion.g>
}

const names=(n:PlacedNode)=>n.note?.split(' · ')[1]?.split(',')??[]
function namePosition(n:PlacedNode,name:string) {
  if(!n.noteBox) return n
  const lines=noteLines(n), i=lines.findIndex(line=>line.includes(name))
  const {x,y,font}=n.noteBox
  if(i<0) return {x,y}
  return {
    x:x+(lines[i].indexOf(name)+(name.length-lines[i].length)/2)*font*.61,
    y:y+(i-(lines.length-1)/2)*font*1.15
  }
}

// A variable can be rebound while its old value is still in use. Animate the
// name itself between its two value numbers, leaving both values in the DAG.
function Rebindings({drawing,before,pace}:{drawing:Drawing;before:Drawing;pace:Pace}) {
  const prior=new Map(before.nodes.flatMap(n=>names(n).map(name=>[name,n])))
  return <g className="dgx-transfers" aria-hidden="true">{drawing.nodes.flatMap(n=>names(n).map(name=>{
    const from=prior.get(name)
    if(!from||from.id===n.id) return null
    const a=namePosition(from,name),b=namePosition(n,name)
    return <motion.g key={name} initial={{x:a.x,y:a.y,opacity:0}}
      animate={{x:[a.x,(a.x+b.x)/2,b.x],y:[a.y,(a.y+b.y)/2-22,b.y],opacity:[0,1,1,0]}}
      transition={{duration:.79/pace.speed,ease:'easeInOut'}}>
      <text fontSize="15" dy=".34em">{name}</text>
    </motion.g>
  }))}</g>
}

// Link only identifiers with an unambiguous owner. In "a = a + 1" the two
// appearances of a belong to different values, even when rewinding or seeking.
function LinkedText({text,id,drawing,prior,probe}:{text:string;id:string;drawing:Drawing;prior?:Drawing;probe:Probe}) {
  if(id!=='7.3'&&id!=='8.4'&&id!=='8.5') return <>{text}</>
  const parts=text.split(/(D\[0\]|#\d+|[a-zA-Z_]\w*|\d+|出口)/g)
  let reading=false
  return <>{parts.map((word,i)=>{
    if(i%2===0) {
      if(word.includes('=')) reading=true
      return word
    }
    const find=(ref:string)=>drawing.nodes.find(n=>n.id===ref)
    let n=find(word)
    if(id==='7.3' && word==='D[0]') n=find('P')
    if(id==='8.4' && /^\d+$/.test(word) && (/第\s*$/.test(parts[i-1])||parts[i-2]==='goto')) {
      n=drawing.nodes.find(block=>{
        const range=block.note?.match(/^(\d+)(?:–(\d+))? 行$/)
        return range&&+range[1]<=+word && +word<=+(range[2]??range[1])
      })
    }
    if(id==='8.5' && /^[a-z]$/.test(word)) {
      const previous=reading&&prior?.nodes.find(p=>names(p).includes(word))
      n=previous?find(previous.id):reading?drawing.nodes.find(p=>p.label===word+'₀'):drawing.nodes.find(p=>names(p).includes(word))
    }
    if(id==='8.5' && reading && /^\d+$/.test(word)) n=drawing.nodes.find(p=>p.label===word)
    if(!n) return word
    const node=n
    const on=probe.focus?node.id===probe.focus||node.id===probe.end:node.active
    return <button key={i} type="button" aria-pressed={node.id===probe.pinned}
      className={'dgx-term'+(on?' is-on':'')} {...hover(probe,node)}
      title={'追踪 '+node.label+(node.note?' · '+node.note:'')} onClick={()=>probe.choose(node)}>{word}</button>
  })}</>
}

function Inspect({node,drawing,props,probe,close}:{node:PlacedNode;drawing:Drawing;props:Props;probe:Probe;close:()=>void}) {
  const {fig,frames,jump,id}=props
  const links=drawing.edges.filter(e=>e.from===node.id||e.to===node.id)
  const span=id==='8.4' && node.note?.match(/^(\d+)(?:–(\d+))? 行$/)
  const table=span&&frames.find(f=>f.fig.kind==='table'&&f.fig.head[1]==='指令')?.fig
  const lines=span&&table&&table.kind==='table'?table.data.slice(+span[1]-1,+(span[2]??span[1])):[]
  const args=id==='8.5'?fig.edges.filter(e=>e.from===node.id).map(e=>e.to):[]
  const index=node.jump
  return <section className="dgx-inspect" aria-label="结点详情" aria-live="polite">
    <div className="dgx-heading">
      <strong>{node.label}</strong>{node.note&&<code>{node.note}</code>}
      {index!=null && index>=0 && index<frames.length&&
        <button type="button" className="dgx-locate" title={frames[index].title} onClick={()=>{close();jump(index)}}>
          定位到第 {index+1} 步
        </button>}
      <button type="button" className="dgx-close" onClick={close} aria-label="收起结点详情"><X size={16}/></button>
    </div>
    {lines.length>0&&<div className="dgx-lines">{lines.map(r=><code key={r[0]}><span>{r[0]}</span>{r[1]}</code>)}</div>}
    {args.length===2&&<div className="dgx-lines"><code>{node.id} = {args[0]} {node.label} {args[1]}</code></div>}
    <div className="dgx-neighbors">
      {!links.length&&<span>当前没有相连的边</span>}
      {links.map(e=>{
        const outgoing=e.from===node.id, self=e.from===e.to
        const neighbor=drawing.nodes.find(n=>n.id===(outgoing?e.to:e.from))!
        const arrow=self?'↺':fig.plain?'—':outgoing?'→':'←'
        const side=self?'自环':fig.plain?'相邻':outgoing?'后继':'前驱'
        const label=id==='8.5'?neighbor.id+' '+neighbor.label:neighbor.label
        return <button key={e.key} type="button" disabled={self} className={outgoing||fig.plain?'dgx-next':'dgx-prev'}
          {...hover(probe,neighbor)} title={neighbor.note??neighbor.label} onClick={()=>probe.choose(neighbor)}>
          <span aria-hidden="true">{arrow}</span><span>{side}</span>
          {!self&&<code>{label}</code>}{e.label&&<small>{e.label}</small>}
        </button>
      })}
    </div>
  </section>
}

function Board(props:Props&{width:number}) {
  const {fig,width,frames,index,previous,id,speed,reduced,values}=props
  const prefix='dgx'+useId().replace(/[^a-z0-9]/gi,'')
  const pace={index,speed,reduced}
  const layouts=useMemo(()=>graphLayouts(frames,width,id),[frames,width,id])
  const drawing=layouts.get(fig)??layoutGraph(fig,width,id)
  const oldFig=frames[previous]?.fig
  const before=oldFig?.kind==='graph' && index!==previous?layouts.get(oldFig):undefined
  const priorFig=frames[index-1]?.fig
  const prior=priorFig?.kind==='graph'?layouts.get(priorFig):undefined
  // In the chain comparison R keeps one visible pointer. Pivot its tip between
  // the lexical parent and the caller instead of replacing the complete path.
  const cableKey=(e:PlacedEdge)=>id==='7.3' && e.from==='R'?'R-link':e.key
  const previousEdge=(edge:PlacedEdge)=>before?.edges.find(e=>cableKey(e)===cableKey(edge))
  const signals=traversal(drawing,before,id,index,values.mode)
  for(const edge of drawing.edges) {
    const prior=previousEdge(edge), time=signals.get(edge.key)
    if(time && prior && route(prior.curve)!==route(edge.curve)) time.delay=Math.max(.34,time.delay)
  }
  const [inspection,inspect]=useState<{fig:GraphFigure;id:string}>()
  const [preview,setPreview]=useState<string>()
  useLayoutEffect(()=>{inspect(undefined);setPreview(undefined)},[index])
  const focus=inspection?.fig===fig?inspection.id:undefined
  const selected=drawing.nodes.find(n=>n.id===focus)
  const start=focus??preview
  const trail=focus&&preview&&focus!==preview?pathBetween(drawing,focus,preview,!!fig.plain):undefined
  const near=new Set(trail?.ids??drawing.edges.flatMap(e=>e.from===start?[e.to]:e.to===start?[e.from]:[]))
  const [level,setLevel]=useState(0)
  const zoom=levels[level]
  const viewport=useRef<HTMLDivElement>(null)
  const anchor=useRef<Point|undefined>(undefined)
  const drag=useRef<{id:number;x:number;y:number;left:number;top:number}|null>(null)
  const dragged=useRef(false)
  const locate=(n:Point)=>{
    const box=viewport.current
    if(!box) return
    box.scrollLeft=n.x*zoom-box.clientWidth/2
    box.scrollTop=n.y*zoom-box.clientHeight/2
  }
  useLayoutEffect(()=>{
    const box=viewport.current
    if(!box) return
    const center=anchor.current??drawing.nodes.find(n=>n.active)
    if(zoom===1) {box.scrollLeft=0;box.scrollTop=0}
    else if(center) locate(center)
    anchor.current=undefined
  },[zoom,drawing])
  const magnify=(next:number)=>{
    const box=viewport.current
    if(!box) return
    anchor.current=selected??(zoom===1?drawing.nodes.find(n=>n.active):null)??{
      x:(box.scrollLeft+box.clientWidth/2)/zoom,y:(box.scrollTop+box.clientHeight/2)/zoom}
    setLevel(next)
  }
  const move=(e:PointerEvent<HTMLDivElement>)=>{
    const start=drag.current
    if(!start||start.id!==e.pointerId) return
    const dx=e.clientX-start.x,dy=e.clientY-start.y
    if(!dragged.current&&Math.hypot(dx,dy)<5) return
    if(!dragged.current) e.currentTarget.setPointerCapture(e.pointerId)
    dragged.current=true
    e.currentTarget.scrollLeft=start.left-dx
    e.currentTarget.scrollTop=start.top-dy
  }
  const pick=(n:PlacedNode)=>{
    props.pause()
    inspect({fig,id:n.id})
    if(zoom>1) locate(n)
  }
  const choose=(n:PlacedNode)=>n.id===focus?inspect(undefined):pick(n)
  const probe:Probe={focus:start,end:preview,pinned:focus,trail,preview:setPreview,choose}
  const dim=(n:PlacedNode)=>!!start && start!==n.id && preview!==n.id && !near.has(n.id)
  const origin=(n:PlacedNode)=>{
    const link=drawing.edges.find(e=>e.from===n.id||e.to===n.id)
    const other=link && before?.nodes.find(p=>p.id===(link.from===n.id?link.to:link.from))
    return other?{x:n.x+(other.x-n.x)*.19,y:n.y+(other.y-n.y)*.19}:undefined
  }
  const arrival=(n:PlacedNode)=>{
    const incoming=drawing.edges.flatMap(e=>e.to===n.id && signals.has(e.key)?[signals.get(e.key)!]:[])
    return incoming.length?Math.max(...incoming.map(t=>t.delay+t.duration*.84)):n.active?.06:-1
  }
  const isDisplay=id==='7.3' && values.mode==='显示表'
  const display=isDisplay && fig.footer?
    Array.from(fig.footer.matchAll(/D\[\d+\] = ([PQRS])/g)).flatMap(([label,id])=>{
      const n=drawing.nodes.find(v=>v.id===id)
      return n?[{label,n}]:[]
    }):[]
  const linked=(text:string)=><LinkedText text={text} id={id} drawing={drawing} prior={prior} probe={probe}/>
  // Give each procedure one large target. Keep the full prose for any
  // description that isn't a single, uninterrupted sequence of calls.
  const calls=id==='7.3'&&fig.caption?.match(/^(\w+) 调用 (\w+)，\2 调用 (\w+)，\3 调用 (\w+)$/)
  const close=()=>{inspect(undefined);setPreview(undefined)}
  return <div className={'dgx-board'+(reduced?' is-still':'')+(start?' is-probing':'')}
    style={{'--dgx-transition':Math.min(.2,.18/speed)+'s'} as CSSProperties}
    onKeyDown={e=>{if(e.key==='Escape'&&selected){e.preventDefault();e.stopPropagation();close()}}}>
    <div className="dgx-header">
      {fig.caption&&<div className="dgx-caption">
        {linked(calls?'调用链 '+calls.slice(1).join('→'):fig.caption)}
        {isDisplay&&<span className="dgx-legend">{linked('本例中，P 位于第 0 层。')}</span>}
      </div>}
      <div className="dgx-zoom" role="group" aria-label="图形缩放">
        <button type="button" title="缩小图形" aria-label="缩小图形" disabled={!level} onClick={()=>magnify(level-1)}><Minus size={15}/></button>
        <button type="button" title="恢复全图" aria-label={'恢复全图，当前 '+Math.round(zoom*100)+'%'} onClick={()=>magnify(0)}>{Math.round(zoom*100)}%</button>
        <button type="button" title="放大图形" aria-label="放大图形" disabled={level===levels.length-1} onClick={()=>magnify(level+1)}><Plus size={15}/></button>
      </div>
    </div>
    {!!fig.source?.length&&<div className="dgx-tape" aria-label="输入序列">{fig.source.map((token,i)=>{
      const slot=fig.cursor?.indexOf(i)??-1
      return <span key={i} aria-current={slot>=0?'step':undefined}>{token||' '}
        {slot>=0&&<motion.i layoutId={reduced?undefined:prefix+'-cursor-'+slot} transition={tween(pace,.36)}/>}
      </span>
    })}</div>}
    <div ref={viewport} className={'dgx-viewport'+(level?' is-zoomed':'')} data-pan={level?'true':undefined}
      style={{height:drawing.height}} tabIndex={level?0:undefined}
      onPointerDown={e=>{
        dragged.current=false
        if(!level||e.pointerType==='touch'||e.button!==0) return
        drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:e.currentTarget.scrollLeft,top:e.currentTarget.scrollTop}
      }}
      onPointerMove={move} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}
      onClickCapture={e=>{if(dragged.current&&e.detail){e.preventDefault();e.stopPropagation()}dragged.current=false}}
      onKeyDown={e=>{
        if(!level||!e.key.startsWith('Arrow')) return
        e.preventDefault()
        e.currentTarget.scrollBy(e.key==='ArrowLeft'?-44:e.key==='ArrowRight'?44:0,e.key==='ArrowUp'?-44:e.key==='ArrowDown'?44:0)
      }}>
      <svg className="dgx-surface" role="group" aria-label={'关系图，'+drawing.nodes.length+' 个结点，'+drawing.edges.length+' 条边，选择结点查看详情'}
        style={{width:zoom*100+'%',height:drawing.height*zoom}} viewBox={'0 0 '+width+' '+drawing.height}>
        <Arrowheads prefix={prefix}/>
        <AnimatePresence>{drawing.edges.map(edge=><Cable key={cableKey(edge)} edge={edge} prefix={prefix} pace={pace} plain={fig.plain}
          probe={probe} previous={previousEdge(edge)} signal={signals.get(edge.key)}/>)}</AnimatePresence>
        {drawing.edges.map(edge=><EdgeTag key={cableKey(edge)} edge={edge} probe={probe} pace={pace}/>)}
        <AnimatePresence>{drawing.nodes.map(n=><Vertex key={n.id} n={n} pace={pace} probe={probe}
          origin={origin(n)} selected={focus===n.id} dimmed={dim(n)} arrival={arrival(n)} plain={fig.plain}/>)}</AnimatePresence>
        {drawing.nodes.map(n=><Note key={n.id} n={n} pace={pace} dimmed={dim(n)} probe={probe}/>)}
        {id==='8.5'&&before&&!reduced&&<Rebindings key={index} drawing={drawing} before={before} pace={pace}/>}
      </svg>
    </div>
    {display.length?<div className="dgx-display" role="group" aria-label="显示表">
      {display.map(({n,label})=><button key={label} type="button" onClick={()=>choose(n)} {...hover(probe,n)}
        className={(start?n.id===start||n.id===preview:n.active)?'is-on':''}
        aria-pressed={focus===n.id} title={'查看 '+n.label+' 的活动记录'}>{label}</button>)}
    </div>:fig.footer&&<div className="dgx-footer">{linked(fig.footer)}</div>}
    {selected&&<Inspect node={selected} props={props} drawing={drawing} probe={probe} close={close}/>}
  </div>
}

export default function Graph(props:Props) {
  const {ref,width}=useBoardWidth(750)
  return <div ref={ref} className="dgx-root">
    {width>0&&<Board {...props} width={width} key={props.id+JSON.stringify(props.values)}/>}
  </div>
}
