import {Fragment, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode} from 'react'
import {LayoutGroup, MotionConfig, motion} from 'motion/react'
import {ArrowRight, Check, CornerDownLeft, X} from 'lucide-react'
import {automataBeat, type AutomataBeat, type PositionData, type ScanSnapshot} from '@/lab/front/automata'
import {epsilonWaves, factors, groupName, label, move, terms, type Dfa, type Nfa, type Regex} from '@/lab/front/regex'
import {range} from '@/lab/model'
import type {VisualProps} from './types'
import {useBoardWidth} from './useBoardWidth'
import './Automata.css'

type Beat<K extends AutomataBeat['kind']> = Extract<AutomataBeat,{kind:K}>
type View<K extends AutomataBeat['kind']> = {p:VisualProps; b:Beat<K>}
const seconds=(p:VisualProps,t:number)=>p.reduced?0:t/Math.max(.5,p.speed)
const pretty=(s:string)=>s||'ε'
const curve=[.22,.8,.25,1] as const
const empty='∅'

function useWidth(){
  const el=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(720)
  useLayoutEffect(()=>{
    const box=el.current
    if(!box)return
    const update=()=>setWidth(Math.max(240,box.clientWidth))
    update()
    const observer=new ResizeObserver(update)
    observer.observe(box)
    return ()=>observer.disconnect()
  },[])
  return {el,width}
}

function useStepChoice<T>(p:VisualProps){
  const [selection,set]=useState<{at:number;value:T}>()
  useLayoutEffect(()=>{
    if(selection&&(p.playing||selection.at!==p.index))set(undefined)
  },[selection,p.playing,p.index])
  const pick=(value?:T)=>{p.pause();set(value===undefined?undefined:{at:p.index,value})}
  return [selection?.at===p.index&&!p.playing?selection.value:undefined,pick] as const
}

// Keep only the diagram's own scroll surface in view. Calling scrollIntoView
// here would also take over the reader's page position on every step.
function useFocusPoint(p:VisualProps,x:number,y:number){
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=ref.current
    if(!box)return
    const target=(at:number,size:number,cur:number)=>at<cur+32||at>cur+size-32?Math.max(0,at-size/2):cur
    box.scrollTo({
      left:target(x,box.clientWidth,box.scrollLeft),top:target(y,box.clientHeight,box.scrollTop),
      behavior:p.reduced?'instant':'smooth'
    })
  },[x,y,p.index,p.reduced])
  return ref
}

function keyAction(e:KeyboardEvent,fn:()=>void){
  if(e.key==='Enter'||e.key===' '){e.preventDefault();fn()}
}

// A drag keeps the original offsets. The maximal-munch example can visit a
// column twice after backing up, so its live offset map can change mid-drag.
function useScrub(p:VisualProps,offsets:(number|undefined)[]){
  const drag=useRef<{id:number;x:number;at:number;map:typeof offsets}|null>(null)
  const moved=useRef(false)
  return {
    onPointerDown(e:PointerEvent<HTMLDivElement>){
      if(!e.isPrimary||e.button!==0)return
      const target=(e.target as Element).closest('button')
      if(!target)return
      p.pause()
      moved.current=false
      drag.current={id:e.pointerId,x:e.clientX,at:p.index,map:offsets}
      target.setPointerCapture(e.pointerId)
    },
    onPointerMove(e:PointerEvent<HTMLDivElement>){
      const d=drag.current
      if(!d||d.id!==e.pointerId||(!moved.current&&Math.abs(d.x-e.clientX)<4))return
      moved.current=true
      const box=e.currentTarget.getBoundingClientRect()
      const k=Math.floor((e.clientX-box.left)*d.map.length/box.width)
      const to=d.map[Math.min(d.map.length-1,Math.max(0,k))]
      if(to!==undefined&&d.at!==to){d.at=to;p.jump(to)}
    },
    onLostPointerCapture(){drag.current=null},
    onClickCapture(e:MouseEvent){
      if(moved.current&&e.detail>0){e.preventDefault();e.stopPropagation()}
      moved.current=false
    },
    onKeyDown(e:KeyboardEvent<HTMLDivElement>){
      const buttons=Array.from(e.currentTarget.querySelectorAll('button'))
      const i=buttons.indexOf(e.target as HTMLButtonElement)
      if(i<0||e.altKey||e.metaKey||e.ctrlKey)return
      const k=e.key==='ArrowRight'?i+1:e.key==='ArrowLeft'?i-1:e.key==='Home'?0:e.key==='End'?buttons.length-1:undefined
      if(k===undefined)return
      e.preventDefault()
      if(offsets[k]!==undefined){buttons[k].focus({preventScroll:true});p.jump(offsets[k])}
    }
  }
}

type SetInspection={pointed?:number; point:(q?:number)=>void; choose:(q:number)=>void}
function StateSet({ns,hot=[],final=-1,p,delay=0,inspect}:{
  ns:number[];hot?:number[];final?:number;p?:VisualProps;delay?:number;inspect?:SetInspection
}){
  if(!ns.length)return <code className="rxv-empty">{empty}</code>
  return <span className="rxv-numbers">{ns.map((q,i)=>
    <motion.span key={q} className={(hot.includes(q)?'rxv-hit ':'')+(q===final?'rxv-final ':'')+(q===inspect?.pointed?'rxv-pointed':'')}
      title={q===final?'接受标记 '+q:undefined}
      initial={p&&!p.reduced?{opacity:0,x:-6}:false} animate={{opacity:1,x:0}}
      transition={p?{duration:seconds(p,.2),delay:seconds(p,delay+Math.min(i,10)*.024),ease:curve}:{duration:0}}>
      {i===0&&<span>{'{'}</span>}
      {inspect?<button type="button" aria-label={'查看状态 '+q+' 的出边'} title={'状态 '+q+' · 点按查看出边'}
        onPointerEnter={()=>inspect.point(q)} onPointerLeave={()=>inspect.point()}
        onFocus={()=>inspect.point(q)} onBlur={()=>inspect.point()} onClick={()=>inspect.choose(q)}>{q}</button>:q}
      <span>{i===ns.length-1?'}':','}</span>
    </motion.span>)}</span>
}

function LinkArrow({p,tag,hot=true,delay=0}:{p:VisualProps;tag?:ReactNode;hot?:boolean;delay?:number}){
  return <span className={'rxv-link'+(hot?' rxv-on':'')}>
    <span>{tag}</span>
    {hot&&!p.reduced&&<motion.i key={p.index} initial={{left:'0%',opacity:0}} animate={{left:'82%',opacity:[0,1,1,0]}}
      transition={{delay:seconds(p,delay),duration:seconds(p,.47),ease:'easeInOut'}}/>}
  </span>
}

// An explicit concatenation dot makes even the otherwise invisible
// concatenation steps selectable. Object identity disambiguates repeated a's.
function Syntax({p,root,part}:{p:VisualProps;root:Regex;part?:Regex}){
  const glyphs:{ch:string;node:Regex}[]=[]
  function visit(r:Regex,bracket=false){
    const put=(ch:string)=>glyphs.push({ch,node:r})
    const [a,b]=r.kids
    if(bracket)put('(')
    if(a)visit(a,b?r.kind==='cat'&&a.kind==='alt':a.kind!=='atom')
    put(r.kind==='atom'?r.text:r.kind==='alt'?'|':r.kind==='cat'?'·':r.kind)
    if(b)visit(b,r.kind==='cat'&&b.kind==='alt')
    if(bracket)put(')')
  }
  visit(root)
  const visible=part?terms(part):[]
  const targets=new Map<Regex,number>()
  p.frames.forEach((f,i)=>{
    const b=automataBeat(f)
    if(b&&'part' in b&&b.part)targets.set(b.part,i)
  })
  return <div className="rxv-syntax" aria-label={'正则式 '+root.text}>
    {glyphs.map(({node,ch},i)=>{
      const dest=targets.get(node)
      const style=visible.includes(node)?(node===part?'rxv-now':'rxv-branch'):''
      return dest===undefined?<span key={i} className={style}>{ch}</span>:
        <button type="button" key={i} title={'查看子式 '+node.text} aria-label={'第 '+(dest+1)+' 步，'+node.text}
          className={style} aria-current={dest===p.index?'step':undefined} onClick={()=>p.jump(dest)}>{ch}</button>
    })}
  </div>
}

