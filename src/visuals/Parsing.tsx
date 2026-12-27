import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { animate, AnimatePresence, motion } from 'motion/react'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpFromLine, Check, ChevronRight,
  CircleAlert, CircleCheck, MoveRight, Search, X
} from 'lucide-react'
import type { Figure, Frame } from '@/lab/model'
import { isVar, parseTimeline, type ParseMoment, type ParseNode, type ParseState } from '@/lab/front/grammar'
import type { BuiltState } from '@/lab/front/lrLessons'
import type { RecoveryTrace } from '@/lab/front/recovery'
import type { VisualProps } from './types'
import './Parsing.css'

type Grid = Extract<Figure,{kind:'table'}>
type Rows = Extract<Figure,{kind:'trace'}>
type Time = ReturnType<typeof parseTimeline>
type Context = VisualProps & { time:Time; seconds:number }
type Point = {x:number;y:number}
type Failure = {s:string; start:string; rounds:string[][]; phase:'start'|'iterate'|'end'}
type TeachingFrame = Frame & { item?:BuiltState; diagnosis?:RecoveryTrace; chartFailure?:Failure }
const curve = [.22,.72,.2,1] as const
const tween = (seconds:number,delay=0) => ({duration:seconds,delay,ease:curve})
const full = (s:string) => s || 'ε'
const brief = (s:string,n=5) => s.length<=n?s:s.slice(0,n-1)+'…'
const symbol = (m:ParseMoment,s:string) => m.run.yacc?(s==='@'?'error':s==='n'?'COUNT':s):s
const look = (m:ParseMoment,n=m.before.pos) => symbol(m,m.run.symbols[n]??'$')
function rule(m:ParseMoment) {
  const r=m.action.rule
  return r?r.lhs+' → '+(r.rhs?[...r.rhs].map(c=>symbol(m,c)).join(m.run.yacc?' ':''):'ε'):''
}
// Keep lexer token names upright. Only grammar variables are mathematical italics.
function Formula({text}:{text:string}){
  return <>{text.split(/(COUNT|[A-Z]′?|ε)/).map((part,i)=>
    /^[A-Z]′?$|^ε$/.test(part)?<span key={i} className="pr-variable">{part}</span>:part
  )}</>
}
const titles={
  start:'准备', expand:'展开', match:'匹配', shift:'移入', reduce:'归约',
  recover:'错误恢复', decide:'冲突裁决', accept:'接受', error:'停止'
}
function tint(m:ParseMoment) {
  const a=m.action
  return a.type==='error'||(a.type==='decide'&&!a.chosen)?'bad':
    a.type==='accept'||a.type==='match'?'good':a.type==='decide'||a.type==='recover'?'warn':
    a.type==='reduce'?'purple':'blue'
}
function useSize() {
  const ref=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(270)
  useLayoutEffect(()=>{
    const el=ref.current
    if (!el) return
    const update=()=>{if(el.clientWidth) setWidth(el.clientWidth)}
    update()
    const observer=new ResizeObserver(update)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  return [ref,width] as const
}

// Keep a deep branch in view, preserving the rest of the tree for panning.
function useCamera(target:Point,seconds:number) {
  const ref=useRef<HTMLDivElement>(null)
  const {x,y}=target
  useLayoutEffect(()=>{
    const box=ref.current
    if (!box) return
    const axes=[
      ['scrollLeft',x,box.clientWidth,box.scrollWidth],
      ['scrollTop',y,box.clientHeight,box.scrollHeight]
    ] as const
    const jobs=axes.map(([name,focus,size,extent])=>{
      const start=box[name]
      if (focus>start+24 && focus<start+size-24) return
      const dest=Math.min(Math.max(0,focus-size*.5),extent-size)
      if(!seconds) {box[name]=dest; return}
      return animate(start,dest,{...tween(seconds*.72),onUpdate:(next:number)=>{box[name]=next}})
    })
    return ()=>jobs.forEach(job=>job?.stop())
  },[x,y,seconds])
  return ref
}

// Match occurrences, not characters. Repeated identifiers and nullable
// productions must remain distinguishable when moving between tree and stack.
function useProvenance(ctx:Context,m:ParseMoment){
  const [picked,select]=useState<{id:string;index:number}>()
  useLayoutEffect(()=>{select(undefined)},[ctx.index])
  const {after,run,action}=m
  const source=useMemo(()=>{
    const input=new Map<number,string>()
    if(run.direction==='derive'){
      const end=ctx.time.find(t=>t?.run===run&&t.action.type==='accept')
      end?.after.order.forEach((id,n)=>{if(after.nodes[id])input.set(n,id)})
    }else if(run.direction==='lr'){
      for(let i=0;i<after.pos;i++)if(after.nodes['t'+i])input.set(i,'t'+i)
    }else{
      for(const n of Object.values(after.nodes))if(n.step!==undefined&&!n.kids.length){
        const a=ctx.time[n.step]?.action
        if(a?.type==='match')input.set(a.pos,n.id)
      }
    }
    return input
  },[after,run,ctx.time])
  const selected=picked?.index===ctx.index?picked.id:undefined
  const cursor=selected??(action.type==='expand'?m.removed[0]:m.hot.at(-1))
  const linked=new Set<string>()
  const connect=(id:string)=>{
    const n=after.nodes[id]
    if(!n||linked.has(id))return
    linked.add(id)
    n.kids.forEach(connect)
  }
  if(cursor)connect(cursor)
  if(selected){
    const parent=new Map<string,string>()
    for(const n of Object.values(after.nodes))for(const k of n.kids)parent.set(k,n.id)
    for(let id=parent.get(selected);id;id=parent.get(id))linked.add(id)
  }
  function bind(id?:string){
    if(!id)return {}
    const enter=()=>select({id,index:ctx.index})
    const leave=()=>select(old=>old?.id===id?undefined:old)
    return {onMouseEnter:enter,onMouseLeave:leave,onFocus:enter,onBlur:leave}
  }
  return {selected,linked,source,bind}
}

type Provenance=ReturnType<typeof useProvenance>
type Placed = Point & {node:ParseNode; parent?:string}
function treeGeometry(m:ParseMoment,width:number) {
  const {nodes,order}=m.after, up=m.run.direction==='lr'
  const roots=up?order:['root']
  const points:Placed[]=[], links:{a:string;b:string}[]=[]
  let leaves=0, max=0, height=0
  function place(id:string,y:number,parent?:string):number {
    height=Math.max(height,y)
    const node=nodes[id], kids=node.kids.map(k=>place(k,y+1,id))
    const x=kids.length?(kids[0]+kids.at(-1)!)/2:leaves++
    points.push({x,y,node,parent})
    if(parent) links.push({a:parent,b:id})
    return x
  }
  // LR roots are independent trees. Align their deepest leaves so each
  // reduction lifts the new parent above its handle instead of sinking it.
  for(const id of roots){
    const first=points.length
    height=0
    place(id,0)
    max=Math.max(max,height)
    if(up)for(let i=first;i<points.length;i++)points[i].y-=height
  }
  const label=(node:ParseNode)=>node.value!==undefined&&node.symbol==='n'?node.value:symbol(m,node.symbol)
  const annotation=(node:ParseNode)=>node.value!==undefined&&isVar(node.symbol)&&node.value!=='error'
    ?brief(node.value,5):''
  const size=(node:ParseNode)=>Math.max(30,Math.ceil(label(node).length*9.5+12+annotation(node).length*7.5))
  const minStep=Math.max(38,...points.map(p=>size(p.node)+5))
  const w=Math.max(width,leaves*minStep+8)
  const step=Math.min(78,(w-8)/Math.max(1,leaves))
  const gap=max>4?37:max===4?40:48
  const h=Math.max(132,gap*max+40)
  const positions=new Map<string,Placed>()
  for(const p of points) {
    p.x=w/2+(p.x-(leaves-1)/2)*step
    p.y=(h-gap*max)/2+(p.y+(up?max:0))*gap
    positions.set(p.node.id,p)
  }
  const selected=m.action.type==='accept'?roots[0]:!up&&m.action.type==='expand'?m.hot[0]:
    m.hot.at(-1)??(up?order.at(-1):order[0])
  const focus=positions.get(selected??'')??{x:0,y:0}
  return {points,positions,links,w,h,focus,label,size,annotation}
}

type BenchProps={m:ParseMoment;ctx:Context;width:number;trace:Provenance}
function Forest({m,ctx,width,trace}:BenchProps) {
  const {points,positions,links,h,w,focus,label,size,annotation}=treeGeometry(m,width-2)
  const {seconds,jump,index}=ctx
  const camera=useCamera(focus,seconds)
  const bottom=m.run.direction==='lr'
  const accepted=m.action.type==='accept'
  const target=m.run.direction==='ll'?m.after.order[0]:undefined
  const active=(id:string)=>trace.selected?trace.linked.has(id):m.hot.includes(id)||id===target
  const choices=m.run.g.rules.filter(r=>r.lhs===m.run.g.start)
  return <div className="pr-tree" ref={camera} data-pan="">
    {!points.length?<div className="pr-seed">
      <div>开始符号的候选</div>
      <strong className="pr-math">{m.run.g.start}</strong><MoveRight size={21}/>
      <code><Formula text={choices.map(r=>full(r.rhs)).join(' | ')}/></code>
    </div>:<div className="pr-forest" style={{width:w,height:h}}>
      <svg width={w} height={h} aria-hidden="true">
        <AnimatePresence initial={!!seconds}>
          {links.map(({a,b})=>{
            const p=positions.get(a)!, q=positions.get(b)!
            const x1=bottom?q.x:p.x, y1=bottom?q.y-13:p.y+13
            const x2=bottom?p.x:q.x, y2=bottom?p.y+13:q.y-13
            const fresh=trace.selected?trace.linked.has(a)&&trace.linked.has(b):m.hot.includes(bottom?a:b)
            return <motion.path key={a+'_'+b} fill="none" strokeLinecap="round"
              strokeWidth={fresh?1.8:1.15} stroke={fresh?'var(--blue)':'var(--pr-stem)'}
              initial={seconds?{d:'M'+x1+' '+y1+'L'+x1+' '+y1,opacity:0}:false}
              animate={{d:'M'+x1+' '+y1+'L'+x2+' '+y2,opacity:1}}
              exit={{opacity:0}} transition={tween(seconds*.68,seconds*.08)}/>
          })}
        </AnimatePresence>
      </svg>
      <AnimatePresence initial={!!seconds}>
        {points.map(({node:n,x,y,parent})=>{
          const {symbol:s,id}=n, waiting=isVar(s)&&!n.kids.length
          const hot=active(id)
          const children=n.kids.map(k=>positions.get(k)!)
          const origin=bottom?{x,y:children[0]?.y??y+43}:positions.get(parent??'')??{x,y:y-10}
          const jumpTo=n.step??n.born, value=annotation(n)
          const info=symbol(m,s)+(n.kids.length?' → '+children.map(c=>symbol(m,c.node.symbol)).join(' '):'')+
            (n.value!==undefined&&n.value!==s?' · '+n.value:'')
          const tone=s==='@'&&m.run.yacc?'bad':hot?'hot':s==='ε'?'null':accepted&&!parent?'ok':waiting?'waiting':''
          const offset=size(n)/2
          return <motion.button type="button" key={id} className={'pr-node '+tone}
            title={info+' · '+ctx.frames[jumpTo].title} aria-label={info+'，回看第 '+(jumpTo+1)+' 步'}
            {...trace.bind(id)} onClick={()=>jump(jumpTo)} style={{width:size(n)}}
            initial={seconds?{x:origin.x-offset,y:origin.y-14,scale:.86,opacity:0}:false}
            animate={{x:x-offset,y:y-14,scale:1,opacity:1}}
            exit={{opacity:0,scale:.86,y:y+5}} transition={tween(seconds*.69,n.born===index?seconds*.1:0)}>
            <span className={isVar(s)||s==='ε'?'pr-math':''}>{label(n)}</span>
            {value&&<small>={value}</small>}
          </motion.button>
        })}
      </AnimatePresence>
    </div>}
  </div>
}

type Tile = Point & {
  id:string; main:string; raw:string; state?:number; value?:string; jump?:number
  tone:string; row:number; token?:number; node?:string; math?:boolean
}
type RailSpec={cell:number; h:number; left:number; cap:number; semantic:boolean}
function measureRails(m:ParseMoment,time:Time,width:number):RailSpec {
  const {run}=m
  const lr=!!m.action.states
  const semantic=!!run.yacc||lr&&run.tokens.join('')!==run.symbols
  const left=width<335?55:62
  const area=width-left-3
  // Freeze the pitch for a whole run, including the widest viable prefix.
  // Pushing a new state must never jiggle the rest of the stack.
  let count=Math.max(5,run.tokens.length+1), digits=0
  for(const frame of time)if(frame?.run===run){
    count=Math.max(count,frame.after.order.length+1)
    digits=Math.max(digits,frame.action.value?.length??0)
  }
  const letters=Math.max(...run.tokens.map(t=>t.length),run.yacc?5:1)
  const cell=Math.max(letters>3?52:letters===3?42:34,semantic?Math.min(74,Math.ceil(digits*7.5)+8):0,
    Math.min(50,Math.floor(area/count)))
  return {left,cell,h:lr?semantic?132:110:88,cap:Math.max(2,Math.floor(area/cell)),semantic}
}
function arrange(m:ParseMoment,state:ParseState,spec:RailSpec,steps:Map<number,number>) {
  const {run,action}=m, topDown=run.direction==='ll', isForm=run.direction==='derive'
  const {order,nodes,pos}=state, lr=!!action.states
  const ids=isForm?[...order]:['$',...topDown?[...order].reverse():order]
  if(!ids.length) ids.push('ε')
  const feed=[...run.tokens,...isForm?[]:['$']]
  if(!feed.length) feed.push('ε')
  const {h,cell,left,cap,semantic}=spec
  const tiles:Tile[]=[], all:string[]=[],clipped:boolean[]=[]
  function band(row:number,list:string[],focus:number,make:(id:string,n:number)=>Omit<Tile,'x'|'y'|'row'>) {
    const length=list.length
    const start=Math.max(0,Math.min(length-cap,focus-Math.floor(cap*.45)))
    const items=list.map(make)
    all.push(items.map(item=>item.raw).join(' '))
    clipped.push(length>cap)
    for (let i=start;i<Math.min(length,start+cap);i++) {
      tiles.push({...items[i],x:left+(i-start)*cell,y:row?h-34:0,row})
    }
  }
  const accepted=action.type==='accept', rejected=action.type==='error'||action.type==='decide'&&!action.chosen
  const mark=isForm?ids.indexOf(m.hot.at(-1)??''):ids.length-1
  band(0,ids,mark,(id,i)=>{
    const item=nodes[id], s=item?symbol(m,item.symbol):id
    const value=semantic?item?.value:undefined
    const state=lr?i===0?0:item?.state:undefined
    const raw=s+(state!==undefined?' ('+state+(value!==undefined?' · '+value:'')+')':'')
    const tone=accepted?'ok':isForm?m.hot.includes(id)?'prime':'':i===ids.length-1?(rejected?'bad':'prime'):id==='$'?'mute':''
    return {id:'s'+id,node:item?.id,main:s,raw,state,value,jump:item?.born,tone,math:isVar(s)}
  })
  band(1,feed,isForm?mark:pos,(s,i)=>{
    const past=!isForm&&i<pos, active=!isForm&&i===pos
    const lost=action.recovery&&i>=action.pos&&i<action.pos+action.recovery.dropped
    const tone=lost?'bad':accepted?'ok':past?'past':active?rejected?'bad':'look':''
    const category=look(m,i)
    const raw=s+(category!==s&&!isForm?' → '+category:'')
    return {id:past?'past'+i:'st'+i,main:s,raw,jump:steps.get(i),tone,token:i}
  })
  const labels=[isForm?'句型':'符号栈',isForm?'目标':'输入']
  return {tiles,labels,all,clipped}
}

function Rails({m,ctx,width,trace}:BenchProps) {
  const {time,index,previous,seconds}=ctx
  const steps=new Map<number,number>()
  time.forEach((other,i)=>{
    if(other?.run!==m.run) return
    const {pos,type}=other.action
    if(m.run.direction==='derive'){
      if(type==='accept')other.after.order.forEach((id,n)=>steps.set(n,other.after.nodes[id].born))
      return
    }
    if(!steps.has(pos)||type==='shift'||type==='match') steps.set(pos,i)
  })
  if(m.run.direction==='lr'){
    const end=time.find(t=>t?.run===m.run&&t.action.type==='accept')
    end?.run.tokens.forEach((_,i)=>{
      const leaf=end.after.nodes['t'+i]
      if(leaf)steps.set(i,leaf.born)
    })
  }
  const spec=measureRails(m,time,width)
  const {cell,h,left,semantic}=spec
  const {tiles,labels,clipped,all}=arrange(m,m.after,spec,steps)
  const last=time[previous]
  const old=last?.run===m.run?arrange(last,last.after,spec,steps):arrange(m,m.before,spec,steps)
  const [expanded,expand]=useState<{index:number;row:number}>()
  const inspect=expanded?.index===index?expanded.row:-1
  const stack=tiles.filter(t=>!t.row)
  const input=tiles.filter(t=>t.row)
  const current=stack.find(t=>t.tone==='prime')??stack.at(-1)
  const prior=old.tiles.filter(t=>!t.row).at(-1)
  const read=input.find(t=>t.tone==='look'||t.tone==='bad'&&t.token===m.after.pos)
  const reduced=m.action.type==='reduce'
  const exit={seconds,m,current,prior,forward:previous===index-1}
  const stackHeight=h-54
  const tip=stack.at(-1)!.x+cell
  const form=m.run.direction==='derive'
  const linked=(t:Tile)=>t.token!==undefined?trace.source.get(t.token):t.node
  // A partially expanded derivation can cover disjoint pieces of the target.
  // Draw one underline per actual span, never across a gap.
  const ranges:[number,number][]=[]
  for(const t of input){
    const id=linked(t)
    if(!id||!trace.linked.has(id))continue
    const tail=ranges.at(-1)
    if(tail&&tail[1]===t.x)tail[1]+=cell
    else ranges.push([t.x,t.x+cell])
  }
  const lastX=input.at(-1)!.x+cell
  return <div className="pr-rails" style={{height:h}}>
    <svg className="pr-guides" width={width} height={h} aria-hidden="true">
      <path d={'M'+left+' 0.5V'+(stackHeight-.5)+' M'+left+' '+(h-33.5)+'H'+lastX+' M'+left+' '+(h-.5)+'H'+lastX}
        stroke="var(--pr-line)" fill="none"/>
      {stack.map(t=><path key={t.id} stroke="var(--pr-line)" d={'M'+t.x+' 1V'+(stackHeight-1)}/>)}
      {input.map(t=><path key={t.x} stroke="var(--pr-stem)" d={'M'+t.x+' '+(h-33)+'v5 M'+t.x+' '+(h-1)+'v-5'}/>)}
      <path stroke="var(--pr-stem)" d={'M'+lastX+' '+(h-33)+'v5 M'+lastX+' '+(h-1)+'v-5'}/>
      {ranges.map(([l,r],i)=><motion.path key={'span'+i} initial={false}
        animate={{d:'M'+l+' '+(h-1)+'H'+r}} stroke="var(--blue)" strokeWidth="2"
        transition={tween(trace.selected?seconds*.13:seconds*.53)}/>)}
      <motion.path initial={false} animate={{d:'M'+left+' .5H'+tip+' M'+left+' '+(stackHeight-.5)+'H'+tip}}
        fill="none" stroke="var(--pr-stem)" transition={tween(seconds*.69)}/>
      <motion.path initial={false} animate={{x:tip}} d={'M-4 .8H0V'+(stackHeight-.8)+'h-4'}
        stroke={form?'var(--pr-stem)':'var(--blue)'} strokeWidth={form?1.1:1.6} fill="none"
        transition={tween(seconds*.69)}/>
      {read&&<motion.path initial={false} animate={{x:read.x,y:read.y}}
        d={'M1 .8H'+(cell-1)+' M'+(cell/2-4)+' -8l4 4 4-4'}
        fill="none" stroke={read.tone==='bad'?'var(--red)':'var(--blue)'} strokeWidth="2" transition={tween(seconds*.68)}/>}
    </svg>
    {[0,1].map(row=><div key={row} className="pr-lane" style={{top:row?h-34:0,height:row?34:stackHeight}}>
      <button type="button" style={{width:left-3}} onClick={()=>{ctx.pause();expand(row===inspect?undefined:{index,row})}}
        title={labels[row]+' · '+all[row]} aria-expanded={inspect===row}>
        <span>{labels[row]}{clipped[row]?'…':''}</span>
        {!row&&m.action.states&&<small>状态</small>}
        {!row&&semantic&&<small>语义值</small>}
      </button>
    </div>)}
    <AnimatePresence initial={!!seconds} custom={exit}>
      {tiles.map(t=>{
        const from=old.tiles.find(u=>u.id===t.id)??(t.row?{x:t.x,y:t.y+5}:prior??t)
        const jumpTo=t.jump, clickable=jumpTo!==undefined
        const isBorn=m.hot.includes(t.id.slice(1))&&!t.row
        const tip=t.raw+(clickable?' · 第 '+(jumpTo+1)+' 步 '+ctx.frames[jumpTo].title:'')
        const wait=isBorn&&reduced?seconds*.39:0
        const key=linked(t), marked=key&&trace.linked.has(key)
        return <motion.button key={t.id} type="button" disabled={!clickable}
          title={tip} aria-label={tip} {...trace.bind(key)}
          style={{width:cell,height:t.row?34:stackHeight,zIndex:t.tone==='prime'?3:1}}
          className={'pr-tile '+t.tone+(t.main.length>3?' long':'')+(marked?' linked':'')}
          onClick={()=>clickable&&ctx.jump(jumpTo)}
          initial={seconds?{x:from.x,y:from.y,scale:.88,opacity:0}:false}
          animate={{x:t.x,y:t.y,opacity:1,scale:1}}
          variants={{leave:(next:typeof exit=exit)=>{
            const {seconds,m,current,prior,forward}=next
            const handle=!t.row&&m.action.type==='reduce'&&m.removed.includes(t.id.slice(1))
            const match=m.action.type==='match'&&t.id==='st'+m.before.pos
            if(forward&&handle&&current)return {
              x:[t.x,t.x,current.x],y:[t.y,t.y-15,current.y],opacity:[1,1,0],scale:[1,1,.72],
              transition:tween(seconds*.57)
            }
            if(forward&&match&&prior)return {
              x:prior.x,y:prior.y,scale:.8,opacity:[1,1,0],transition:tween(seconds*.53)
            }
            return {y:t.y-12,opacity:0,scale:.82,transition:tween(seconds*.37)}
          }}} exit="leave"
          transition={tween(seconds*(wait ? .49 : .74),wait)}>
          <span className={t.math?'pr-math':''}>{t.main}</span>
          {t.state!==undefined&&<motion.small initial={seconds?{opacity:0}:false} animate={{opacity:1}}
            transition={tween(seconds*.26,seconds*.45)}>{t.state}</motion.small>}
          {t.value!==undefined&&<motion.em initial={seconds?{opacity:0}:false} animate={{opacity:1}}
            transition={tween(seconds*.26,seconds*.54)}>{brief(t.value,Math.max(4,Math.floor(cell/7.4)))}</motion.em>}
        </motion.button>
      })}
    </AnimatePresence>
    {inspect!==-1&&<div className="pr-more">
      <button type="button" aria-label="收起整行" onClick={()=>expand(undefined)}><X size={16}/></button>
      <b>{labels[inspect]}</b> <code>{all[inspect]}</code>
    </div>}
  </div>
}

function RuleFan({head,body,seconds,down}:{head:string;body:string[];seconds:number;down:boolean}) {
  const center=108,pitch=Math.min(48,198/body.length)
  const a=down?27:62, b=down?62:27
  return <svg className="pr-fan" role="img" viewBox="0 0 216 88" aria-label={head+' → '+body.join(' ')}>
    {body.map((s,i)=>{
      const x=center+(i-(body.length-1)/2)*pitch
      const d='M'+center+' '+a+'L'+x+' '+b
      const line=down?d:'M'+x+' '+b+'L'+center+' '+a
      return <g key={i}>
        <path d={d} fill="none" stroke="var(--pr-line)" strokeWidth="1.15"/>
        <motion.path d={line} fill="none" stroke="var(--pr-accent)" strokeWidth="1.3" strokeLinecap="round"
          initial={seconds?{pathLength:0}:false} animate={{pathLength:1}}
          transition={tween(seconds*.57,seconds*.07)}/>
        <motion.g initial={seconds&&down?{y:-15,opacity:0}:false}
          animate={{y:0,opacity:1}} transition={tween(seconds*.45,seconds*.25)}>
          <text x={x} y={down?81:19} fill="var(--ink)" className={isVar(s)||s==='ε'?'pr-math':''}
            fontSize={s.length>3?15:17}>{s}</text>
        </motion.g>
      </g>
    })}
    <motion.g initial={seconds&&!down?{y:-13,opacity:0}:false} animate={{y:0,opacity:1}} transition={tween(seconds*.51,seconds*.24)}>
      <text x={center} y={down?19:81} fill="var(--pr-accent)" className="pr-math">{head}</text>
    </motion.g>
  </svg>
}

function Lookup({m}:{m:ParseMoment}) {
  const [token,pick]=useState(look(m))
  const {action:a,run}=m, line=a.lookup!
  const current=look(m)
  const cells=line.entries.map(c=>({...c,token:symbol(m,c.token)}))
  if(!cells.some(c=>c.token===current))cells.push({token:current,choices:[]})
  const choices=cells.find(c=>c.token===token)?.choices??[]
  const name=run.direction==='ll'?'M':'ACTION'
  const explain=(choice:string)=>{
    if(choice==='acc') return '接受'
    if(choice.startsWith('s'))return '移入，进入状态 '+choice.slice(1)
    if(choice.startsWith('r')){
      const r=run.g.rules[+choice.slice(1)-1]
      if(r)return '归约 '+r.lhs+' → '+(r.rhs?[...r.rhs].map(x=>symbol(m,x)).join(run.yacc?' ':''):'ε')
    }
    return choice
  }
  return <div className="pr-lookup">
    <div>{name} 第 {line.row} 行 <small>实读 {current}</small></div>
    <div className="pr-choices">
      {cells.map(c=><button type="button" key={c.token} aria-pressed={c.token===token}
        className={!c.choices.length?'blank':c.choices.length>1?'conflict':''}
        title={(c.token===current?'实际向前看 · ':'')+c.token+' → '+(c.choices.join(' / ')||'无动作')}
        onClick={()=>pick(c.token)}>{c.token}</button>)}
    </div>
    <code>{name}[{line.row}, {token}]</code>
    <div aria-live="polite">{choices.length?choices.map(s=><p key={s}>{name==='ACTION'&&<b>{s} </b>}{explain(s)}</p>):'此列为空，报告语法错误。'}</div>
  </div>
}

function Decision({m,ctx}:{m:ParseMoment;ctx:Context}) {
  const [inspect,setInspect]=useState(false)
  const {run,action:a,before,after}=m
  const {seconds,pause}=ctx
  const ll=run.direction==='ll', derive=run.direction==='derive'
  const where=a.lookup, token=look(m), top=before.nodes[before.order[0]]?.symbol??'$'
  const lookup=where?(ll?'M':'ACTION')+'['+where.row+', '+token+']':''
  const result=a.chosen??(a.choices?.length?a.choices.join(' / '):a.type==='error'?'空':'')
  const target=run.g.start
  const title=(a.type==='error'&&a.choices?.length)?'冲突':a.type==='decide'&&!a.chosen?'保留冲突':titles[a.type]
  const accepts=a.type==='accept'
  const accented=tint(m)
  const line=full(after.order.map(k=>after.nodes[k].symbol).join(''))
  const rhs=a.rule?.rhs??''
  const base=a.states?.at(-rhs.length-1)
  const suffix=run.symbols.slice(after.pos)
  const raw=run.tokens[a.pos]??'$'
  const goto=base!==undefined&&a.rule?'GOTO['+base+', '+a.rule.lhs+'] = '+a.target:''
  const rows=ctx.fig.kind==='table'?ctx.fig.data:[]
  const valid=where?.entries.filter(e=>e.choices.length).map(e=>symbol(m,e.token))??[]
  const branches=!!a.choices&&a.choices.length>1
  return <aside className={'pr-inspector pr-'+accented}>
    <div className="pr-strip">
      <strong>{inspect?'试查其他列':title}</strong>
      {!inspect&&result&&<code>{result}</code>}
      {where&&<button type="button" aria-label={inspect?'返回当前动作':'查看整行并试查其他列'}
        title={inspect?'返回当前动作':'试查这一行的其他列'} onClick={()=>{pause();setInspect(!inspect)}}>
        {inspect?<ArrowLeft size={16}/>:<><Search size={14}/>查表</>}
      </button>}
    </div>
    {inspect&&where?<Lookup m={m}/>:<div className="pr-decision">
      {where&&<code className="pr-address">{lookup}</code>}
      {a.type==='start'&&<>
        <div className="pr-big"><b>{target}</b>{derive?<ArrowRight/>:<ArrowLeft/>}<code>{full(run.symbols)}</code></div>
        <p>{derive?'在句型中选择'+(run.method.includes('最左')?'最左':'最右')+'侧的非终结符。':'栈顶在右边。用产生式左部替换句柄，直到只剩开始符号。'}</p>
      </>}
      {(a.type==='expand'||a.type==='reduce')&&a.rule&&<>
        <strong className="pr-rule"><Formula text={rule(m)}/></strong>
        <RuleFan seconds={seconds} down={a.type==='expand'} head={a.rule.lhs}
          body={rhs?[...rhs].map(x=>symbol(m,x)):['ε']}/>
        {goto?<code>{goto}</code>:ll?<p>{rhs?'逆序压入 '+[...rhs].reverse().join(' '):'只弹栈，不读入'}</p>:
          derive?<p>替换第 {(a.at??0)+1} 个符号</p>:<p>新句型 <code>{full(after.order.map(k=>after.nodes[k].symbol).join('')+suffix)}</code></p>}
        {a.code&&<code>{a.code}</code>}
        {a.value!==undefined&&a.value!=='error'&&<p>归约值 <b>{a.value}</b></p>}
      </>}
      {(a.type==='match'||a.type==='shift')&&<>
        <div className="pr-transfer">
          <div><small>读入</small><strong>{raw}</strong></div>
          <motion.span initial={seconds?{x:-11}:false} animate={{x:0}} transition={tween(seconds*.74)}><MoveRight/></motion.span>
          <div><small>{ll?'匹配栈顶':'压栈'}</small><strong>{ll?top:token}</strong></div>
        </div>
        {a.target!==undefined&&<p>进入状态 <b>{a.target}</b></p>}
        {a.code&&<code>{a.code}</code>}
        <p>下一个单元 <code>{run.tokens[after.pos]??'$'}</code></p>
      </>}
      {(a.type==='decide'||a.type==='error'&&branches)&&<>
        <div className="pr-alternatives">
          {a.choices?.map(c=><div key={c} className={a.chosen===c?'picked':''}>
            <code>{c}</code> {c.startsWith('s')?'移入 '+token:c.startsWith('r')?
              '归约 '+(run.g.rules[+c.slice(1)-1]?.rhs||'ε'):'接受'}{a.chosen===c&&<Check size={15}/>}
          </div>)}
        </div>
        <p>{a.reason??'同一格有多个动作，无法继续。'}</p>
      </>}
      {a.type==='error'&&!branches&&<>
        <div className="pr-big"><b>{token}</b><CircleAlert/></div>
        <p>{where?valid.length?'可用列 '+valid.join('、'):'此行没有可用动作':'栈顶期望 '+top+'，实际读到 '+token+'。'}</p>
      </>}
      {a.type==='recover'&&a.recovery&&<>
        <div className="pr-big"><code>error</code><ArrowRight/><b>;</b></div>
        <p>弹出 {a.recovery.popped} 项，丢弃 {a.recovery.dropped} 个单元，保留分号。</p>
      </>}
      {accepts&&<>
        {rows.length?<div className="pr-readback" data-pan="">
          <p>最右推导 · 点击回看</p>
          {rows.map(([i,from,to])=>{
            const at=ctx.time.reduce<number[]>((all,r,j)=>r?.run===run&&r.action.type==='reduce'?[j,...all]:all,[])[+i-1]
            return <button type="button" key={i} title={'回看 '+from+' ⇒ '+to}
              onClick={()=>ctx.jump(at)}><small>{i}</small>{from} ⇒ {to}</button>
          })}
        </div>:<>
          <div className="pr-big"><CircleCheck/><b>{a.value??target}</b></div>
          {a.code?<code>{a.code}</code>:<p>{ll?'符号栈与输入同时到达 $。':derive?'叶子从左到右拼成 '+line+'。':a.value?'本句分析完毕。':'栈顶为 '+target+'，输入已读完。'}</p>}
        </>}
      </>}
    </div>}
  </aside>
}

function Workbench({ctx,m}:{ctx:Context;m:ParseMoment}) {
  const [ref,width]=useSize()
  const trace=useProvenance(ctx,m)
  return <div className="pr-pair">
    <div className="pr-bench" ref={ref}>
      <Forest ctx={ctx} width={width} m={m} trace={trace}/>
      <Rails ctx={ctx} width={width} m={m} trace={trace}/>
    </div>
    <Decision m={m} ctx={ctx} key={ctx.index}/>
  </div>
}

function lessonContent(ctx:Context,frame:TeachingFrame):ReactNode {
  const m=ctx.time[ctx.index]
  if(m) return <Workbench key={ctx.time.findIndex(t=>t?.run===m.run)} ctx={ctx} m={m}/>
  const {fig,index}=ctx
  if(frame.diagnosis)return <RecoveryRail ctx={ctx} d={frame.diagnosis}/>
  if(frame.chartFailure)return <Witness ctx={ctx} f={frame.chartFailure}/>
  if(fig.kind==='table'){
    if(frame.item)return <StateLens key={index} ctx={ctx} fig={fig} item={frame.item}/>
    if(fig.head[0]==='栈顶'||fig.head[0]==='状态'&&fig.head[1]!=='项')return <ActionGrid key={index} ctx={ctx} fig={fig}/>
    if(fig.head[2]==='FIRST')return <SetStudio ctx={ctx} fig={fig}/>
    if(fig.head[0]==='产生式'||fig.head[0]==='编号')return <Productions key={index} ctx={ctx} fig={fig}/>
    if(fig.head[0]==='方法')return <Compare ctx={ctx} fig={fig}/>
    if(fig.head[0]==='共同的项')return <Merge key={index} ctx={ctx} fig={fig}/>
    if(fig.head[0]==='合并后'||fig.head[1]==='项')return <Collection key={index} ctx={ctx} fig={fig}/>
    if(ctx.id==='4.3')return <Rewrite ctx={ctx} fig={fig}/>
  }
  if(fig.kind==='trace'){
    if(ctx.id==='4.9'&&index===ctx.frames.length-1)return <YaccResults ctx={ctx} fig={fig}/>
    if(index===0)return <Intro ctx={ctx} fig={fig} m={ctx.time.find(Boolean)}/>
  }
  return null
}
function subtitle(ctx:Context) {
  const m=ctx.time[ctx.index]
  if(!m)return 'caption' in ctx.fig?ctx.fig.caption:ctx.frames[ctx.index].title
  if(m.run.direction==='derive')return m.run.method+' · '+(m.action.type==='accept'?'终结符串':'分析树')
  const status=m.action.type==='decide'?'裁决前':m.action.type==='error'?'停止位置':m.action.type==='start'?'初始栈':
    m.action.type==='accept'?'分析完成':'执行后'
  return m.run.method+' · '+status+' · 已读 '+m.after.pos+'/'+m.run.tokens.length
}

export default function Parsing(props:VisualProps) {
  const {index,previous,speed,reduced,frames,pause,fallback}=props
  const time=useMemo(()=>parseTimeline(frames),[frames])
  const [inspect,setInspect]=useState(false)
  const seconds=reduced||previous===index?0:.91/Math.max(.5,speed)
  const ctx={...props,time,seconds}
  const frame=frames[index] as TeachingFrame
  const body=frame&&lessonContent(ctx,frame)
  if(!body) return fallback
  return <div className="pr-root" data-static={reduced?'yes':undefined}>
    <header className="pr-top">
      <div><span>{inspect?'步骤数据':subtitle(ctx)}</span>
        {!inspect&&time[index]&&Object.keys(time[index].after.nodes).length>0&&<small>点选结点回看</small>}
      </div>
      <button type="button" aria-pressed={inspect} title={inspect?'返回动画':'查看此步骤的完整数据'}
        onClick={()=>{pause();setInspect(!inspect)}}>
        {inspect?<><ArrowLeft size={15}/>回到图解</>:'步骤数据'}
      </button>
    </header>
    {inspect?<div className="pr-original">{fallback}</div>:body}
  </div>
}

function ButtonJump({ctx,to,children}:{ctx:Context;to:number;children:ReactNode}) {
  if(to<0||to>=ctx.frames.length)return null
  return <button type="button" className="pr-jump" title={'第 '+(to+1)+' 步 · '+ctx.frames[to].title}
    onClick={()=>ctx.jump(to)}>{children}<ChevronRight size={15}/></button>
}
const itemIndex=(ctx:Context,q:number)=>ctx.frames.findIndex(f=>(f as TeachingFrame).item?.q===q)
function Inspector({label,tone='',children}:{label:string;tone?:string;children:ReactNode}) {
  return <aside className={'pr-inspector '+tone}>
    <div className="pr-strip"><strong>{label}</strong></div>
    <div className="pr-decision">{children}</div>
  </aside>
}

function ActionGrid({ctx,fig}:{ctx:Context;fig:Grid}) {
  const {data,head,active}=fig, {time,seconds}=ctx
  const ll=head[0]==='栈顶'
  const first=time.find(m=>m?.action.lookup)
  const hit=first?.action.lookup
  const start=active?.[0]??(hit&&first?[data.findIndex(r=>r[0]===hit.row),head.indexOf(look(first))]:[0,1])
  const [[row,col],select]=useState([Math.max(0,start[0]),Math.max(1,start[1])])
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=ref.current, cell=box?.querySelector('button[aria-pressed="true"]')
    if(!box||!cell)return
    const a=box.getBoundingClientRect(),b=cell.getBoundingClientRect()
    if(b.top<a.top+40||b.bottom>a.bottom-5)box.scrollTop+=b.top-a.top-(a.height-b.height)/2
    if(b.left<a.left+40||b.right>a.right-5)box.scrollLeft+=b.left-a.left-(a.width-b.width)/2
  },[row,col])
  const current=data[row], token=head[col], value=current[col]
  const goto=!ll&&isVar(token), vacant=value==='·'
  const choices=value.split(ll?' ／ ':' / ')
  const used=time.findIndex(m=>m&&m.action.lookup?.row===current[0]&&look(m)===token)
  const ruleList=ctx.frames[0].fig
  const decode=(v:string)=>{
    if(vacant)return '此格为空'
    if(ll)return current[0]+' → '+v
    if(goto)return '进入 I'+v
    if(v==='acc')return '接受'
    if(v.startsWith('s'))return '移入 '+token+'，进入 I'+v.slice(1)
    return '归约 '+(ruleList.kind==='table'?ruleList.data[+v.slice(1)]?.[1]??v:v)
  }
  return <div className="pr-pair">
    <div className="pr-scroll pr-table" ref={ref} data-pan="">
      <table>
        <thead><tr>{head.map((x,j)=><th key={j} className={col===j?'on':!ll&&isVar(x)?'goto':''}>{x}</th>)}</tr></thead>
        <tbody>{data.map(([r,...xs],i)=><tr key={i}>
          <th className={row===i?'on':''}>{r}</th>
          {xs.map((s,k)=>{
            const j=k+1, selected=i===row&&j===col, conflict=active?.some(([a,b])=>a===i&&b===j)
            const tone=conflict?'conflict':s==='·'?'vacant':!ll&&isVar(head[j])?'goto':s==='acc'?'accept':''
            return <td key={j} className={(row===i||col===j?'cross ':'')+tone}>
              <motion.button type="button" aria-pressed={selected} title={'['+r+', '+head[j]+'] = '+s}
                initial={seconds&&s!=='·'?{scale:.8,y:-5,opacity:.25}:false}
                animate={{scale:1,y:0,opacity:1}} transition={tween(seconds*.44,seconds*.05*Math.min(i+j,9))}
                onClick={()=>{ctx.pause();select([i,j])}}>{s}</motion.button>
            </td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <Inspector label={(ll?'M':goto?'GOTO':'ACTION')+'['+current[0]+', '+token+']'}
      tone={choices.length>1?'pr-warn':vacant?'pr-bad':goto?'pr-purple':''}>
      <div className="pr-cross" key={row+'.'+col}><b>{current[0]}</b><span>×</span><b>{token}</b><ArrowRight size={16}/><strong>{value}</strong></div>
      {choices.map((c,i)=><code key={i}>{decode(c)}</code>)}
      <p>{choices.length>1?'同一格有多个候选。':vacant?goto?'没有这条转移。':'在这里报告语法错误。':ll&&value==='ε'?'弹出栈顶，输入位置不变。':'点选表格，检查其他单元。'}</p>
      <ButtonJump ctx={ctx} to={used}>回看这次查表</ButtonJump>
      {!ll&&used===-1&&<ButtonJump ctx={ctx} to={itemIndex(ctx,goto&&!vacant?+value:row)}>查看相关项集</ButtonJump>}
    </Inspector>
  </div>
}

function StateLens({ctx,fig,item}:{ctx:Context;fig:Grid;item:BuiltState}){
  const {q,from,via,edges}=item
  const [focus,pick]=useState(()=>via?Math.max(0,fig.data.findIndex(r=>r[1].includes(via+'·'))):0)
  const {data}=fig,{seconds}=ctx
  const row=data[focus], localized=row.length===4
  const [lhs,rhs]=row[1].split(' → '),dot=rhs.indexOf('·')
  const ahead=rhs[dot+1], incoming=dot&&rhs[dot-1]===via
  const go=edges.find(([c])=>c===ahead)
  const state=(i:number)=>{
    const n=itemIndex(ctx,i)
    return <button type="button" className={'pr-state '+(i===q?'current':'')} title={n===-1?'此状态见完整项集族':'项集 I'+i}
      disabled={n<0||i===q} onClick={()=>ctx.jump(n)}>I<sub>{i}</sub></button>
  }
  const provenance=incoming?'圆点刚刚越过 '+via+'。':dot===0&&!q&&row[0]==='0'?'增广开始项，圆点在最左边。':dot===0?'闭包加入的候选从头开始。':'检查圆点之后的符号。'
  return <div className="pr-pair">
    <div className="pr-states">
      <div className="pr-route">
        {from!==undefined?<>{state(from)}
          <div><code>{via}</code><motion.i initial={seconds?{scaleX:0}:false} animate={{scaleX:1}} transition={tween(seconds*.7)}/><ChevronRight size={17}/></div>
        </>:<span>初始闭包</span>}{state(q)}
        <small>{data.length} 项{localized?'（合并向前看）':''}</small>
      </div>
      <div className="pr-scroll pr-items" data-pan="">
        {data.map((r,i)=>{
          const [x,right]=r[1].split(' → ')
          const [l,t]=right.split('·')
          return <motion.button type="button" key={i} aria-pressed={i===focus} title={r.join(' · ')}
            onClick={()=>{ctx.pause();pick(i)}} initial={seconds?{x:-13,opacity:.3}:false}
            animate={{x:0,opacity:1}} transition={tween(seconds*.54,seconds*Math.min(.38,.056*i))}>
            <small>{r[0]}</small>
            <code><Formula text={x}/> → <b><Formula text={l}/></b><i/><Formula text={t}/></code>
            {localized&&<em>{r[2]}</em>}
            <span>{r.at(-1)}</span>
          </motion.button>
        })}
      </div>
      <div className="pr-edges">
        {edges.length?<><span>沿边前往</span>
          {edges.map(([s,d])=><button type="button" key={s} className={s===ahead?'on':''} disabled={itemIndex(ctx,d)<0}
            onClick={()=>ctx.jump(itemIndex(ctx,d))} title={'GOTO(I'+q+', '+s+') = I'+d}>
            {s}<ArrowRight size={13}/>I{d}
          </button>)}</>:<span>无出边 · 检查完成项</span>}
      </div>
    </div>
    <Inspector label={'规则 '+row[0]+(ahead?' · 移动圆点':' · 完成项')} tone={!ahead?'pr-good':''}>
      <div className="pr-dots">
        <code><Formula text={lhs}/> →</code>
        <div>
          {[...rhs.replace('·','')].map((s,i)=><b key={i} className={i<dot?'read':''}>{s}</b>)}
          <motion.i key={focus} initial={seconds&&incoming?{x:(dot-1)*20}:false}
            animate={{x:dot*20}} transition={tween(seconds*.72)}/>
        </div>
      </div>
      <p>{provenance}</p>
      {localized&&<p>向前看 <code>{row[2]}</code></p>}
      {go?<><code>GOTO(I{q}, {ahead}) = I{go[1]}</code>
        <ButtonJump ctx={ctx} to={itemIndex(ctx,go[1])}>查看下一项集</ButtonJump></>:<code>{row.at(-1)}</code>}
    </Inspector>
  </div>
}

// Large canonical collections can have several thousand items. Display one
// complete state at a time while keeping its number and neighbours selectable.
function Collection({ctx,fig}:{ctx:Context;fig:Grid}){
  const merge=fig.head[0]==='合并后'
  const [active,pick]=useState(fig.data[0][0])
  const names=[...new Set(fig.data.map(r=>r[0]))]
  const selected=fig.data.filter(r=>r[0]===active)
  const origins=merge?selected[0][1].split('、'):[]
  const index=merge?ctx.frames.findIndex(f=>f.title==='合并为 L'+active):itemIndex(ctx,+active.slice(1))
  return <div className="pr-pair">
    <div className="pr-collection">
      <div className="pr-choices" data-pan="">
        {names.map(n=><button type="button" key={n} aria-pressed={n===active} onClick={()=>{ctx.pause();pick(n)}}>
          {merge?'L':''}{n}
        </button>)}
      </div>
      <div className="pr-scroll" data-pan="" key={active}>
        {merge?<div className="pr-unite">
          {origins.map(n=><motion.code key={n} initial={ctx.seconds?{y:-9}:false} animate={{y:0}} transition={tween(ctx.seconds*.5)}>{n}</motion.code>)}
          <ArrowRight size={19}/><b>L{active}</b>
        </div>:selected.map(([,item,look],i)=>{
          const [left,right]=item.split('·')
          return <motion.div className="pr-summary-item" key={item}
            initial={ctx.seconds?{x:-8,opacity:.35}:false} animate={{x:0,opacity:1}} transition={tween(ctx.seconds*.5,Math.min(.35,.04*i)*ctx.seconds)}>
            <code>{left}<b>·</b>{right}</code><code>{look}</code>
          </motion.div>
        })}
      </div>
    </div>
    <Inspector label={(merge?'合并到 L':'查看 ')+active}>
      {merge?<p>合并 {origins.length} 个同核心状态，得到 {selected[0][2]} 个 LR(1) 项。</p>:
        <p>共 {selected.length} 行。圆点标记已识别部分的末尾，右侧列出向前看集合。</p>}
      <code>{fig.footer}</code>
      <ButtonJump ctx={ctx} to={index}>回看状态构造</ButtonJump>
    </Inspector>
  </div>
}

function Productions({ctx,fig}:{ctx:Context;fig:Grid}) {
  const {head,data}=fig, {seconds,time}=ctx
  const [focus,pick]=useState(0)
  const numbered=head[0]==='编号'
  const row=data[focus], column=numbered?1:0
  const [lhs,body]=row[column].split(' → ')
  const used=time.findIndex(m=>m?.action.rule&&rule(m).replaceAll(' ','')===row[column].replaceAll(' ',''))
  const parts=body.includes(' ')||body==='COUNT'?body.split(' '):[...body]
  return <div className="pr-pair">
    <div className="pr-scroll pr-items pr-productions" data-pan="">
      <div><span>产生式</span><span>{head.at(-1)}</span></div>
      {data.map((r,i)=><motion.button type="button" key={i} aria-pressed={focus===i}
        initial={seconds?{opacity:0,x:-8}:false} animate={{opacity:1,x:0}} transition={tween(seconds*.5,seconds*Math.min(.42,i*.06))}
        onClick={()=>{ctx.pause();pick(i)}}>
        {numbered&&<small>{r[0]}</small>}
        <code><Formula text={r[column]}/></code><span>{r.at(-1)}</span>
      </motion.button>)}
    </div>
    <Inspector label={numbered?focus?'归约规则 r'+focus:'增广开始项':head[1]==='动作'?'语义动作':'预测集合'}>
      <RuleFan key={focus} head={lhs} body={parts} down={!numbered&&head[1]!=='动作'} seconds={seconds}/>
      <code>{row.at(-1)}</code>
      <p>{numbered?focus?'完成项能否归约还取决于构表方法。':'只有增广规则完成且向前看为 $ 时才接受。':
        head[1]==='动作'?'$1 起从左向右编号，$$ 代表左部。':'遇到集合里的单元可以选择本规则。'}</p>
      {used>=0?<ButtonJump ctx={ctx} to={used}>查看使用位置</ButtonJump>:
        numbered&&<ButtonJump ctx={ctx} to={itemIndex(ctx,0)}>查看初始闭包</ButtonJump>}
    </Inspector>
  </div>
}

const setTokens=(s?:string)=>s&&s!=='∅'&&s!=='{}'?s.slice(1,-1).split(', '):[]
function originOf(fig:Grid,prior:Grid|undefined,idx:number,col:number,x:string) {
  const v=fig.data[idx][0], first=col===2
  if(!prior)return '把 $ 放入开始符号的 FOLLOW。'
  if(!x)return first?'尚未找到可推导出的首符号。':'尚未找到它的后继。'
  const read=(v:string,c:number)=>setTokens(prior.data.find(r=>r[0]===v)?.[c])
  const heads=(s:string)=>{
    const seen:string[]=[]
    for(const y of s) {
      if(!isVar(y))return [...seen,y]
      const tokens=read(y,2)
      seen.push(...tokens.filter(t=>t!=='ε'))
      if(!tokens.includes('ε'))return seen
    }
    return [...seen,'ε']
  }
  if(first) {
    const rhs=fig.data[idx][1].split(' | ').find(s=>heads(s==='ε'?'':s).includes(x))
    if(rhs)return v+' → '+rhs+'，'+x+' 属于 FIRST('+rhs+')。'
  } else {
    if(idx===0&&x==='$')return '开始符号后面可以是输入结束标记。'
    for(const [lhs,rhs] of fig.data)for(const b of rhs.split(' | ')){
      for(const [j,s] of [...b].entries()){
        if(s!==v)continue
        const tail=b.slice(j+1), set=heads(tail)
        if(set.includes(x))return lhs+' → '+b+'，后缀 '+tail+' 的 FIRST 包含 '+x+'。'
        if(set.includes('ε')&&read(lhs,3).includes(x))return lhs+' → '+b+'，'+(tail?'后缀可空':'已到末尾')+'，从 FOLLOW('+lhs+') 继承 '+x+'。'
      }
    }
  }
  return '本轮沿用上一轮的符号。'
}
function SetStudio({ctx,fig}:{ctx:Context;fig:Grid}) {
  const {index,frames,seconds}=ctx
  const prev=frames[index-1]?.fig
  const prior=prev?.kind==='table'&&prev.head[2]==='FIRST'?prev:undefined
  const focus=fig.active?.[0]??[0,fig.caption?.includes('FIRST')?2:3]
  const [sel,pick]=useState<{index:number;i:number;j:number;x:string}>()
  const tokens=(i:number,j:number)=>setTokens(fig.data[i][j])
  const newToken=(i:number,j:number,x:string)=>!setTokens(prior?.data[i][j]).includes(x)
  const first=tokens(focus[0],focus[1])
  const {i,j,x}=sel?.index===index?sel:{i:focus[0],j:focus[1],x:first.find(s=>newToken(focus[0],focus[1],s))??first[0]??''}
  const origin=originOf(fig,prior,i,j,x)
  return <div className="pr-pair">
    <div className="pr-setboard pr-scroll" data-pan="">
      <div className="pr-setline"><span>产生式</span><span>FIRST</span><span>FOLLOW</span></div>
      {fig.data.map(([v,rhs],a)=><div className="pr-setline" key={v}>
        <code><Formula text={v+' → '+rhs}/></code>
        {[2,3].map(b=><div key={b}>
          {tokens(a,b).length?tokens(a,b).map((t,n)=>{
            const hot=newToken(a,b,t)
            return <motion.button type="button" key={t} title={originOf(fig,prior,a,b,t)}
              className={hot?'new':''} aria-pressed={a===i&&b===j&&t===x}
              onClick={()=>{ctx.pause();pick({index,i:a,j:b,x:t})}}
              initial={seconds&&hot?{x:b===2?-37:-58,y:-10,opacity:0}:false}
              animate={{x:0,y:0,opacity:1}} transition={tween(seconds*.66,seconds*.045*Math.min(8,n+a))}>{t}</motion.button>
          }):<small>∅</small>}
        </div>)}
      </div>)}
    </div>
    <Inspector label={frames[index].title} tone={j===3?'pr-purple':''}>
      <div className="pr-big">
        {x&&<motion.b key={x+index} initial={seconds?{x:-20}:false} animate={{x:0}} transition={tween(seconds*.6)}>{x}</motion.b>}
        {x&&<ArrowRight size={18}/>}<code>{fig.head[j]}({fig.data[i][0]})</code>
      </div>
      <p>{origin}</p>
      <code>{fig.footer}</code>
    </Inspector>
  </div>
}

function RecoveryRail({ctx,d}:{ctx:Context;d:RecoveryTrace}) {
  const {frames,seconds}=ctx, {input,begin,end,phase,check}=d
  const init=phase==='init', done=phase==='end', advanced=phase==='skip'||phase==='edits'
  const focus=done?input.length:advanced?end:begin+(check?.at??0)
  const [ref,width]=useSize()
  const ms=frames.map(f=>(f as TeachingFrame).diagnosis)
  const targets=new Map<number,number>(), errors=new Set<number>()
  ms.forEach((row,i)=>{
    if(row?.phase!=='check'||!row.check)return
    const k=row.begin+row.check.at
    targets.set(k,i)
    if(row.check.error)errors.add(k)
  })
  let x=9
  const tokens=[...input,'$'].map((s,i)=>{
    const w=Math.max(32,Math.min(9,s.length)*8+15)
    const at=x
    x+=w+7
    return {s,i,at,w,c:at+w/2}
  })
  const fullWidth=Math.max(x+2,width-4)
  const pad=(fullWidth-x)/2
  const stack:number[]=[], links:{a:number;b:number}[]=[]
  for(const {i,s} of tokens.slice(begin,Math.min(end,focus))){
    if(s==='(') stack.push(i)
    else if(s===')'&&stack.length)links.push({a:stack.pop()!,b:i})
  }
  const camera=useCamera({x:(tokens[focus]?.c??0)+pad,y:58},seconds)
  const edit=check?begin+check.at:0
  const line=input.slice(begin,end)
  const expected=check?.operand?'操作数或左括号':check?.depth?'运算符或右括号':'运算符或语句结束'
  const before=ms[ctx.previous]
  const selected=init?0:done?input.length:begin+(check?.at??0)
  const n=check?.depth??0
  const event=check?.error?'发现异常':selected===end?'结构完整':'匹配单元'
  return <div className="pr-pair">
    <div className="pr-scan" ref={ref}>
      <div className="pr-tape" data-pan="" ref={camera}>
        <div style={{width:fullWidth}}>
          <svg width={fullWidth} height="107" aria-hidden="true">
            {links.map(({a,b})=>{
              const x1=pad+tokens[a].c,x2=pad+tokens[b].c,h=Math.min(50,(b-a)*5+13)
              return <motion.path key={a} d={'M'+x1+' 48 C'+x1+' '+(48-h)+' '+x2+' '+(48-h)+' '+x2+' 48'}
                stroke="var(--green)" strokeWidth="1.7" fill="none" initial={seconds?{pathLength:0}:false}
                animate={{pathLength:1}} transition={tween(seconds*.75)}/>
            })}
            {stack.map((a,i)=>{
              const x1=pad+tokens[a].c,x2=pad+tokens[focus].c,h=Math.max(20,47-i*5)
              return <motion.path key={'open'+a} animate={{d:'M'+x1+' 48 C'+x1+' '+(48-h)+' '+x2+' '+(48-h)+' '+x2+' 38'}}
                stroke="var(--orange)" strokeWidth="1.6" strokeDasharray="4 4" fill="none" transition={tween(seconds*.7)}/>
            })}
            {advanced&&end>edit&&<motion.rect x={pad+tokens[edit].at-3} y="40" height="44" rx="12"
              initial={{width:0}} animate={{width:tokens[end].at-tokens[edit].at}} transition={tween(seconds*.9)}
              fill="var(--red)" opacity=".11"/>}
          </svg>
          {tokens.map(({s,i,at,w})=>{
            const to=targets.get(i)
            const tone=i===selected&&check?.error?'bad':i===focus&&!done&&!init?'now':!init&&i<focus?
              errors.has(i)?'bad':targets.has(i)?'ok':'passed':s===';'?'sync':''
            return <button type="button" key={i} style={{left:pad+at,width:w}} className={tone}
              title={s+(to!==undefined?' · 回看第 '+(to+1)+' 步':'')} disabled={to===undefined}
              onClick={()=>to!==undefined&&ctx.jump(to)}>{brief(s,9)}</button>
          })}
          {!init&&!done&&<motion.div className="pr-reader" initial={false} animate={{x:pad+tokens[focus].c-8}} transition={tween(seconds*.72)}><ArrowUpFromLine size={16}/></motion.div>}
        </div>
      </div>
      {phase==='edits'?<div className="pr-fixes" data-pan="">
        {d.fixes?.map(([replacement,why])=>{
          const next=replacement.split(' ')
          let diff=0
          while(diff<line.length&&line[diff]===next[diff])diff++
          const insert=next.length>line.length
          return <div key={replacement}>
            <span>{why}</span>
            <code>{next.slice(0,diff).join(' ')}{' '}
              <motion.b className={insert?'added':'deleted'} initial={seconds?{y:insert?-13:8}:false} animate={{y:0}} transition={tween(seconds*.7)}>
                {insert?next[diff]:line[diff]}
              </motion.b>{' '}{next.slice(diff+(insert?1:0)).join(' ')}</code>
          </div>
        })}
      </div>:<div className="pr-brackets">
        <span>{advanced?'清空括号栈':'未闭合的括号'}</span>
        <div>
          {Array.from({length:Math.min(8,advanced?0:n)},(_,i)=>
            <motion.b key={i} initial={seconds?{y:-28,opacity:.3}:false} animate={{y:0,opacity:1}} transition={tween(seconds*.62)}>(</motion.b>)}
          {n>8&&!advanced&&<span>…</span>}
          {(!n||advanced)&&<code>∅</code>}
        </div>
        <code>深度 {advanced?0:n}</code>
      </div>}
    </div>
    <Inspector label={init?'检查表达式':done?'检查结束':advanced?phase==='edits'?'局部修复':'同步恢复':event}
      tone={advanced?'pr-warn':check?.error?'pr-bad':done||selected===end?'pr-good':''}>
      {done?<><div className="pr-totals"><b>{d.good}<small>通过</small></b><b>{d.bad}<small>有错</small></b></div>
        <p>点击输入单元，回看对应检查。</p></>:
        advanced?<><div className="pr-big"><b>{brief(tokens[edit].s,7)}</b><MoveRight/><code>{tokens[end].s}</code></div>
          <p>{phase==='edits'?'候选通过了结构检查。原句不变。':end<input.length?'跳到分号后，从下一句重新开始。':'跳到输入末尾，结束检查。'}</p></>:
          <>
            <div className="pr-checkpoint">
              <motion.strong key={selected} initial={seconds&&before?.phase==='check'?{x:-10}:false} animate={{x:0}} transition={tween(seconds*.6)}>
                {brief(tokens[selected].s,9)}
              </motion.strong>
              <ArrowDown size={17}/>
              <span>{init?'操作数或左括号':expected}</span>
            </div>
            <p>{init?'分号是语句之间的同步点。':check?.error?'实际单元不符合当前位置的要求。':selected===end?'括号已闭合，可以结束本句。':'匹配前 · 当前单元符合要求。'}</p>
          </>}
    </Inspector>
  </div>
}

function Rewrite({ctx,fig}:{ctx:Context;fig:Grid}) {
  const {frames,index,seconds}=ctx
  const prior=frames[index-1]?.fig
  const prev=prior?.kind==='table'?prior.data:[]
  const [selected,pick]=useState<{index:number;row:number}>()
  const row=selected?.index===index?selected.row:fig.active?.[0]?.[0]??0
  const [v,body,conflict]=fig.data[row]
  const before=prev.find(r=>r[0]===v)?.[1]
  const heads=body.split(' | ')
  const common=commonPrefix(heads)
  const recursive=heads.find(s=>s.startsWith(v))
  const changed=!!index&&body!==before
  const direct=!!recursive
  return <div className="pr-pair">
    <div className="pr-scroll pr-rewrite" data-pan="">
      {fig.data.map(([x,body,collision],i)=>{
        const parts=body.split(' | '), prefix=commonPrefix(parts)
        const created=prev.find(r=>r[0]===x)?.[1]!==body
        return <motion.button type="button" key={x} aria-pressed={i===row}
          title={x+' → '+body+' · 冲突列 '+collision}
          initial={seconds?{y:-37,opacity:0}:false} animate={{y:0,opacity:1}} transition={tween(seconds*.73)}
          onClick={()=>{ctx.pause();pick({index,row:i})}}>
          <b>{x}</b><MoveRight size={18}/>
          <div>
            {parts.map((s,n)=>{
              const mark=s.startsWith(x)?1:prefix&&s.startsWith(prefix)?prefix.length:0
              return <motion.code key={s} layout={ctx.reduced?false:'position'}
                initial={created&&seconds?{x:-28,opacity:.15,y:8}:false} animate={{x:0,y:0,opacity:1}}
                transition={tween(seconds*.68,seconds*Math.min(.28,.04*n))}>
                {mark>0&&<em className={s.startsWith(x)?'recur':''}>{s.slice(0,mark)}</em>}{s.slice(mark)}
              </motion.code>
            })}
          </div>
          {collision!=='—'?<small>冲突 {collision}</small>:<Check size={17}/>}
        </motion.button>
      })}
    </div>
    <Inspector label={changed?before?'替换候选':'新增非终结符':direct?'直接左递归':common?'共同前缀':'预测冲突列'}
      tone={changed?'pr-purple':direct||common||conflict!=='—'?'pr-warn':'pr-good'}>
      {changed&&before&&<><code>{v} → {before}</code><ArrowDown size={16}/></>}
      <motion.strong key={v+body} className="pr-rule" initial={seconds?{y:-12}:false} animate={{y:0}} transition={tween(seconds*.65)}>
        <Formula text={v+' → '+body}/>
      </motion.strong>
      <p>{direct?'右部 '+recursive+' 以自身开头。':common?'多个候选以 '+common+' 开头。':conflict==='—'?'本行每格至多有一个候选。':'多个候选都可以在 '+conflict+' 上展开。'}</p>
      <code>{conflict==='—'?'无预测冲突':'冲突列 '+conflict}</code>
    </Inspector>
  </div>
}

function commonPrefix(xs:string[]){
  let prefix=''
  xs.forEach((a,i)=>xs.slice(i+1).forEach(b=>{
    let n=0
    while(n<a.length&&a[n]===b[n])n++
    if(n>prefix.length)prefix=a.slice(0,n)
  }))
  return prefix
}

function Compare({ctx,fig}:{ctx:Context;fig:Grid}) {
  const {seconds}=ctx
  const [focus,pick]=useState(Math.max(0,fig.data.findIndex(row=>row[0]===ctx.values.mode)))
  const max=Math.max(...fig.data.map(r=>+r[1]))
  const row=fig.data[focus]
  return <div className="pr-pair">
    <div className="pr-compare">
      {fig.data.map(([name,n,bad],i)=><button type="button" key={name} aria-pressed={focus===i}
        title={name+' · '+n+' 个状态，'+bad+' 个冲突格'} onClick={()=>{ctx.pause();pick(i)}}>
        <strong>{name}</strong>
        <div>
          <div><span>状态数</span><code>{n}</code></div>
          <motion.i initial={seconds?{width:0}:false} animate={{width:100*(+n)/max+'%'}} transition={tween(seconds*.8,seconds*i*.1)}/>
        </div>
        <em className={+bad?'warn':''}>{bad} 冲突格</em>
      </button>)}
    </div>
    <Inspector label={row[0]} tone={+row[2]?'pr-warn':'pr-good'}>
      <p>归约列依据</p>
      <strong>{row[3]}</strong>
      <p>共 {row[1]} 个状态，{row[2]} 个冲突格。</p>
      <p>{ctx.values.mode===row[0]?'后续步骤正在使用此方法。':'可在上方切换构表方法。'}</p>
    </Inspector>
  </div>
}

function Merge({ctx,fig}:{ctx:Context;fig:Grid}) {
  const [focus,pick]=useState(0)
  const {seconds}=ctx,row=fig.data[focus]
  const states=fig.head.slice(1,-1), union=setTokens(row.at(-1))
  const conflict=fig.caption?.includes('发生冲突')
  const collisions=union.filter(t=>fig.data.filter(r=>r[0].endsWith('·')&&setTokens(r.at(-1)).includes(t)).length>1)
  return <div className="pr-pair">
    <div className="pr-merge">
      <div className="pr-merge-tabs" data-pan="">
        {fig.data.map(([key],i)=><button type="button" key={key} aria-pressed={i===focus} onClick={()=>{ctx.pause();pick(i)}}>{key}</button>)}
      </div>
      <div className="pr-union" data-pan="">
        {states.map((state,i)=><div key={state}>
          <strong>{state}</strong>
          <div>{setTokens(row[i+1]).map(x=><code key={x}>{x}</code>)}</div>
        </div>)}
      </div>
      <div className="pr-converge" key={focus}>
        <svg viewBox="0 0 300 46" preserveAspectRatio="none" aria-hidden="true">
          {states.slice(0,12).map((s,i)=>{
            const x=(i+.5)*300/Math.min(12,states.length)
            return <motion.path key={s} d={'M'+x+' 0 C'+x+' 22 150 18 150 46'} stroke="var(--blue)"
              fill="none" strokeWidth="1.7" vectorEffect="non-scaling-stroke"
              initial={seconds?{pathLength:0}:false} animate={{pathLength:1}} transition={tween(seconds*.63)}/>
          })}
        </svg>
        <div>{union.map((x,i)=><motion.code key={x} initial={seconds?{y:-55,x:(i-(union.length-1)/2)*30,opacity:.3}:false}
          animate={{x:0,y:0,opacity:1}} transition={tween(seconds*.65,seconds*.11)}>{x}</motion.code>)}</div>
      </div>
    </div>
    <Inspector label={ctx.frames[ctx.index].title} tone={conflict?'pr-warn':'pr-good'}>
      <strong className="pr-rule">{row[0]}</strong>
      <p>合并向前看后</p><code>{row.at(-1)}</code>
      <p>{conflict?collisions.length?'多个完成项同时要求在 '+collisions.join('、')+' 列归约。':
        '新状态有冲突，请检查其他项的归约列。':'此状态没有多重动作。'}</p>
    </Inspector>
  </div>
}

function Intro({ctx,fig,m}:{ctx:Context;fig:Rows;m?:ParseMoment}) {
  const [focus,pick]=useState(0)
  const {seconds}=ctx
  const tokens=m?.run.tokens??(ctx.values.word?[...ctx.values.word]:[])
  const printed=tokens.length?tokens:['ε']
  const item=printed[focus]??printed[0]
  const kind=m&&tokens.length?look(m,focus):item
  const to=ctx.time.findIndex(p=>p&&p.run===m?.run&&p.action.pos===focus&&['shift','match'].includes(p.action.type))
  const rules=fig.rows.filter(r=>r.label!=='输入'&&r.label!=='起点')
  return <div className="pr-pair">
    <div className="pr-intro">
      <div className="pr-map" data-pan="">
        {printed.map((s,i)=>{
          const translated=m&&tokens.length?look(m,i):s
          return <button type="button" key={i} onClick={()=>{ctx.pause();pick(i)}} aria-pressed={focus===i}
            title={'第 '+(i+1)+' 个单元 · '+s+' → '+translated}>
            <code>{s}</code>
            <ArrowDown size={15}/>
            <motion.b initial={seconds?{y:-22,opacity:0}:false} animate={{y:0,opacity:1}}
              transition={tween(seconds*.64,seconds*Math.min(.34,i*.04))}>{translated}</motion.b>
          </button>
        })}
      </div>
      <div className="pr-grammar">
        {rules.map(({label,cells},i)=><div key={i}><span>{label}</span><code>{cells[0]?.includes('→')?
          <Formula text={cells.join(' ')}/>:cells.join(' ')}</code></div>)}
      </div>
    </div>
    <Inspector label={m?.run.yacc?'词法接口':'输入和文法符号'}>
      <div className="pr-big"><code>{item}</code><ArrowRight size={18}/><b>{kind}</b></div>
      <p>{item==='ε'?'输入为空，不需要读入终结符。':kind===item?'这个单元直接参与匹配。':kind==='COUNT'?'传给语法分析器的值为 '+item+'。':'保留原始词素，查表时使用 n。'}</p>
      <ButtonJump ctx={ctx} to={to}>查看读入步骤</ButtonJump>
      <p>{fig.footer}</p>
    </Inspector>
  </div>
}

function YaccResults({ctx,fig}:{ctx:Context;fig:Rows}) {
  const accepts=ctx.time.flatMap((m,i)=>m?.action.type==='accept'?[{m,i}]:[])
  return <div className="pr-results" data-pan="">
    {accepts.map(({m,i},j)=>{
      const result=fig.rows[1].cells[j]
      return <motion.button type="button" key={i} className={result==='跳过'?'skipped':''}
        title={'回看第 '+(j+1)+' 句的结果'} onClick={()=>ctx.jump(i)}
        initial={ctx.seconds?{x:-17,opacity:.15}:false} animate={{x:0,opacity:1}} transition={tween(ctx.seconds*.6,ctx.seconds*.1*j)}>
        <small>{j+1}</small>
        <code>{m.run.tokens.join(' ')}</code>
        <ArrowRight size={17}/>
        <b>{result}</b>
        <ChevronRight size={16}/>
      </motion.button>
    })}
  </div>
}

function Witness({ctx,f}:{ctx:Context;f:Failure}) {
  const [round,pick]=useState(Math.max(0,f.rounds.length-1))
  const {s,start,phase,rounds}=f
  const active=phase!=='start'
  const facts=active?rounds.slice(0,round+1).flatMap((xs,i)=>xs.map(raw=>{
    const [,lhs,a,b]=/^([A-Z])\[(\d+),(\d+)\)$/.exec(raw)!
    return {lhs,from:+a,to:+b,born:i,raw}
  })):[]
  const width=Math.max(1,s.length)
  const letters=[...new Set([start,...facts.map(v=>v.lhs)])]
  const layers=letters.flatMap(lhs=>{
    const levels:number[][]=[]
    return facts.filter(v=>v.lhs===lhs).sort((a,b)=>a.from-b.from).map(v=>{
      let n=levels.findIndex(xs=>xs.at(-1)!<=v.from)
      if(n<0){n=levels.length;levels.push([])}
      levels[n].push(Math.max(v.from+.3,v.to))
      return {...v,layer:n}
    })
  })
  return <div className="pr-pair">
    <div className="pr-chart pr-scroll" data-pan="">
      <div style={{minWidth:width*35+15}}>
        <div className="pr-chart-tape">{[...full(s)].map((x,i)=><code key={i}>{x}</code>)}</div>
        <div className={'pr-target '+(phase==='end'?'fail':'')}>{start}[0,{s.length})</div>
        {letters.map(x=>{
          const spans=layers.filter(v=>v.lhs===x)
          if(!spans.length)return null
          return <div key={x} className="pr-spans" style={{height:Math.max(1,...spans.map(v=>v.layer+1))*27+5}}>
            {spans.map(v=><motion.code key={v.raw} title={v.raw}
              className={v.born===round?'fresh':''}
              style={{top:v.layer*27+2,left:100*v.from/width+'%',width:100*(v.to-v.from)/width+'%'}}
              initial={ctx.seconds?{scaleX:.04}:false} animate={{scaleX:1}} transition={tween(ctx.seconds*.72)}>{v.lhs}</motion.code>)}
          </div>
        })}
      </div>
    </div>
    <Inspector label={phase==='end'?'没有完整推导':'检查可推导区间'} tone={phase==='end'?'pr-bad':''}>
      <strong className="pr-rule">{start}[0,{s.length})</strong>
      {active&&rounds.length>0&&<>
        <p>第 {round+1} 轮新增 {rounds[round].length} 条记录</p>
        <div className="pr-choices">{rounds.map((r,i)=><button type="button" key={i}
          title={'第 '+(i+1)+' 轮 · '+r.join(' ')} aria-pressed={round===i} onClick={()=>{ctx.pause();pick(i)}}>{i+1}</button>)}</div>
      </>}
      <p>{active?'没有以 '+start+' 为根且覆盖整个输入的记录。':'从位置 0 开始，寻找能覆盖全部输入的记录。'}</p>
    </Inspector>
  </div>
}