function InputTape({p,b}:View<'read'>){
  const chars=['ε',...b.word,'$']
  const active=b.active.includes(b.n.end)
  const state=b.done?(active?'接受整个串':'拒绝整个串'):!b.active.length?'已无可行路径':active?'当前前缀可接受':'当前前缀不接受'
  const ref=useFocusPoint(p,18+p.index*36,0)
  const scrub=useScrub(p,range(chars.length))
  return <div className="rxv-read">
    <code>{p.values.source}</code>
    <div className="rxv-tape-pan" data-pan="" ref={ref}>
      <div className="rxv-tape" role="group" aria-label="拖动或用方向键选择已读前缀" {...scrub}>
        <motion.i initial={false} animate={{left:100*p.index/chars.length+'%'}} style={{width:100/chars.length+'%'}}
          transition={{duration:seconds(p,.18),ease:curve}}/>
        {chars.map((c,i)=>{
          const hint=i===0?'初始闭包':i===chars.length-1?'读完，检查是否接受':'读入第 '+i+' 个字符 '+c
          return <button type="button" key={i} aria-label={hint} title={hint} className={i<p.index?'rxv-past':''}
            aria-current={i===p.index?'step':undefined} onClick={()=>p.jump(i)}>{c}</button>
        })}
      </div>
    </div>
    <strong className={active?'rxv-good':b.done||!b.active.length?'rxv-bad':''}>{state}</strong>
  </div>
}

function TopLine({p,b}:{p:VisualProps;b:AutomataBeat}){
  switch(b.kind){
    case 'read':return <InputTape p={p} b={b}/>
    case 'language':return <><Syntax p={p} root={b.root} part={b.part}/><span>串长 ≤ {b.bound}</span></>
    case 'piece':return <><Syntax p={p} root={b.n.root} part={b.part}/><span>{b.part?'Thompson 构造':'完整的 ε-NFA'}</span></>
    case 'positions':return <><Syntax p={p} root={b.basis.root} part={b.part}/><span>{b.follow?'后继位置':'位置法'}</span></>
    case 'scan':return <>{[p.values.source,p.values.second].map((s,i)=>
      <span key={i} className={'rxv-rule rxv-r'+i}><b>{i?'B':'A'}</b><code>{s}</code></span>)}</>
    case 'subset':return <><code>{p.values.source}</code><span>{'follow' in b.basis?'按位置集合确定化':'子集构造'}</span></>
    case 'groups':return <><code>{p.values.source}</code><span>{b.min?b.d.sets.length+' 个状态 → '+b.min.sets.length+' 个状态':
      b.round<0?b.d.sets.length+' 个可达状态':b.parts.length+' 组 · '+(b.stable?'划分稳定':'仍可细分')}</span></>
    case 'dfa':return <><code>{p.values.source}</code><span>{b.minimized?'最小 DFA':'可达 DFA'} · {b.d.sets.length} 个状态</span></>
  }
}

// --- Thompson's construction and the ε wavefront ---------------------------

type Point={x:number;y:number}
type Vertex=Point & {q:number; key:string}
type Cubic=[Point,Point,Point,Point]
type Arc={d:string;middle:Point;samples:Point[]}
function pathOf(segments:Cubic[],project:(p:Point)=>Point):Arc{
  const xy=(p:Point)=>p.x+','+p.y
  let d='M'+xy(project(segments[0][0]))
  const samples:Point[]=[]
  for(const segment of segments){
    const [a,b,c,e]=segment.map(project)
    d+=' C'+xy(b)+' '+xy(c)+' '+xy(e)
    for(let i=samples.length?1:0;i<=16;i++){
      const t=i/16,u=1-t
      const value=(k:'x'|'y')=>u**3*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t**3*e[k]
      samples.push({x:value('x'),y:value('y')})
    }
  }
  return {d,samples,middle:samples[(samples.length-1)/2]}
}
function edgePath(a:Point,b:Point,r:number,lift:number|undefined,project:(p:Point)=>Point){
  if(lift===undefined){
    const len=Math.hypot(b.x-a.x,b.y-a.y)
    const pt=(t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
    return pathOf([[pt((r+1)/len),pt(.4),pt(.6),pt(1-(r+3)/len)]],project)
  }
  const side=Math.sign(b.x-a.x),up=Math.sign(lift-a.y)
  const turn=side*Math.min(32,Math.abs(b.x-a.x)*.29)
  const head={x:a.x,y:a.y+up*(r+1)},end={x:b.x,y:b.y+up*(r+3)}
  const l={x:a.x+turn,y:lift},h={x:b.x-turn,y:lift}
  return pathOf([
    [head,{x:a.x,y:lift},{x:a.x,y:lift},l],
    [l,l,h,h],
    [h,{x:b.x,y:lift},{x:b.x,y:lift},end]
  ],project)
}

function nfaLayout(n:Nfa,part:Regex|undefined,width:number){
  // Measure the two branches independently. The bypass and the return path
  // have their own tracks outside all the paths of the child fragment.
  const order=terms(n.root),half=new Map<Regex,number>()
  for(const r of order){
    const [a,b]=r.kids.map(child=>half.get(child)!)
    half.set(r,!a?28:r.kind==='cat'?Math.max(a,b):r.kind==='alt'?a+b+10:a+37)
  }
  const ys:number[]=[],mid=new Map<Regex,number>()
  function position(r:Regex,y:number){
    const [lo,hi]=n.span.get(r)!
    ys[lo]=ys[hi]=y
    mid.set(r,y)
    const [a,b]=r.kids
    if(r.kind==='alt'){
      position(a,y-half.get(b)!-10)
      position(b,y+half.get(a)!+10)
    }else r.kids.forEach(child=>position(child,y))
  }
  position(n.root,0)
  const built=new Set(order.slice(0,part?order.indexOf(part)+1:undefined))
  const vertices=new Map<string,Vertex>()
  const edges:{link:Nfa['links'][number];key:number;from:string;to:string;lift?:number}[]=[]
  function fragment(root:Regex,gap=0){
    if(!built.has(root)){
      root.kids.forEach((kid,i)=>fragment(kid,gap+(root.kind==='cat'?i:0)))
      return
    }
    const [lo,hi]=n.span.get(root)!
    // Two adjacent fragments have a shared numerical pivot in the final
    // machine, but distinct ports until the concatenation step actually runs.
    const split=vertices.has(String(lo))
    const id=(q:number)=>String(q)+(q===lo&&split?'b':'')
    for(let q=lo;q<=hi;q++)vertices.set(id(q),{q,key:id(q),x:n.states[q].x+gap,y:ys[q]})
    const children=terms(root)
    n.links.forEach((link,key)=>{
      if(!children.includes(link.owner))return
      const {a,b,owner,bend}=link
      const lift=bend?mid.get(owner)!+Math.sign(a-b)*(half.get(owner)!-17):undefined
      edges.push({link,key,from:id(a),to:id(b),lift})
    })
  }
  fragment(n.root)
  const points=[...vertices.values()]
  const minX=Math.min(...points.map(v=>v.x))
  const span=Math.max(1,Math.max(...points.map(v=>v.x))-minX)
  const tall=half.get(n.root)!*2+10
  const vertical=width<Math.min(560,75*n.w+80)&&tall<width&&n.w<=7
  const small=vertical||width<490
  const r=small?15:points.length<=3?24:19
  const unit=vertical?58:Math.min(points.length<=3?174:125,Math.max(small?60:75,(width-84)/span))
  const wide=Math.max(vertical?180:width,span*unit+80)
  const high=Math.max(vertical?width:174,tall)
  const sx=(x:number)=>(wide-span*unit)/2+(x-minX)*unit
  const sy=(y:number)=>high/2+y
  const project=({x,y}:Point)=>vertical?{x:y,y:x}:{x,y}
  for(const v of points){v.x=sx(v.x);v.y=sy(v.y)}
  const wires=edges.map(e=>{
    const a=vertices.get(e.from)!,b=vertices.get(e.to)!
    const arc=edgePath(a,b,r,e.lift===undefined?undefined:sy(e.lift),project)
    const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)
    const side=(e.lift??((a.y+b.y)/2-high/2))>mid.get(e.link.owner)!?1:-1
    // Put the letter outside the line. Its baseline follows neither an
    // edge's slope nor the portrait rotation of the graph.
    const off=side*(e.link.ch==='ε'?11:13)
    const tag=project(e.lift===undefined?
      {x:(a.x+b.x)/2-off*dy/length,y:(a.y+b.y)/2+off*dx/length}:
      {x:(a.x+b.x)/2,y:sy(e.lift)+off})
    return {...e,arc,tag}
  })
  return {wires,points:points.map(v=>({...v,...project(v)})),r,vertical,w:vertical?high:wide,h:vertical?wide:high}
}

function EdgeTrace({p,arc,delay=0,duration=.46,color='var(--blue)'}:{
  p:VisualProps;arc:Arc;delay?:number;duration?:number;color?:string
}){
  if(p.reduced)return null
  const length=arc.samples.reduce((sum,v,i,a)=>i?sum+Math.hypot(v.x-a[i-1].x,v.y-a[i-1].y):0,0)
  const segment=Math.max(8,Math.min(26,length*.28))
  return <motion.path key={p.index} d={arc.d} fill="none" stroke={color} strokeWidth={3.2} strokeLinecap="round"
    strokeDasharray={segment+' '+(length+segment*3)} pointerEvents="none"
    initial={{strokeDashoffset:segment+2,opacity:0}}
    animate={{strokeDashoffset:-length-2,opacity:[0,1,1,0]}}
    transition={{delay:seconds(p,delay),duration:seconds(p,duration),ease:'linear'}}/>
}

function NfaCanvas(view:View<'piece'|'read'>){
  const {ref,width}=useBoardWidth(720)
  // Enter in the actual orientation. Starting a horizontal graph on phones
  // would otherwise animate all states through the new vertical edges.
  return <div ref={ref} className="rxv-net">
    {width>0&&<NfaDrawing {...view} width={Math.max(240,width)}/>}
  </div>
}

function NfaDrawing({p,b,width}:View<'piece'|'read'>&{width:number}){
  const {n}=b
  const part=b.kind==='piece'?b.part:undefined
  const run=b.kind==='read'?b:undefined
  const uid=useId().replace(/[^a-zA-Z0-9_-]/g,'')
  const {points,wires,w,h,r,vertical}=nfaLayout(n,part,width)
  const [pinKey,setInspect]=useStepChoice<string>(p)
  const pin=points.find(v=>pinKey===v.key)
  const shown=(v:Vertex)=>v.q+(v.key.endsWith('b')?'′':'')
  const waves=run&&!run.done?epsilonWaves(n,run.via):new Map<number,number>()
  const depth=Math.max(0,...waves.values())+1
  const tick=.73/depth
  const begin=run?.ch ? .35 : 0
  const [start,end]=n.span.get(part??n.root)!
  const pivot=part?.kind==='cat'?n.span.get(part.kids[0])![1]:-1
  const previous=pivot>=0&&!p.reduced&&p.previous===p.index-1&&p.previous>=0?automataBeat(p.frames[p.previous]):undefined
  const join=previous?.kind==='piece'&&previous.n===n?
    nfaLayout(n,previous.part,width).points.find(v=>v.key===pivot+'b'):undefined
  const selected=(v:Vertex)=>run?run.active.includes(v.q):
    !part?v.q===0:pivot>=0?v.q===pivot:wires.some(e=>e.link.owner===part&&(e.from===v.key||e.to===v.key))
  const focus=pin??points.find(v=>run?.via.includes(v.q))??points.find(selected)??points[0]
  const pan=useFocusPoint(p,focus.x,focus.y)
  const fromPin=wires.filter(e=>e.from===pin?.key)
  const moves=(link:Nfa['links'][number])=>run&&!run.done?
    link.ch==='ε'?waves.has(link.a):link.ch===run.ch&&run.before.includes(link.a):false
  const pick=(key:string)=>setInspect(pin?.key===key?undefined:key)
  const [probe,setProbe]=useState<{at:number;q:number}>()
  const pointed=probe?.at===p.index&&!pin&&run?.active.includes(probe.q)?probe.q:undefined
  const point=(q?:number)=>setProbe(q===undefined?undefined:{at:p.index,q})
  const inspect:SetInspection={pointed,point,choose:q=>{
    const node=pan.current?.querySelector<SVGElement>('[data-rxv-q="'+q+'"]')
    node?.focus({preventScroll:true})
    pick(String(q))
  }}
  // Trace a pointed-to state back through the actual ε layers and then
  // through the consuming edge. The two phases must stay separate for loops.
  const ancestry=new Set<number>(),route=new Set<number>()
  if(run&&pointed!==undefined&&!run.done){
    ancestry.add(pointed)
    for(const q of ancestry)for(const {link,key} of wires){
      if(link.b===q&&link.ch==='ε'&&waves.get(link.a)===waves.get(q)!-1){
        ancestry.add(link.a);route.add(key)
      }
    }
    const inputs=wires.filter(({link})=>link.ch===run.ch&&moves(link)&&ancestry.has(link.b))
    for(const {link,key} of inputs){ancestry.add(link.a);route.add(key)}
  }
  const origins=run?.before.filter(q=>wires.some(({link,key})=>
    link.a===q&&link.ch===run.ch&&(!ancestry.size||route.has(key))))
  const colors=['var(--rxv-edge)','var(--blue)','var(--rxv-path)']
  return <>
    <div className={'rxv-pan'+(vertical?' rxv-vertical':'')} ref={pan} data-pan="">
      <svg key={vertical?'column':'row'} width={w} height={h} viewBox={'0 0 '+w+' '+h} role="group" aria-label="ε-NFA 状态图，选择圆点可查看出边">
        <defs>
          {colors.map((c,i)=><marker key={i} id={uid+'arrow'+i} markerUnits="userSpaceOnUse" viewBox="0 0 8 8" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0 0 L8 4 L0 8 L1.7 4Z" fill={c}/>
          </marker>)}
        </defs>
        {wires.map(({link,key,arc,from,tag})=>{
          const eps=link.ch==='ε'
          const hot=pin?from===pin.key:ancestry.size?route.has(key):run?moves(link):part===link.owner
          const k=hot?(eps&&run&&!pin&&!ancestry.size?2:1):0
          const delay=run?(eps?begin+(waves.get(link.a)??0)*tick:0):.35
          return <g key={key}>
            <motion.path initial={false} animate={{d:arc.d}} fill="none" stroke={colors[k]} strokeWidth={hot?(eps?1.55:2):1.25}
              strokeDasharray={eps?'4 4':undefined} strokeLinecap="round" markerEnd={'url(#'+uid+'arrow'+k+')'}/>
            {(run?moves(link):part===link.owner)&&<EdgeTrace p={p} arc={arc} delay={delay} duration={run?(eps?tick+.1:.37):.49}/>}
            <motion.g initial={false} animate={tag}>
              <text y=".34em" textAnchor="middle" fontSize={eps?14:16} fontWeight={hot?640:480} fill={hot?'var(--blue)':'var(--sub)'}>{link.ch}</text>
            </motion.g>
          </g>
        })}
        {points.map(v=>{
          const hot=selected(v),chosen=v===pin
          const solid=pin?chosen:ancestry.size?v.q===pointed:run?hot&&(run.done?v.q===n.end:run.via.includes(v.q)):hot
          const accent=ancestry.size?ancestry.has(v.q):hot
          const delay=waves.has(v.q)?begin+waves.get(v.q)!*tick:part?.kind==='cat' ? .24 : 0
          const click=()=>pick(v.key)
          const title='状态 '+shown(v)+(v.key.endsWith('b')?'，待合并入口':'')+(v.q===0?'，初态':'')+(v.q===n.end?'，终态':'')+'，查看出边'
          const tint=accent?'var(--blue)':v.q===n.end?'var(--green)':'var(--rxv-edge)'
          const arrival=seconds(p,hot&&!pin&&pointed===undefined?delay:0)
          return <motion.g key={v.key} className="rxv-orb" data-rxv-q={v.q} role="button" tabIndex={0} aria-label={title} aria-pressed={chosen}
            initial={p.reduced?false:{x:v.x,y:v.y,opacity:0}} animate={{x:v.x,y:v.y,opacity:1}}
            onPointerEnter={()=>point(v.q)} onPointerLeave={()=>point()} onFocus={()=>point(v.q)} onBlur={()=>point()}
            onKeyDown={e=>keyAction(e,click)} onClick={click}>
            <title>{title}</title>
            {v.q===0&&<path d={vertical?'M0 -37 V-'+(r+4):'M-37 0 H-'+(r+4)} stroke="var(--rxv-edge)" strokeWidth="1.4" markerEnd={'url(#'+uid+'arrow0)'}/>}
            <circle r={r+4} className="rxv-halo" fill="transparent" stroke="transparent"/>
            <circle r={r} stroke={tint} strokeWidth={accent?1.8:1.25} fill="var(--paper)"/>
            <motion.circle r={r} initial={false} animate={{opacity:solid?1:accent ? .11 : 0}} fill="var(--blue)"
              transition={{duration:seconds(p,.12),delay:arrival}}/>
            {v.q===n.end&&<circle r={r-4} stroke={solid?'var(--paper)':'var(--green)'} strokeWidth="1.35" fill="none"/>}
            <motion.text y=".35em" fontSize={r<17?13:15} textAnchor="middle" fontWeight={accent?650:510}
              initial={false} animate={{fill:solid?'var(--paper)':accent?'var(--blue)':'var(--ink)'}} transition={{duration:0,delay:arrival}}>{shown(v)}</motion.text>
          </motion.g>
        })}
        {join&&points.filter(v=>v.q===pivot).map(v=>
          <motion.g key={v.key+'b'} initial={{x:join.x,y:join.y,opacity:1}} aria-hidden="true" pointerEvents="none"
            animate={{x:v.x,y:v.y,opacity:[1,1,0]}} transition={{duration:seconds(p,.42),ease:curve}}>
            <circle r={r} fill="var(--paper)" stroke="var(--blue)" strokeWidth={2}/>
            <text fill="var(--blue)" y=".35em" textAnchor="middle" fontSize={r<17?12:15}>{shown(join)}</text>
          </motion.g>)}
      </svg>
    </div>
    {pin?<div className="rxv-line rxv-detail">
      <b>从 {shown(pin)} 出发</b>{fromPin.length?fromPin.map(e=><code key={e.key}>{e.link.ch} → {e.link.b}</code>):'没有出边'}
      <button type="button" aria-label="收起状态详情" onClick={()=>pick(pin.key)}><X size={15}/></button>
    </div>:run?<div className="rxv-line rxv-equation" role="group" aria-label={run.ch?'从上一步的集合读 '+run.ch+'，再取 ε 闭包':'活跃状态集合'}>
      {!run.done&&<>
        {run.ch?<StateSet ns={run.before} hot={origins}/>:<span>初态</span>}
        <span className="rxv-term">
          {run.ch&&<LinkArrow p={p} tag={<code className="rxv-letter">{run.ch}</code>} hot={!!run.via.length}/>}
          <StateSet ns={run.via} inspect={inspect}/>
        </span>
      </>}
      <span className="rxv-term">
        {run.done?<span>读完后的集合</span>:<LinkArrow p={p} tag="ε 闭包" delay={begin} hot={!!run.via.length}/>}
        <StateSet ns={run.active} hot={run.via} final={n.end} p={p} delay={begin+.1} inspect={inspect}/>
      </span>
    </div>:<div className="rxv-line">
      {part?<><span>片段入口 <b>{start}{points.some(v=>v.key===start+'b')?'′':''}</b></span><LinkArrow p={p} tag={<code>{part.text}</code>}/>
        <span>出口 <b>{end}</b></span>{pivot>=0&&<strong>合并接口 {pivot}</strong>}</>:
        <><span>{points.length} 个状态</span><span>{wires.length} 条边</span><span>双圈为终态</span></>}
      <span className="rxv-legend">ε 不读字符</span>
    </div>}
  </>
}

// --- From sets of NFA states (or leaf positions) to named DFA states ------

function Disk({d,q,hot=false}:{d:Dfa;q:number;hot?:boolean}){
  return <span className={'rxv-disk'+(hot?' rxv-hit':'')+(d.accept[q]?' rxv-final':'')}
    aria-label={q<0?'无状态':label(q)+(d.accept[q]?'，接受':'')}>{q<0?empty:label(q)}</span>
}

// Anchor each transition at the circumference of its origin. Variable-width
// state sets can wrap, so the drawing follows the measured text baselines.
function FanWires({p,active}:{p:VisualProps;active?:number}){
  const ref=useRef<SVGSVGElement>(null)
  const [paths,setPaths]=useState<Arc[]>([])
  useLayoutEffect(()=>{
    const fan=ref.current?.parentElement
    const start=fan?.querySelector('.rxv-seed>.rxv-disk')
    if(!fan||!start)return
    const ends=Array.from(fan.querySelectorAll('.rxv-lane>.rxv-link:first-child'))
    const draw=()=>{
      const rect=fan.getBoundingClientRect(),origin=start.getBoundingClientRect()
      const a={x:origin.right-rect.left+1,y:origin.top-rect.top+origin.height/2}
      const arcs=ends.flatMap(el=>{
        const dest=el.getBoundingClientRect()
        const b={x:dest.left-rect.left+1,y:dest.top-rect.top+dest.height/2}
        const dx=b.x-a.x
        if(dx<26)return []
        return [pathOf([[a,{x:a.x+dx*.73,y:a.y},{x:b.x-dx*.34,y:b.y},b]],q=>q)]
      })
      setPaths(was=>was.length===arcs.length&&was.every((path,i)=>path.d===arcs[i].d)?was:arcs)
    }
    draw()
    const observer=new ResizeObserver(draw)
    for(const el of [fan,start,...ends])observer.observe(el)
    return ()=>observer.disconnect()
  },[p.index])
  return <svg ref={ref} className="rxv-wires" aria-hidden="true">
    {paths.map((arc,i)=>{
      const hot=active===undefined||active===i
      return <g key={i}>
        <motion.path initial={false} animate={{d:arc.d}} stroke={hot?'var(--blue)':'var(--rxv-edge)'}
          fill="none" strokeWidth={hot?1.6:1.15} transition={{duration:seconds(p,.24),ease:curve}}/>
        {hot&&<EdgeTrace p={p} arc={arc} duration={.23} delay={active===undefined?i*.12:0}/>}
      </g>
    })}
  </svg>
}

function Dock({p,d,selected,known=d.sets.length,visit,queue=false}:{
  p:VisualProps;d:Dfa;selected:number;known?:number;visit:(q:number)=>void;queue?:boolean
}){
  return <div className="rxv-line rxv-dock">
    <span>{queue?'已发现':'查看出边'}</span>
    {range(known).map(q=>{
      const title=(queue?'跳到处理 ':'查看 ')+label(q)+(queue?' 的步骤':' 的出边')+'，对应 '+groupName(d.sets[q])
      return <motion.button type="button" key={q} initial={p.reduced?false:{y:-20,opacity:0}}
        animate={{y:0,opacity:1}} transition={{delay:seconds(p,.24),duration:seconds(p,.36),ease:curve}}
        onClick={()=>visit(q)} title={title} aria-label={title} aria-pressed={q===selected}>
        {q===0?'→':''}{label(q)}{d.accept[q]?' ✓':''}
      </motion.button>
    })}
    {queue?<span>待处理 {known-selected-1} 个</span>:<span>✓ 表示接受</span>}
  </div>
}

function Subsets({p,b}:View<'subset'>){
  const {d,basis,q,known,old}=b
  const pos='follow' in basis
  const end=pos?basis.labels.length-1:basis.end
  const start=q<0
  const targets=start?[0]:d.delta[q]
  const visit=(to:number)=>p.jump(p.index+to-q)
  return <>
    <div className="rxv-fan">
      <FanWires p={p}/>
      <div className="rxv-seed">
        {start?<><span>{pos?'增广根':'NFA 初态'}</span><span className="rxv-disk rxv-hit">{pos?'·':'0'}</span></>:
          <><Disk d={d} q={q} hot/><span>{pos?'位置集合':'NFA 状态集'}</span><StateSet ns={d.sets[q]} final={end}/></>}
      </div>
      <div className="rxv-lanes">
        {!targets.length&&<div className="rxv-line">字母表为空，没有出边</div>}
        {targets.map((to,i)=>{
          const ch=d.alphabet[i]
          const via=start?(pos?[]:[0]):pos?d.sets[q].filter(j=>basis.labels[j]===ch):move(basis,d.sets[q],ch)
          const fresh=to>=old&&targets.indexOf(to)===i
          const lag=.12*i
          return <div key={i} className="rxv-lane">
            {!start&&<><LinkArrow p={p} tag={<code>{ch}</code>} delay={lag+.15}/>
              <div className="rxv-seeds">
                <small>{pos?'同符号位置':'move'}</small><StateSet ns={via} p={p} delay={.29+lag} key={p.index}/>
              </div></>}
            <LinkArrow p={p} tag={pos?(start?'firstpos':'后继并'):'ε*'} delay={start ? .15 : lag+.44}/>
            <button type="button" className="rxv-cluster" onClick={()=>visit(to)} title={'查看 '+label(to)+' 的出边'}>
              <span className="rxv-set"><small>{pos?'位置集合':'ε 闭包'}</small>
                <StateSet ns={d.sets[to]} hot={via} final={end} p={p}
                  key={p.index} delay={(start ? .28 : .52)+lag}/></span>
              <motion.span className="rxv-target" key={p.index} initial={p.reduced?false:{x:-16,opacity:0}}
                animate={{x:0,opacity:1}} transition={{duration:seconds(p,.29),delay:seconds(p,.73+lag)}}>
                <Disk d={d} q={to} hot={fresh}/><small>{fresh?'新建':'复用'}</small>
              </motion.span>
            </button>
          </div>
        })}
      </div>
    </div>
    <Dock p={p} d={d} selected={q} known={known} visit={visit} queue/>
    <div className="rxv-note">{pos?'# 的位置为 '+end:'NFA 终态为 '+end}，含它的集合是接受状态</div>
  </>
}

function DfaFan({p,b,d}:View<'read'|'dfa'>&{d:Dfa}){
  const run=b.kind==='read'?b:undefined
  const [choice,visit]=useStepChoice<number>(p)
  const source=run?(run.ch?run.from:run.q):0
  const inspect=choice!==undefined
  const q=choice??source
  const current=!inspect&&run?.ch
  const letters=q<0?[]:d.alphabet
  const paths=current&&!letters.includes(current)?[...letters,current]:letters
  const names=b.kind==='dfa'&&b.minimized?'原状态编号':p.values.mode==='位置法'?'位置集合':'NFA 状态集'
  return <>
    <div className="rxv-fan rxv-dfa">
      <FanWires p={p} active={current?paths.indexOf(current):-1}/>
      <div className="rxv-seed">
        <Disk d={d} q={q} hot={!current&&q>=0}/><span>{names}</span><StateSet ns={d.sets[q]??[]} final={run?.n.end}/>
      </div>
      <div className="rxv-lanes">
        {!paths.length&&<div className="rxv-line">{q<0?'无可行路径':'字母表为空，没有出边'}</div>}
        {paths.map((ch,i)=>{
          const to=d.delta[q]?.[i]??-1
          const hot=current===ch
          return <div className={'rxv-lane'+(hot?' rxv-active-lane':'')} key={ch}>
            <LinkArrow p={p} tag={<code>{ch}</code>} hot={hot} delay={.18}/>
            <button type="button" className="rxv-cluster" onClick={()=>visit(to)} disabled={to<0}
              title={to<0?'没有可达状态':'继续查看 '+label(to)+' 的出边'}>
              <Disk d={d} q={to} hot={hot&&to>=0}/>
              <StateSet ns={d.sets[to]??[]} final={run?.n.end} p={hot?p:undefined} delay={.34}/>
              <span className={to<0?'rxv-bad':d.accept[to]?'rxv-good':''}>{to<0?'无转移':d.accept[to]?'接受':'非终态'}</span>
            </button>
          </div>
        })}
      </div>
    </div>
    <Dock p={p} d={d} selected={q} visit={visit}/>
    {run&&<div className="rxv-note">{inspect?<button type="button" onClick={()=>visit()}>返回输入轨迹</button>:
      run.q<0?'已读入字母表以外的字符':<><code>{run.ch?label(run.from)+' —'+run.ch+'→ ':''}{label(run.q)}</code>
        {' 对应 '}<code>{groupName(run.active)}</code></>}</div>}
  </>
}

// --- Bounded languages. Inspect a generated word to see its factors. --------

function Samples({p,b}:View<'language'>){
  const {root,sets,bound,part}=b
  const alphabet=Array.from(new Set(terms(root).filter(r=>r.kind==='atom'&&r.text!=='ε').map(r=>r.text))).sort()
  const all=[['']]
  for(let i=1;i<=bound;i++)all.push(all[i-1].flatMap(s=>alphabet.map(c=>s+c)))
  const bins=part?all.map(group=>group.filter(w=>sets.get(part)?.has(w))):all
  const [inspection,inspect]=useStepChoice<string>(p)
  const sample=inspection??bins.slice().reverse().find(xs=>xs.length)?.[0]
  const proof=sample===undefined?[]:part?factors(part,sets,sample):[...sample].map(word=>({child:0,word}))
  const description=!part?'由字母表生成候选串':sample===undefined?'长度限制内没有匹配串':
    part.kind==='alt'?(part.kids.every(k=>sets.get(k)?.has(sample))?'两边都有，只保留一次':proof[0]?.child?'来自右侧分支':'来自左侧分支'):
    part.kind==='cat'?'依次连接左串和右串':part.kind==='atom'?sample?'字母本身':'空串的长度为 0':
    '子式使用了 '+proof.length+' 次'
  return <>
    <div className="rxv-samples">
      <div className="rxv-proof">
        <code>{part?part.text:'Σ = '+(alphabet.length?'{'+alphabet.join(', ')+'}':empty)}</code>
        <div className="rxv-assembly" key={p.index+'-'+sample}>
          {proof.length?proof.map(({word,child},i)=><Fragment key={i}>
            {i>0&&<span>·</span>}
            <motion.code className={'rxv-factor rxv-r'+child} initial={p.reduced?false:{x:(i-(proof.length-1)/2)*9,y:-4,opacity:0}}
              animate={{x:0,y:0,opacity:1}} transition={{duration:seconds(p,.26),delay:seconds(p,i*.05),ease:curve}}>
              {pretty(word)}
            </motion.code>
          </Fragment>):<code>{sample===undefined?empty:'ε'}</code>}
        </div>
        <div className="rxv-result" key={p.index+'-'+sample+'-out'}>
          {sample?proof.map(({word,child},i)=><motion.span key={i} className={'rxv-r'+child}
            initial={p.reduced?false:{opacity:0,x:(i-(proof.length-1)/2)*15,y:-12}}
            animate={{opacity:1,x:0,y:0}} transition={{duration:seconds(p,.38),delay:seconds(p,.29),ease:curve}}>
            {word}
          </motion.span>):sample===undefined?empty:'ε'}
        </div>
        <span>{description}</span>
      </div>
      <div className="rxv-bins" data-pan="">
        {bins.map((xs,i)=><div className="rxv-bin" key={i}>
          <span>长度 {i}</span>
          <div>{xs.length?xs.map((word,j)=>{
            const hint='查看 '+pretty(word)+' 的组成'
            return <motion.button key={word} type="button" title={hint} aria-label={hint} aria-pressed={sample===word}
              onClick={()=>inspect(word)}
              initial={p.reduced?false:{opacity:0,x:-8}} animate={{opacity:1,x:0}}
              transition={{duration:seconds(p,.26),delay:seconds(p,.029*(i+Math.min(j,12))),ease:curve}}>
              {pretty(word)}
            </motion.button>
          }):<code className="rxv-empty">{empty}</code>}</div>
          <b>{xs.length}</b>
        </div>)}
      </div>
    </div>
    <div className="rxv-line"><strong>{part?'匹配':'候选'} {bins.flat().length} 个串</strong>
      <span>{bins[0].length?'含空串 ε':'不含空串 ε'}</span><span>点选串，查看组成</span></div>
  </>
}

// --- Two simultaneous recognizers and a last-accept bookmark ---------------

function Scan({p,b}:View<'scan'>){
  const {snap:s,done}=b
  const word=p.values.word
  const snapshots=p.frames.flatMap((frame,i)=>{
    const a=automataBeat(frame)
    return a?.kind==='scan'&&!a.done?[{snap:a.snap,i}]:[]
  })
  const emitted=snapshots.filter(a=>a.snap.emitted)
  const end=s.emitted?s.tokens.at(-1)!.to:s.pos
  const rollback=s.pos-end
  const pct=(i:number)=>100*i/word.length+'%'
  const cells=[...word].map((ch,i)=>{
    const past=done||i<s.start
    const start=emitted.find(({snap})=>snap.start<=i&&i<snap.tokens.at(-1)!.to)?.snap.start
    const attempt=(lo:number|undefined)=>snapshots.find(({snap})=>!snap.emitted&&snap.start===lo&&snap.pos===i+1)
    const hit=(!past&&attempt(s.start))||attempt(start)
    return {ch,i,past,hit,seen:past||i<s.pos,back:!done&&i>=end&&i<s.pos}
  })
  const scrub=useScrub(p,cells.map(cell=>cell.hit?.i))
  const [cursor,setCursor]=useState<{at:number;i:number}>()
  const follow=(i:number)=>({
    onPointerEnter:()=>setCursor({at:p.index,i}),onFocus:()=>setCursor({at:p.index,i}),
    onBlur:()=>setCursor(undefined),'data-pointed':cursor?.at===p.index&&cursor.i===i||undefined
  })
  const cls=(a:ScanSnapshot,k:number)=>a.accepting[k]?'rxv-good':!a.sets[k].length?'rxv-bad':''
  const name=s.winner<0?'':s.winner?'B':'A'
  const latestLabel=s.winner<0?'还没有可接受前缀':'最近接受 '+name+' ('+word.slice(s.start,s.latest)+')'
  const last=s.tokens.at(-1)
  const status=done?'共返回 '+s.tokens.length+' 个片段':s.emitted?
    (last?.kind==='错误'?'跳过 '+last.raw:'返回 '+name+' ('+last?.raw+')'):latestLabel
  return <div className="rxv-scan" style={{'--rxv-cells':word.length} as CSSProperties}>
    <div className="rxv-line rxv-scan-status">
      <strong className={s.emitted&&last?.kind==='错误'&&!done?'rxv-bad':''}>{status}</strong>
      {!done&&(rollback>0?<span className="rxv-return"><CornerDownLeft size={15}/>撤回 {rollback} 位</span>:
        <span>从第 {s.start+1} 位开始，已试读 {s.pos-s.start} 位</span>)}
    </div>
    <div className="rxv-track-block" onPointerLeave={()=>setCursor(undefined)}>
      <div className="rxv-row"><b>输入</b>
        <div className="rxv-tracks rxv-strip" data-pan="" role="group" aria-label="拖动或用方向键试读字符" {...scrub}>
          {cells.map(({ch,i,past,hit,seen,back})=>{
            const hint='试读第 '+(i+1)+' 位 '+ch
            return <button type="button" key={i} title={hint} aria-label={hint} disabled={!hit} {...follow(i)}
              className={past?'rxv-dim':back?'rxv-rewind':seen?'rxv-consumed':''}
              onClick={()=>hit&&p.jump(hit.i)}><small>{i+1}</small>{ch}</button>
          })}
          {!done&&<>
            <motion.i className="rxv-head" initial={false} animate={{left:pct(end)}}
              transition={{duration:seconds(p,rollback ? .78 : .38),ease:curve}}/>
            <motion.i className="rxv-bookmark" initial={false} animate={{left:pct(s.start),width:pct(s.latest-s.start),opacity:s.winner<0?0:1}}/>
            {rollback>0&&<motion.i key={p.index} className="rxv-retreat" style={{right:pct(word.length-s.pos)}}
              initial={p.reduced?false:{width:'0%'}} animate={{width:pct(rollback)}} transition={{duration:seconds(p,.78),ease:curve}}/>}
          </>}
        </div>
      </div>
      {[0,1].map(k=><div key={k} className={'rxv-row rxv-r'+k}>
        <b>{k?'B':'A'}</b><div className="rxv-tracks rxv-dots">
          {cells.map(({ch,i,hit,past,seen})=>{
            const a=hit?.snap
            const state=a&&seen?(a.accepting[k]?'接受':a.sets[k].length?'还可继续':'停止'):'尚未试读'
            const tip=(k?'B':'A')+' · 第 '+(i+1)+' 位 '+ch+' · '+state
            return <button type="button" key={i} title={tip} aria-label={tip} disabled={!hit} {...follow(i)}
              className={(past&&!done?'rxv-dim ':'')+(a&&seen?'rxv-seen '+cls(a,k):'')} onClick={()=>hit&&p.jump(hit.i)}>
              <motion.i key={state} initial={p.reduced?false:{opacity:0,x:-9}} animate={{opacity:1,x:0}}>
                {a&&seen&&(a.accepting[k]?<Check size={14}/>:!a.sets[k].length?<X size={13}/>:null)}
              </motion.i>
            </button>
          })}
        </div>
      </div>)}
      <div className="rxv-row"><b>返回</b><div className="rxv-tracks rxv-fragments">
        {s.tokens.map((token,k)=>{
          const hint='第 '+(token.from+1)+' 至 '+token.to+' 位，'+token.kind+' ('+token.raw+')'
          return <motion.button key={token.from} type="button" title={hint} aria-label={hint}
            style={{gridColumn:(token.from+1)+' / '+(token.to+1)}} className={token.kind==='错误'?'rxv-error':'rxv-r'+(token.kind==='A'?0:1)}
            onClick={()=>p.jump(emitted[k].i)} initial={p.reduced?false:{opacity:0,y:-14}}
            animate={{opacity:1,y:0}} transition={{duration:seconds(p,.4),delay:seconds(p,k===s.tokens.length-1&&rollback ? .53 : 0),ease:curve}}>
            {token.kind==='错误'?'×':token.kind}<span>({token.raw})</span>
          </motion.button>
        })}
        {!s.tokens.length&&<span>尚未返回词素</span>}
      </div></div>
    </div>
    {done?<div className="rxv-line">{s.tokens.map((token,k)=>
      <button type="button" key={k} onClick={()=>p.jump(emitted[k].i)} className={token.kind==='错误'?'rxv-bad':''}>
        <code>{token.kind}({token.raw})</code> · {token.from+1}–{token.to}
      </button>)}</div>:<div className="rxv-scan-sets">
      {s.sets.map((xs,k)=>{
        const q=s.states?.[k]
        return <div key={k} className={'rxv-r'+k}><b>{k?'B':'A'}</b>
          <code>{q!==undefined&&q>=0?label(q)+' ':''}{groupName(xs)}</code>
          <span className={cls(s,k)}>{s.emitted?'末次试读':''}{s.accepting[k]?'接受':xs.length?'可继续':'停止'}</span></div>
      })}
    </div>}
  </div>
}

// --- Position method --------------------------------------------------------

function PositionTree({p,b}:View<'positions'>){
  const {basis,part}=b
  const {root,info}=basis
  const {el,width}=useWidth()
  const order=terms(root)
  const leaves=order.filter(r=>r.kind==='atom')
  const step=Math.max(53,Math.min(102,(width-18)/leaves.length))
  const w=Math.max(width,step*leaves.length+12)
  const locations=new Map<Regex,Point>()
  let h=0
  function locate(r:Regex,level:number):number{
    const x=r.kids.length?r.kids.reduce((n,k)=>n+locate(k,level+1),0)/r.kids.length:
      w/2+(leaves.indexOf(r)-(leaves.length-1)/2)*step
    const y=24+level*47
    locations.set(r,{x,y})
    h=Math.max(h,y+44)
    return x
  }
  locate(root,0)
  const value=part&&info.get(part)
  const focus=locations.get(part??leaves[0])!
  const ref=useFocusPoint(p,focus.x,focus.y)
  return <div className="rxv-position">
    <div className="rxv-tree" ref={el}>
      <div data-pan="" ref={ref} className="rxv-pan">
        <svg width={w} height={h} viewBox={'0 0 '+w+' '+h} role="group" aria-label="增广语法树，选择结点查看其计算">
          {order.map((r,i)=>{
            const here=locations.get(r)!
            return r.kids.map((k,j)=>{
              const there=locations.get(k)!
              const arc=pathOf([[there,{...there,y:there.y-20},{...here,y:here.y+20},here]],v=>v)
              return <g key={i+'-'+j}>
                <path d={arc.d} fill="none" strokeWidth={part===r?2.4:1.6} stroke={part===r?'var(--blue)':'var(--edge)'}
                  strokeDasharray={i>=p.index?'4 4':undefined}/>
                {part===r&&<EdgeTrace p={p} arc={arc} duration={.54} delay={j*.14}/>}
              </g>
            })
          })}
          {order.map((r,i)=>{
            const {x,y}=locations.get(r)!
            const pos=r.kind==='atom'&&info.get(r)?.first[0]
            const hot=r===part
            const active=hot||i<p.index||r.kind==='atom'
            const click=()=>p.jump(i+1)
            const title='查看 '+r.text+(pos?'，位置 '+pos:'')
            const first=pos&&value?.first.includes(pos),last=pos&&value?.last.includes(pos)
            return <g className="rxv-orb" key={i} role="button" tabIndex={0} aria-label={title} aria-pressed={hot}
              transform={'translate('+x+' '+y+')'} onClick={click} onKeyDown={e=>keyAction(e,click)}>
              <title>{title}</title>
              <circle r={20} className="rxv-halo" fill="transparent" stroke="transparent"/>
              <circle r={16} fill={hot?'var(--blue)':active?'var(--paper)':'var(--scene)'}
                stroke={hot?'var(--blue)':active?'var(--rxv-edge)':'var(--strong-line)'} strokeWidth="1.2"/>
              <text textAnchor="middle" y=".34em" fontSize={r.kind==='cat'?22:15} fontWeight="680"
                fill={hot?'var(--paper)':active?'var(--ink)':'var(--quiet)'}>{r.kind==='atom'?r.text:r.kind==='cat'?'·':r.kind==='alt'?'|':r.kind}</text>
              {pos&&<g transform="translate(0 30)">
                {first&&<path d="M-14 6 V-6" stroke="var(--blue)" strokeLinecap="round" strokeWidth="3"/>}
                {last&&<path d="M14 6 V-6" stroke="var(--green)" strokeLinecap="round" strokeWidth="3"/>}
                <text textAnchor="middle" fontSize="13" y=".34em" fontWeight="640" fill={first||last?'var(--ink)':'var(--sub)'}>{pos}</text>
              </g>}
            </g>
          })}
        </svg>
      </div>
    </div>
    <div className="rxv-properties">
      {value?<><code>{part.text}</code><span>可空 <b>{value.nullable?'是':'否'}</b></span>
        <div><b>firstpos</b><StateSet ns={value.first} p={p} delay={.29} key={'f'+p.index}/></div>
        <div><b>lastpos</b><StateSet ns={value.last} p={p} delay={.47} key={'l'+p.index}/></div>
      </>:<><strong>叶子编号</strong><span>从左到右，跳过 ε</span>
        <div className="rxv-numbered">{basis.labels.slice(1).map((c,i)=>
          <button type="button" key={i} onClick={()=>p.jump(order.indexOf(leaves.filter(r=>r.text!=='ε')[i])+1)}
            title={'查看位置 '+(i+1)}>{c}<sub>{i+1}</sub></button>)}</div></>}
    </div>
  </div>
}

function Followers({p,basis}:{p:VisualProps;basis:PositionData}){
  const {labels,follow}=basis
  const [pos,choose]=useState(()=>Math.max(1,follow.findIndex(row=>row.length>0)))
  const uid=useId().replace(/[^a-zA-Z0-9_-]/g,'')
  const {el,width}=useWidth()
  const count=labels.length-1
  const gap=Math.max(68,Math.min(132,(width-28)/count))
  const w=Math.max(width,gap*count+24)
  const point=(i:number)=>({x:w/2+(i-(count+1)/2)*gap,y:109})
  const ref=useFocusPoint(p,point(pos).x,109)
  return <div ref={el}>
    <div className="rxv-pan" data-pan="" ref={ref}>
      <svg width={w} height={218} role="group" aria-label="后继位置，点选任意叶子切换起点">
        <defs><marker id={uid+'follow'} markerUnits="userSpaceOnUse" viewBox="0 0 8 8" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" fill="var(--blue)"/>
        </marker></defs>
        {follow[pos].map((to,i)=>{
          const a=point(pos),target=point(to)
          const lift=109+Math.sign(pos-to)*(37+Math.abs(pos-to)*57/count)
          const arc=pos===to?pathOf([[{x:a.x-15,y:91},{x:a.x-54,y:20},{x:a.x+54,y:20},{x:a.x+15,y:90}]],v=>v):
            edgePath(a,target,22,lift,v=>v)
          return <g key={pos+'-'+to}>
            <path d={arc.d} markerEnd={'url(#'+uid+'follow)'} stroke="var(--blue)" strokeWidth={1.75} fill="none"/>
            <EdgeTrace p={p} arc={arc} duration={.6} delay={i*.06}/>
          </g>
        })}
        {labels.slice(1).map((ch,i)=>{
          const q=i+1,{x,y}=point(q)
          const hot=q===pos,seen=follow[pos].includes(q)
          const click=()=>{p.pause();choose(q)}
          const title='位置 '+q+' 的后继 '+groupName(follow[q])
          return <g className="rxv-orb" role="button" aria-label={title} tabIndex={0} key={q} transform={'translate('+x+' '+y+')'}
            aria-pressed={hot} onClick={click} onKeyDown={e=>keyAction(e,click)}>
            <title>{title}</title>
            <circle r={26} fill="transparent" className="rxv-halo" stroke={seen&&hot?'var(--green)':'transparent'}/>
            <circle r={22} stroke={hot?'var(--blue)':seen?'var(--green)':'var(--rxv-edge)'} strokeWidth={seen?1.8:1.2} fill={hot?'var(--blue)':'var(--paper)'}/>
            <text fontSize="17" fontWeight="620" fill={hot?'var(--paper)':'var(--ink)'} textAnchor="middle" y=".35em">{ch}<tspan dy="6" fontSize={12}>{q}</tspan></text>
          </g>
        })}
      </svg>
    </div>
    <div className="rxv-line"><code>followpos({pos})</code><LinkArrow p={p}/>
      <StateSet ns={follow[pos]} hot={follow[pos]} final={count} p={p} key={pos}/></div>
    <div className="rxv-note">点选叶子查看后继，结束标记 # 没有后继</div>
  </div>
}

// --- Partition refinement and quotient ------------------------------------

function Groups({p,b}:View<'groups'>){
  const {d,parts,round,stable,min}=b
  const raw=round<0
  const owner=(q:number)=>parts.findIndex(s=>s.includes(q))
  const dest=(q:number,k:number)=>raw?label(d.delta[q][k]):min?label(owner(d.delta[q][k])):'G'+(owner(d.delta[q][k])+1)
  const difference=(left:number,right:number)=>d.alphabet.findIndex((_,j)=>dest(left,j)!==dest(right,j))
  const split=(q:number)=>parts[owner(q)].find(v=>difference(q,v)>=0)
  const [choice,select]=useStepChoice<number>(p)
  const q=choice??(!raw&&!stable?range(d.sets.length).find(t=>split(t)!==undefined)??0:0)
  const other=split(q)
  const test=other===undefined?-1:difference(q,other)
  const signature=(v:number)=><span className="rxv-sign">
    {d.alphabet.map((c,k)=><span key={k} className={!raw&&test===k&&(q===v||other===v)?'rxv-split':''}>{c}→{dest(v,k)}</span>)}
  </span>
  return <>
    <div className={'rxv-grouping'+(min?' rxv-merged':raw?' rxv-unpartitioned':'')} data-pan="">
      {parts.map((states,g)=>{
        const accept=d.accept[states[0]]
        return <motion.div key={raw?'raw':states.join('-')} layout={!p.reduced} className={'rxv-group'+(accept?' rxv-accepts':'')}>
          {!raw&&<div className="rxv-group-title">{min?<Disk d={min} q={g} hot={owner(q)===g}/>:<b>G{g+1}</b>}
            <span>{accept?'接受':'非接受'}</span>{min&&signature(states[0])}</div>}
          <div className="rxv-members">
            {states.map(v=><motion.button key={v} type="button" layoutId={p.reduced?undefined:'rxv-state-'+v}
              transition={{layout:{duration:seconds(p,.66),ease:curve}}}
              title={label(v)+' 对应 NFA 状态 '+groupName(d.sets[v])} aria-pressed={q===v}
              onClick={()=>select(v)}>
              {min?<code>{label(v)}</code>:<><Disk d={d} q={v} hot={q===v}/>{signature(v)}</>}
            </motion.button>)}
          </div>
        </motion.div>
      })}
    </div>
    <div className="rxv-line rxv-verdict">
      {raw?<><code>{label(q)}</code><span>对应</span><StateSet ns={d.sets[q]}/><span>{d.accept[q]?'接受':'非接受'}</span></>:
        min?<><span>原状态</span><code>{parts[owner(q)].map(label).join('、')}</code><ArrowRight size={16}/><strong>{label(owner(q))}</strong></>:
        other!==undefined?<><span>读 {d.alphabet[test]}</span><code>{label(q)} → {dest(q,test)}</code>
          <code>{label(other)} → {dest(other,test)}</code><strong>下一轮分开</strong></>:
        <><strong>G{owner(q)+1}</strong>{parts[owner(q)].length===1?'只有一个状态':'组内每个字母都指向相同的目标组'}
          {stable&&<span>划分已稳定</span>}</>}
    </div>
  </>
}

function Diagram({p,b}:{p:VisualProps;b:AutomataBeat}){
  switch(b.kind){
    case 'language':return <Samples p={p} b={b}/>
    case 'piece':return <NfaCanvas p={p} b={b}/>
    case 'read':return b.d?<DfaFan p={p} b={b} d={b.d}/>:<NfaCanvas p={p} b={b}/>
    case 'subset':return <Subsets p={p} b={b}/>
    case 'dfa':return <DfaFan p={p} b={b} d={b.d}/>
    case 'scan':return <Scan p={p} b={b}/>
    case 'positions':return b.follow?<Followers p={p} basis={b.basis}/>:<PositionTree p={p} b={b}/>
    case 'groups':return <Groups p={p} b={b}/>
  }
}

export default function Automata(p:VisualProps){
  const uid=useId()
  const [inspect,setInspect]=useState(false)
  const b=automataBeat(p.frames[p.index])
  if(!b)return p.fallback
  const original=p.fig.kind==='graph'?'完整图':'数据表'
  return <MotionConfig reducedMotion={p.reduced?'always':'never'} transition={{duration:seconds(p,.42),ease:curve}}>
    <LayoutGroup id={uid}>
      <div className="rxv" data-reduced={p.reduced?'true':undefined}>
        <div className="rxv-top">
          {!inspect&&<TopLine p={p} b={b}/>}
          <button type="button" className="rxv-toggle" aria-pressed={inspect} title={inspect?'返回互动画面':'查看'+original}
            onClick={()=>{p.pause();setInspect(!inspect)}}>
            {inspect?'返回图解':original}
          </button>
        </div>
        {inspect?<div className="rxv-original">{p.fallback}</div>:<Diagram p={p} b={b}/>}
      </div>
    </LayoutGroup>
  </MotionConfig>
}
