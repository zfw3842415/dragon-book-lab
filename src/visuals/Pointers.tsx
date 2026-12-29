import {createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react'
import {motion} from 'motion/react'
import {ArrowRight, ArrowUpRight} from 'lucide-react'
import type {VisualProps} from './types'
import {range} from '@/lab/model'
import {intersect, set, union} from '@/lab/advanced/common'
import {parseEdges, pathClosure} from '@/lab/advanced/relations'
import {solvePointers} from '@/lab/advanced/fields'
import {resolveDispatch} from '@/lab/advanced/dispatch'
import {contextFlow} from '@/lab/advanced/context'
import {buildBdd} from '@/lab/advanced/bdd'
import './Pointers.css'

type Point=[number,number]
type Curve=[number,number,number,number,number,number,number,number]
type Color='blue'|'source'|'teal'|'gray'|'amber'|'ink'
const colors:Record<Color,string>={
  blue:'var(--blue)',source:'var(--ptv-source)',teal:'var(--green)',gray:'var(--ptv-rule)',amber:'var(--orange)',ink:'var(--ink)'
}
const sub='var(--sub)',paper='var(--paper)'
const rounded=(v:number)=>Math.round(v*10)/10
const midway=(i:number,n:number,size:number,gap=0)=>gap+(i+.5)*(size-2*gap)/n
const cubic=(v:Curve)=>'M'+v.slice(0,2).join(' ')+' C'+v.slice(2).join(' ')
function connect(from:Point,to:Point,vertical=false):Curve{
  const [x,y]=from,[u,v]=to
  return vertical?[x,y,x,(y+v)/2,u,(y+v)/2,u,v]:[x,y,(x+u)/2,y,(x+u)/2,v,u,v]
}
const reverse=([x,y,a,b,c,d,u,v]:Curve):Curve=>[u,v,c,d,a,b,x,y]
function along(v:Curve,t:number):Point{
  const s=1-t
  const at=(i:number)=>rounded(s*s*s*v[i]+3*s*s*t*v[i+2]+3*s*t*t*v[i+4]+t*t*t*v[i+6])
  return [at(0),at(1)]
}

type ModelFields=ReturnType<typeof solvePointers>
type ModelDispatch=ReturnType<typeof resolveDispatch>
type ModelContext=ReturnType<typeof contextFlow>
type ModelPath=ReturnType<typeof pathClosure>
type ModelBdd=ReturnType<typeof buildBdd>
type Model=
 | {id:'12.1'|'12.2'}
 | {id:'12.3';graph:ModelPath}
 | {id:'12.4';heap:ModelFields;names:string[]}
 | {id:'12.5';graph:ModelDispatch}
 | {id:'12.6';flow:ModelContext;objects:string[];recursive:boolean}
 | {id:'12.7';bdd:ModelBdd;q:number;query:string}

function prepare(id:string,values:VisualProps['values']):Model|null{
  const {source,mode,query,links,recursion,length}=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.trim()]))
  try{
    switch(id){
      case '12.1':case '12.2':return {id}
      case '12.3':return {id,graph:pathClosure(parseEdges(source),mode==='半朴素',length==='允许零步')}
      case '12.4':return {id,heap:solvePointers(source,mode==='区分字段'),names:query.split(/[\s,，]+/)}
      case '12.5':return {id,graph:resolveDispatch(source,links,mode)}
      case '12.6':{
        const recursive=recursion==='可能递归',objects=source.split(/[\s,，]+/)
        if(objects.length<2||objects.length>3)return null
        return {id,objects,recursive,flow:contextFlow(objects,recursive,mode)}
      }
      case '12.7':{
        if(!/^[a-d][HK]$/.test(query))return null
        const q='abcd'.indexOf(query[0])*2+Number(query[1]==='K')
        return {id,q,query,bdd:buildBdd(source==='-'?[]:source.split(/[\s,，]+/),mode)}
      }
      default:return null
    }
  }catch{return null}
}

interface Scene extends VisualProps{
  w:number;uid:string;duration:number;animated:boolean;inspecting:boolean;inspect:()=>void
}
const CanvasContext=createContext<Scene|null>(null)
function useScene(){return useContext(CanvasContext)!}
const ease=[.22,.74,.24,1] as const

export default function Pointers(props:VisualProps){
  const {id,values,frames,index,fig,fallback}=props
  const uid='ptv'+useId().replace(/[^a-zA-Z0-9]/g,'')
  const model=useMemo(()=>prepare(id,values),[id,values])
  const ref=useRef<HTMLDivElement>(null)
  const [w,setW]=useState(770)
  const [inspecting,setInspecting]=useState(false)
  // Let the common table renderer handle the final strategy comparisons.
  const common=index===frames.length-1&&fig.kind==='table'&&id!=='12.5'
  useLayoutEffect(()=>{
    const node=ref.current
    if(!node)return
    const measure=()=>{if(node.clientWidth)setW(node.clientWidth)}
    measure()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(measure)
    observer.observe(node)
    return ()=>observer.disconnect()
  },[common,model])
  if(!model||common)return fallback
  const scene:Scene={...props,w,uid,inspecting,
    duration:props.reduced||props.previous===index?0:1/Math.max(.5,props.speed),
    animated:!props.reduced&&props.previous!==index,
    inspect:()=>{props.pause();setInspecting(!inspecting)}
  }
  return <div className="ptv" ref={ref} data-static={props.reduced||undefined}>
    <CanvasContext.Provider value={scene} key={id+JSON.stringify(values)}>
      {model.id==='12.1'&&<Calls/>}
      {model.id==='12.2'&&<Effects/>}
      {model.id==='12.3'&&<Relations graph={model.graph}/>}
      {model.id==='12.4'&&<Fields heap={model.heap} names={model.names}/>}
      {model.id==='12.5'&&<Dispatch graph={model.graph}/>}
      {model.id==='12.6'&&<Contexts flow={model.flow} objects={model.objects} recursive={model.recursive}/>}
      {model.id==='12.7'&&<Decisions bdd={model.bdd} query={model.query} q={model.q}/>}
    </CanvasContext.Provider>
  </div>
}

function Lesson({title,foot,children}:{title:ReactNode;foot:ReactNode;children:ReactNode}){
  const {inspecting,inspect,fallback,fig}=useScene()
  const label=fig.kind==='graph'?'原图':fig.kind==='trace'?'明细':'数据表'
  return <>
    <div className="ptv-top">
      <div className="ptv-heading">{title}</div>
      <button type="button" className="ptv-toggle" aria-pressed={inspecting}
        title={inspecting?'回到动态图解':'暂停并查看当前步骤的完整数据'} onClick={inspect}>
        {inspecting?'返回图解':'查看'+label}
      </button>
    </div>
    {inspecting?<div className="ptv-source">{fallback}</div>:<>
      {children}
      <div className="ptv-foot">{foot}</div>
    </>}
  </>
}

function Legend({tone,children}:{tone:Color;children:ReactNode}){
  return <span className="ptv-key" style={{color:colors[tone]}}><i/>{children}</span>
}

function Board({width,height,label,children}:{width?:number;height:number;label:string;children:ReactNode}){
  const {uid,w}=useScene()
  return <svg className="ptv-art" role="group" aria-label={label} viewBox={'0 0 '+(width??w)+' '+height}>
    <defs>
      {Object.entries(colors).map(([tone,paint])=><marker key={tone} id={uid+tone}
        markerWidth={8} markerHeight={8} viewBox="0 0 8 8" refX={7} refY={4} orient="auto" markerUnits="userSpaceOnUse">
        <path d="M0 0.7 L7.6 4 L0 7.3 L1.8 4Z" fill={paint}/>
      </marker>)}
    </defs>
    {children}
  </svg>
}

// Pointer and keyboard focus inspect a dependency without moving the playhead.
// The explicit click or Enter action still performs the original jump.
function useProbe(){
  const {index,playing}=useScene()
  const [peek,setPeek]=useState<{step:number;key:string}>()
  const focus=!playing&&peek?.step===index?peek.key:undefined
  const probe=(key:string)=>(on:boolean)=>{
    if(playing&&on)return
    setPeek(prev=>on?{step:index,key}:prev?.key===key?undefined:prev)
  }
  return {focus,probe}
}

type Probe=(on:boolean)=>void
function Hit({label,action,selected,probe,children}:{label:string;action?:()=>void;selected?:boolean;probe?:Probe;children:ReactNode}){
  return <g role={action?'button':undefined} className={action?'ptv-hit':undefined} tabIndex={action?0:undefined}
    aria-label={action?label:undefined} aria-pressed={action?selected:undefined} onClick={action}
    onMouseEnter={probe?()=>probe(true):undefined} onMouseLeave={probe?()=>probe(false):undefined}
    onFocus={probe?e=>{if(e.currentTarget.matches(':focus-visible'))probe(true)}:undefined} onBlur={probe?()=>probe(false):undefined}
    onKeyDown={action?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action()}}:undefined}>
    <title>{label}</title>{children}
  </g>
}

function Word({x=0,y=0,children,tone='ink',size=14,bold=false,align='middle',ui=false}:{
  x?:number;y?:number;children:ReactNode;tone?:Color|'sub'|'white';size?:number;bold?:boolean
  align?:'start'|'middle'|'end';ui?:boolean
}){
  return <text x={x} y={y} dy=".35em" textAnchor={align} fontSize={Math.max(12,size)} fontWeight={bold?650:490}
    fontFamily={ui?'var(--ui)':'var(--mono)'} fill={tone==='sub'?sub:tone==='white'?'white':colors[tone]}>{children}</text>
}

// A ruled label keeps a procedure and its current value on the same baseline.
function LabelRule({width,height,tone='gray',lit=false,align='middle'}:{
  width:number;height:number;tone?:Color;lit?:boolean;align?:'start'|'middle'|'end'
}){
  const x=-width/2
  const a=align==='start'?x:align==='end'?width/2-22:-11
  return <>
    <rect x={x} y={-height/2} width={width} height={height} fill="none" pointerEvents="all"/>
    <path d={'M'+x+' 0h'+width} stroke="var(--ptv-rule)" strokeOpacity=".52"/>
    <path className="ptv-underline" d={'M'+a+' 0h22'} stroke={colors[tone]} strokeWidth={1.8} opacity={lit?1:0}/>
  </>
}

// Paths and travelling values use exactly the same cubic, even for loops and back edges.
function Signal({curve,tone='blue',delay=0,span=.68,value}:{
  curve:Curve;tone?:Color;delay?:number;span?:number;value?:string
}){
  const {duration,animated,index}=useScene()
  if(!animated)return null
  const points=range(25).map(i=>along(curve,i/24))
  const width=8+(value?.length??0)*7.7
  return <motion.g key={index} pointerEvents="none" initial={{x:curve[0],y:curve[1],opacity:0}}
    animate={{x:points.map(p=>p[0]),y:points.map(p=>p[1]),opacity:[0,1,1,0]}}
    transition={{duration:duration*span,delay:duration*delay,ease:'linear',opacity:{times:[0,.12,.87,1],duration:duration*span,delay:duration*delay}}}>
    {value?<><rect x={-width/2} y={-10} width={width} height={20} rx={3} fill={paper}/>
      <Word tone={tone} size={12} bold>{value}</Word></>:
      <circle r={3.8} fill={colors[tone]} stroke={paper} strokeWidth={1.4}/>}
  </motion.g>
}

function Wire({curve,tone='gray',active=false,signal=active,delay=0,dashed=false,arrow=true,
  weight,opacity=1,retract=false,value,span,action,label,probe}:{
  curve:Curve;tone?:Color;active?:boolean;signal?:boolean;delay?:number;dashed?:boolean;arrow?:boolean
  weight?:number;opacity?:number;retract?:boolean;value?:string;span?:number;action?:()=>void;label?:string;probe?:Probe
}){
  const {uid,duration,animated}=useScene()
  const d=cubic(curve)
  const width=weight??(active?2.1:1.25)
  const fresh=animated&&active&&signal&&!dashed&&!retract
  return <>
    <motion.g initial={retract?{opacity:1}:false} animate={{opacity:retract?0:opacity}} transition={{duration:(retract?.58:.28)*duration}}>
      <motion.path d={d} initial={false} animate={{d}} transition={{ease,duration:duration*.54}}
        fill="none" stroke="var(--ptv-ground)" strokeWidth={width+3} strokeLinecap="round"/>
      <motion.path d={d} fill="none" stroke={colors[tone]} strokeWidth={width}
        strokeDasharray={dashed?'5 5':undefined} strokeLinecap="round" markerEnd={arrow?'url(#'+uid+tone+')':undefined}
        initial={fresh?{pathLength:0}:retract?{pathLength:1}:false}
        animate={{d,...(dashed?{}:{pathLength:retract?0:1})}}
        transition={{duration:duration*.54,ease,pathLength:{duration:duration*.55,delay:duration*delay,ease}}}/>
      {action&&<Hit action={action} probe={probe} label={label??'查看来源'}><path d={d} fill="none" stroke="transparent"
        strokeWidth={12} className="ptv-wire-hit"/></Hit>}
    </motion.g>
    {signal&&<Signal curve={retract?reverse(curve):curve} tone={tone} delay={delay} span={span} value={value}/>}
  </>
}

function Move({at,origin,children,delay=0}:{at:Point;origin?:Point;children:ReactNode;delay?:number}){
  const {animated,duration}=useScene()
  return <motion.g initial={origin&&animated?{x:origin[0],y:origin[1],opacity:.3}:false}
    animate={{x:at[0],y:at[1],opacity:1}} transition={{duration:duration*.57,ease,delay:delay*duration}}>{children}</motion.g>
}


// 12.1 — The bend and the direction are determined by the actual call graph.
function Calls(){
  const {index,w,fig,jump,values,fallback}=useScene()
  if(fig.kind!=='graph')return fallback
  const portrait=w<578,h=portrait?328:232
  const returning=index>=3
  const cols=['m','c','w','s','f']
  const specs=fig.nodes.map(n=>{
    const col=cols.indexOf(n.id[0])
    const middle=n.y===47
    const x=portrait?(middle?w/2:n.y<47?w*.25:w*.75):
      [44,w*.236,w*.451,w*.657,w-64][col]
    const y=portrait?[24,90,158,229,298][col]:middle?h/2:n.y<47?54:h-54
    const width=[72,88,100,76,108][col],height=col?50:39
    return {n,col,x,y,width,height}
  })
  const edges=fig.edges.map(e=>{
    const from=specs.find(t=>t.n.id===e.from)!,to=specs.find(t=>t.n.id===e.to)!
    const dir=returning?-1:1
    const curve=portrait?connect([from.x,from.y+dir*(from.height/2+1)],[to.x,to.y-dir*(to.height/2+1)],true):
      connect([from.x+dir*(from.width/2+1),from.y],[to.x-dir*(to.width/2+1),to.y])
    const sender=from.col===3?specs.find(t=>t.n.id===(returning?'f':'w')+from.n.id.slice(1))??
      specs.find(t=>t.n.id===(returning?'f0':'w0')):from
    const label=to.col===1?to.n.note:sender?.n.note
    const value=label?.match(/(?:^|[ =])(NAC|-?\d+)$/)?.[1]
    const token=values.mode==='过程摘要'&&index>0&&index<4?(returning?'f(x)':'x'):value
    return {e,curve,from,to,token}
  })
  const tone=returning?'teal':'blue'
  return <Lesson title={<><Legend tone={tone}>{returning?'沿返回边传值':'沿调用边传值'}</Legend>
    <span>{'f(x) = '+values.coeff?.trim().split(/[\s,，]+/).map((v,i)=>i?(+v<0?' − ':' + ')+Math.abs(+v):v+'x').join('')}</span></>}
    foot={<><span>{fig.footer}</span>{fig.nodes.some(n=>n.note?.includes('NAC'))&&<Legend tone="amber">NAC · 不能确定唯一常量</Legend>}</>}>
    <Board height={h} label="调用和返回路径，选择过程可回到有关的步骤">
      {edges.map(({e,curve,from,to})=><Wire key={[e.from,e.to].sort().join('-')} curve={curve}
        active={e.active} signal={false} dashed={returning} tone={e.active?tone:'gray'}
        weight={e.active?2.1:1.35} opacity={from.n.active||to.n.active?1:.74}/>)}
      {specs.map(({n,x,y,width,height,col})=>{
        const unknown=n.note?.includes('NAC')
        const hot=n.active
        const color:Color=unknown?'amber':hot?tone:'gray'
        return <Move key={n.id} at={[x,y]}>
          <Hit label={n.label+' '+(n.note??'')+'，定位第 '+((n.jump??0)+1)+' 步'} action={()=>jump(n.jump??0)}>
            {n.note?<LabelRule width={width} height={height} tone={color} lit={hot}/>:
              <rect x={-width/2} y={-height/2} width={width} height={height} fill="none" pointerEvents="all"/>}
            <Word y={n.note?-13:0} size={col===3?15:17} bold tone={hot?color:'ink'}>{n.label}</Word>
            {n.note&&<Word y={13} size={13} tone={unknown?'amber':hot?'ink':'sub'}>{n.note}</Word>}
          </Hit>
        </Move>
      })}
      {edges.map(({e,curve,from,token})=>e.active&&<Signal key={e.from+'-'+e.to} curve={curve}
        delay={index===2&&from.col===3||index===3&&from.col===3?.38:0} span={index===2||index===3?.5:.65}
        tone={tone} value={token}/>)}
    </Board>
  </Lesson>
}

// 12.2 — Align addresses by physical array, then carry both selected sets
// into the same positions and show the intersection in a third track.
function Effects(){
  const {frames,index,fig,w,jump,fallback,pause}=useScene()
  const {focus,probe}=useProbe()
  const [pinned,pin]=useState<{step:number;slot:number}>()
  const selectedSlot=focus!==undefined?Number(focus):pinned?.step===index?pinned.slot:undefined
  const all=frames[1]?.fig
  if(fig.kind!=='trace'||all?.kind!=='trace')return fallback
  const checking=index>1,small=w<424
  const source=index?all.rows:fig.rows
  const labels=fig.rows.map(r=>r.label)
  const tick=all.rows.some(r=>r.cells.includes('total'))
  const left=small?50:88,tail=tick?(small?38:74):3
  const pitch=(w-left-tail)/12,cell=pitch-1
  const h=234
  const gap=small?3:5
  const col=(i:number)=>i===12?w-tail/2:left+pitch*(i+.5)
  const size=(i:number)=>i===12?tail-gap*2:cell
  const same=checking?fig.rows[2].cells:[]
  const array=(name:string)=>name[0]
  const addr=(name:string)=>name==='total'?12:Number(name.slice(2,-1))
  const targets=source.map((r,i)=>{
    const order=labels.indexOf(r.label)
    const y=checking?order<0?(i<2?28:215):67+order*105:46+i*53
    return {r,y,i,selected:order>=0}
  })
  const level=checking?119:0
  const hits=targets.filter(t=>t.selected&&t.r.cells.some(c=>addr(c)===selectedSlot))
  return <Lesson title={<><Legend tone="blue">读取</Legend><Legend tone="source">写入</Legend>
    <span>{selectedSlot!==undefined?(hits.length?hits.map(t=>t.r.label+' '+t.r.cells.find(c=>addr(c)===selectedSlot)).join(' · '):'这个位置没有访问'):checking?'交集 '+same.length+' 处':'下标相同还需核对数组名'}</span></>}
    foot={<div className="ptv-checks">{['真依赖','反依赖','输出依赖'].map((label,i)=>{
      const step=frames[i+2].fig
      if(step.kind!=='trace')return null
      const [one,two,result]=step.rows
      return <button type="button" aria-pressed={index===i+2} key={label} onClick={()=>jump(i+2)}
        title={'查看 '+one.label+' 与 '+two.label+' 的交集'}>
        <span>{label}</span><code>{one.label} ∩ {two.label}</code>
        {i+2<=index&&<b data-conflict={!!result.cells.length}>{result.cells.length}</b>}
      </button>
    })}</div>}>
    <Board height={h} label="各过程的读写范围按实际下标对齐，高亮同时访问的物理地址">
      {range(tick?13:12).map(i=><g key={i}>
        {selectedSlot===i&&<rect x={col(i)-size(i)/2} y={25} width={size(i)} height={197}
          fill={colors.blue} opacity=".055"/>}
        <Word x={col(i)} y={12} tone={selectedSlot===i?'blue':'sub'} bold={selectedSlot===i} size={small?12:13}>{i===12?'total':i}</Word>
        <path d={'M'+(col(i)-size(i)/2)+' 24V222'} stroke={colors.gray} strokeOpacity={.33} strokeDasharray="1 4"/>
      </g>)}
      {same.map(name=>{
        const i=addr(name),x=col(i)
        return <g key={name}>
          <rect x={x-size(i)/2} y={67} width={size(i)} height={105} fill={colors.amber} opacity=".11"/>
          <Wire curve={connect([x,83],[x,level-12],true)} active tone="amber" arrow={false}/>
          <Wire curve={connect([x,156],[x,level+12],true)} active tone="amber" arrow={false}/>
        </g>
      })}
      {targets.map(({r,y,i,selected})=>{
        const read=i%2===0
        const tone:Color=read?'blue':'source'
        return <Move key={r.label} at={[0,y]}>
          <g opacity={selected?1:0} pointerEvents={selected?'auto':'none'}>
            <Word x={2} size={small?11:14} align="start" tone={tone} bold>{r.label} {array(r.cells[0])}</Word>
            {range(tick?13:12).map(j=>{
              const name=r.cells.find(n=>addr(n)===j)
              const shared=name&&same.includes(name)
              const x=col(j),mark=shared?'amber':tone
              const first=j===12||name===r.cells[0]
              const last=j===12||!r.cells.some(c=>addr(c)===j+1&&c!=='total')
              return <g key={j} opacity={selectedSlot!==undefined&&selectedSlot!==j?.5:1}>
                {name?<title>{r.label+' '+name}</title>:null}
                {name?<g>
                  <rect x={x-size(j)/2} y={-12} height={24} width={size(j)}
                    fill={colors[mark]} fillOpacity={shared?.24:.13}/>
                  <path d={'M'+(x-size(j)/2)+' -12h'+size(j)+'m0 24h-'+size(j)}
                    stroke={colors[mark]} strokeWidth={1.15}/>
                  {first&&<path d={'M'+(x-size(j)/2)+' -12v24'} stroke={colors[mark]} strokeWidth={1.15}/>}
                  {last&&<path d={'M'+(x+size(j)/2)+' -12v24'} stroke={colors[mark]} strokeWidth={1.15}/>}
                  {shared||first||j===selectedSlot?
                    <Word x={x} size={small?12:13} bold tone={mark}>{read?'R':'W'}</Word>:
                    <path d={'M'+x+' -3v6'} stroke={colors[mark]} strokeOpacity=".67"/>}
                </g>:<path d={'M'+(x-size(j)/2)+' 0h'+size(j)+'M'+x+' -3v6'} stroke={colors.gray} strokeOpacity=".62"/>}
              </g>
            })}
          </g>
        </Move>
      })}
      {checking&&<g>
        <Word align="start" x={2} y={level} tone={same.length?'amber':'teal'} ui bold size={small?12:14}>交集</Word>
        <path d={'M'+left+' '+level+'H'+(w-3)} stroke={colors.gray} strokeOpacity=".45"/>
        {!same.length?<g transform={'translate('+((w+left)/2)+' '+level+')'}>
          <rect x={-22} y={-13} width={44} height={26} fill="var(--ptv-ground)"/><Word tone="teal" bold>∅</Word>
        </g>:same.map(name=>{
          const x=col(addr(name))
          return <g key={name}><circle r={Math.min(8,pitch*.36)} cx={x} cy={level} fill={colors.amber}/></g>
        })}
      </g>}
      {range(tick?13:12).map(j=><Hit key={j} label={j===12?'追踪 total':'追踪下标 '+j}
        selected={selectedSlot===j} probe={probe(String(j))} action={()=>{
          pause();pin(pinned?.step===index&&pinned.slot===j?undefined:{step:index,slot:j})
        }}>
        <rect x={col(j)-size(j)/2} width={size(j)} height={223} fill="none" pointerEvents="all"/>
      </Hit>)}
    </Board>
  </Lesson>
}


// 12.3 — Every occupied matrix cell has a witness, not just the example
// picked by the narration. A click follows the two premises of its last join.
function Relations({graph}:{graph:ModelPath}){
  const {index,w,jump,pause,values,animated,duration}=useScene()
  const {rounds,born,nodes,edges,witnesses}=graph
  const [picked,pick]=useState<{index:number;pair:string}>()
  const timeline=rounds.flatMap((r,i)=>r.proof?[{round:i+1,proof:true},{round:i+1,proof:false}]:[{round:i+1,proof:false}])
  const scene=timeline[index-2]
  const round=scene?.round??0,preview=scene?.proof??false
  const known=round-Number(preview),current=rounds[round-1]
  const fallback=rounds[round-2]?.added[0]??edges[0]
  const pair=(picked?.index===index&&picked.pair)||current?.added[0]||fallback
  const witness=!round?pair:witnesses.get(pair)??pair,join=witness.length>2
  const x=pair[0],z=pair[1],y=witness.at(-2)??x
  const wide=w>=564
  const square=Math.min(w,Math.max(186,(nodes.length+1)*35),wide?w*.445:w)
  const size=wide?w-square-20:w,h=wide?203:149
  const stepFor=(p:string)=>2+timeline.findIndex(state=>!state.proof&&state.round===born.get(p))
  const focus=(p:string)=>{pause();pick({pair:p,index})}
  const go=(p:string)=>{const k=stepFor(p);jump(k);pick({pair:p,index:k})}
  const a=size*.14,b=size/2,c=size-a,m=h*.38
  const top:Curve=[a+14,m-14,a+size*.14,m-h*.31,c-size*.14,m-h*.31,c-14,m-14]
  const bottom:Curve=[a+13,m+17,a+size*.13,h*.86,c-size*.13,h*.86,c-13,m+17]
  const count=[...born.values()].filter(i=>i<=known).length
  const matrixTitle=round?'path · 数字表示首次推出的轮次':'edge · 行指向列'
  return <Lesson title={<><strong>{!round?'edge':preview?'第 '+round+' 轮 · 连接':'第 '+round+' 轮 · Δ '+current.added.length}</strong>
    <span>{round?'已有 '+count+' / '+nodes.length**2+' 个有序对':'直接边 '+edges.length+' 条'}</span></>}
    foot={<><span>{matrixTitle}</span>
      <button type="button" className="ptv-link" title="查看此有序对的首次推导" onClick={()=>go(pair)}>
        {pair[0]} → {pair[1]} · 第 {born.get(pair)} 轮<ArrowUpRight size={14}/>
      </button></>}>
    <div className="ptv-rel" style={wide?{gridTemplateColumns:square+'px minmax(0,1fr)'}:undefined}>
      <div className="ptv-matrix" role="group" aria-label={matrixTitle}
        style={{width:square,gridTemplateColumns:'repeat('+(nodes.length+1)+',minmax(0,1fr))'}}>
        <span>↘</span>{nodes.map(v=><span key={v}>{v}</span>)}
        {nodes.flatMap(from=>[<span key={from}>{from}</span>,...nodes.map(to=>{
          const key=from+to,birth=born.get(key)
          const seen=!round?edges.includes(key):!!birth&&birth<=known
          const result=pair===key
          const premise=join&&key===x+y?'blue':join&&key===y+z?'source':undefined
          return <button type="button" key={key} disabled={!seen&&!result} aria-pressed={result}
            data-fresh={round&&seen&&birth===round||undefined} data-support={premise}
            aria-label={from+' 到 '+to+(!seen?result?'，待加入':'，尚未推出':'，查看推导路径')}
            title={seen?witnesses.get(key)?.split('').join(' → '):undefined} onClick={()=>focus(key)}>
            {seen?<motion.span key={round?'fact':'edge'} initial={animated&&round===birth?{scale:.55,y:7,opacity:.2}:false}
              animate={{scale:1,y:0,opacity:1}} transition={{ease,duration:duration*.48,delay:duration*.29}}>
              {round?birth:'✓'}
            </motion.span>:result?'?':'·'}
          </button>
        })])}
      </div>
      <div className="ptv-witness">
        <Board width={size} height={h} label={'路径 '+[...witness].join(' → ')}>
          {join?<g>
            <Wire curve={connect([a+21,m],[b-22,m])} tone="blue" active span={.45}/>
            <Wire curve={connect([b+21,m],[c-22,m])} tone="source" active span={.45} delay={.21}/>
            <Wire curve={bottom} tone="teal" active delay={.57}/>
            <Word x={(a+b)/2} y={m-22} tone="blue" size={12.5}>path</Word>
            <Word x={(b+c)/2} y={m-22} tone="source" size={12.5}>edge</Word>
          </g>:<>
            <Wire curve={top} active tone="blue"/>
            <Word x={b} y={m+15} tone="blue" size={13}>{witness.length===1?'node':'edge'}</Word>
          </>}
          {[x,y,z].map((name,k)=>!join&&k===1?null:
            <Move key={k} at={[[a,m],[b,m],[c,m]][k] as Point} origin={[k===1?a:b,m]}>
              <Hit label={['X','Y','Z'][k]+' = '+name+(join?'，追溯对应关系':'')}
                action={join?()=>go(k===0?x+y:k===1?y+z:pair):undefined}>
                <circle className="ptv-outline" r={20} fill={k===1?'var(--button)':paper} stroke={k===1?'var(--blue)':colors.gray} strokeWidth={1.2}/>
                <Word size={18} bold tone={k===1?'white':'ink'}>{name}</Word>
                <Word y={33} size={11} tone="sub">{'XYZ'[k]}</Word>
              </Hit>
            </Move>)}
          <Word x={b} y={h-13} size={14} tone="teal" bold>{round||index===1?'path':'edge'}({x},{z})</Word>
        </Board>
        <div><code>{[...witness].join(' → ')}</code>
          <span>{join?(values.mode==='半朴素'?'Δ ⋈ edge':'path ⋈ edge'):witness.length===1?'零步路径':'直接边'}</span>
        </div>
      </div>
    </div>
  </Lesson>
}


// 12.4 — The heap has separate ports for object identity and field contents.
type Fact=ModelFields['rounds'][number]['added'][number]
const factKey=(f:Pick<Fact,'dest'|'object'>)=>f.dest+'>'+f.object

function Fields({heap,names}:{heap:ModelFields;names:string[]}){
  const {w,index,previous,animated,jump,pause}=useScene()
  const {focus:hover,probe:look}=useProbe()
  const [picked,pick]=useState<{index:number;key:string}>()
  const {rounds,variables,sites,slots,lines}=heap
  const origins=useMemo(()=>rounds.flatMap((r,i)=>r.added.map(f=>({...f,born:i+1}))),[rounds])
  const probe=index>rounds.length,wide=w>=680
  const sourceWidth=wide?Math.min(232,Math.round(w*.276)):0
  const width=w-(wide?sourceWidth+15:0)
  const small=width<395
  const visible=origins.filter(f=>f.born<=index)
  const fresh=visible.filter(f=>f.born===index)
  const frameInputs=fresh[0]?.inputs.map(factKey)??[]
  const pinned=visible.find(f=>picked?.index===index&&picked.key===factKey(f))
  const byKey=new Map(visible.map(f=>[factKey(f),f]))
  const hovered=hover?visible.filter(f=>[factKey(f),'dest:'+f.dest,'object:'+f.object,'line:'+f.line].includes(hover)):[]
  const focus=hovered.find(f=>f===pinned)??hovered[0]??pinned??fresh[0]
  const roots=hovered.length?hovered:focus?[focus]:[]
  const conclusion=new Set(roots.map(factKey))
  const immediate=new Set(roots.flatMap(f=>f.inputs.map(factKey)))
  // Every justification is a previous-round fact. Walk this DAG to its allocation
  // sites, including both receiver and value premises for each field access.
  const history=new Set(immediate)
  for(const key of history)byKey.get(key)?.inputs.forEach(x=>history.add(factKey(x)))
  const inputs=visible.filter(f=>history.has(factKey(f)))
  const relevant=new Set([...roots,...inputs].map(f=>f.line))
  const tracing=!!hovered.length||!!pinned
  const facts=rounds[Math.min(index,rounds.length)-1]?.facts
  const pts=(name:string)=>facts?.get(name)??[]
  const shared=intersect(pts(names[0]),pts(names[1]))
  const fields=slots.filter(k=>k.includes('.'))
  const fieldNames=fields.filter(k=>k.startsWith(sites[0]+'.')).map(k=>k.split('.')[1])
  const cardH=48+fieldNames.length*27
  const cardW=small?112:Math.min(163,width*.325)
  const varW=small?64:Math.min(121,Math.max(94,width*.22))
  const gutter=fieldNames.length?(small?34:Math.min(76,width*.12)):12
  const h=Math.max(234,variables.length*41+12,sites.length*(cardH+15)+10,wide?lines.length*29+10:0)
  const xLeft=varW/2+7,xRight=width-gutter-cardW/2
  const yLeft=(name:string)=>midway(variables.indexOf(name),variables.length,h,6)
  const yRight=(name:string)=>midway(sites.indexOf(name),sites.length,h,4)
  const portY=(site:string)=>yRight(site)-cardH/2+24
  const slotY=(name:string)=>yRight(name[0])-cardH/2+59+fieldNames.indexOf(name.split('.')[1])*27
  const choose=(f:typeof origins[number],go=false)=>{
    const to=go?f.born:index
    if(go)jump(to)
    else pause()
    pick({index:to,key:factKey(f)})
  }
  const browse=(name:string)=>{
    const options=visible.filter(f=>f.dest===name)
    if(!options.length){
      const first=origins.find(f=>f.dest===name)
      if(first)choose(first,true)
      return
    }
    choose(options[(options.findIndex(f=>f===pinned)+1)%options.length])
  }
  function route(f:Fact):Curve{
    if(f.dest.includes('.')){
      const x=width-gutter+1,y=slotY(f.dest),v=portY(f.object)
      const lane=x+(gutter-5)*(.73+.49*(1+sites.indexOf(f.object))/sites.length)
      return [x,y,lane,y,lane,v,x+1,v]
    }
    const k=variables.indexOf(f.dest)
    const target=portY(f.object)+(k-(variables.length-1)/2)*Math.min(5,29/variables.length)
    return connect([xLeft+varW/2+1,yLeft(f.dest)],[xRight-cardW/2-2,target])
  }
  const emphasis=(f:typeof origins[number])=>conclusion.has(factKey(f))?5:immediate.has(factKey(f))?4:
    history.has(factKey(f))?3:probe&&names.includes(f.dest)||f.born===index?2:1
  const pointer=(f:typeof origins[number])=>{
    const rank=emphasis(f),key=factKey(f),antecedent=rank===4||rank===3
    const overlap=probe&&names.includes(f.dest)&&shared.includes(f.object)
    const tone:Color=rank===5?'blue':antecedent?'source':overlap?'teal':rank===2?'blue':'gray'
    const opacity=rank===3?.67:rank>2?1:tracing?.18:rank===2?1:probe?.23:visible.length>10?.41:.84
    return <Wire key={key} curve={route(f)} active={rank>=4} tone={tone}
      weight={rank===5?2.55:rank===4||rank===2?2:1.3} opacity={opacity}
      delay={frameInputs.includes(key)?0:frameInputs.length?.38:0} span={frameInputs.includes(key)?.44:.64}
      signal={(frameInputs.includes(key)||f.born===index||probe&&names.includes(f.dest))&&previous<=index}
      label={f.dest+' → '+f.object+'，查看第 '+(f.line+1)+' 条语句的推导'} action={()=>choose(f)} probe={look(key)}/>
  }
  const statement=(line:number)=>{
    const origin=origins.find(f=>f.line===line)
    const current=focus?.line===line
    const inspect=look('line:'+line)
    return <button type="button" className="ptv-stmt" aria-pressed={current} key={line}
      data-new={fresh.some(f=>f.line===line)||undefined} disabled={!origin} data-origin={relevant.has(line)||undefined}
      title={origin?'追踪第 '+origin.born+' 轮产生的指向事实':'该语句没有单独引入新事实'}
      onMouseEnter={()=>inspect(true)} onMouseLeave={()=>inspect(false)}
      onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))inspect(true)}} onBlur={()=>inspect(false)}
      onClick={()=>origin&&choose(origin,true)}>
      <span>{String(line+1).padStart(2,'0')}</span>
      <code>{lines[line].split(/(\bnew\b|=|\.[a-z]+)/g).map((token,k)=>
        k%2?<i key={k}>{token}</i>:token)}</code>
    </button>
  }
  const footer=focus?<div className="ptv-proof">
    <button type="button" title="定位到首次推导出这条边的步骤" onClick={()=>choose(focus,true)}>
      第 {focus.born} 轮 · L{focus.line+1}<ArrowUpRight size={13}/>
    </button>
    {!wide&&<code>{lines[focus.line]}</code>}
    {focus.inputs.map((p,i)=>{
      const f=origins.find(f=>factKey(f)===factKey(p))
      return <span key={i}>{i>0&&<i aria-hidden>∧</i>}<button className="ptv-premise" type="button" title="回溯此前提" onClick={()=>f&&choose(f,true)}>
        {p.dest} → {p.object}
      </button></span>
    })}
    {!focus.inputs.length&&<span>分配对象 {focus.object}</span>}
    <span aria-hidden>⇒</span><strong>{focus.dest} → {focus.object}</strong>
  </div>:probe?<><strong>pts({names[0]}) ∩ pts({names[1]}) = {set(shared)}</strong>
    <span>{shared.length?'双框标出共同候选':'没有共同候选'}</span></>:
    <span>初始指向集合为空。选择{wide?'语句或变量':'变量'}可追踪第一条指向边。</span>
  return <Lesson title={<><Legend tone="blue">{!index||probe?'查询 '+names.join('、'):'新增 '+fresh.length+' 条'}</Legend>
    {probe?<Legend tone="teal">共同候选</Legend>:!!index&&<Legend tone="source">推导前提</Legend>}
    <span>{visible.length} 条指向事实</span></>} foot={footer}>
    <div className="ptv-heap" style={wide?{gridTemplateColumns:sourceWidth+'px minmax(0,1fr)'}:undefined}>
      {wide&&<div className="ptv-code">
        <span className="sr-only">指针语句</span>
        {lines.map((_,i)=>statement(i))}
      </div>}
      <Board width={width} height={h} label="变量指向堆对象，右侧弧线表示对象的字段引用">
        {[...visible].sort((a,b)=>emphasis(a)-emphasis(b)).map(pointer)}
        {animated&&previous>index&&origins.filter(f=>f.born>index&&f.born<=previous).map(f=>
          <Wire key={factKey(f)} curve={route(f)} tone="source" signal retract/>)}
        {!visible.length&&<g transform={'translate('+((varW+7+xRight-cardW/2)/2)+' '+h/2+')'}>
          <Word size={small?16:21} tone="sub">∅</Word>
          {!small&&<Word y={24} tone="sub" size={12} ui>尚未连边</Word>}
        </g>}
        {variables.map(v=>{
          const query=names.includes(v),hot=roots.some(f=>f.dest===v)||probe&&query&&!tracing
          const cause=inputs.some(f=>f.dest===v)
          const tone:Color=hot?'blue':cause?'source':'gray'
          const text=pts(v)
          return <Move key={v} at={[xLeft,yLeft(v)]}>
            <Hit label={v+' 指向 '+set(text)+'，选择以追踪来源'} action={origins.some(f=>f.dest===v)?()=>browse(v):undefined}
              probe={look('dest:'+v)}>
              <rect x={-varW/2} y={-17} width={varW} height={34} fill="none" pointerEvents="all"/>
              <path d={'M'+(-varW/2)+' 15h'+varW} stroke="var(--ptv-faint)"/>
              <path className="ptv-underline" d={'M'+(4-varW/2)+' 15h15'} stroke={hot||query?colors.blue:colors.source}
                strokeWidth={1.7} opacity={hot||query||cause?1:0}/>
              <Word x={10-varW/2} size={17} bold tone={hot||!index&&query?'blue':'ink'}>{v}</Word>
              <Word x={varW/2-11} align="end" size={small?12:13} tone={hot?'blue':text.length?'ink':'sub'}>
                {small||text.length===4&&varW<107?text.join('')||'∅':set(text)}
              </Word>
              <circle cx={varW/2} r={3.2} stroke={paper} strokeWidth={1.1} fill={colors[tone]}/>
            </Hit>
          </Move>
        })}
        {sites.map(site=>{
          const born=origins.find(f=>!f.inputs.length&&f.object===site)
          const allocated=!!born&&born.born<=index
          const common=probe&&shared.includes(site),hot=roots.some(f=>f.object===site)||!tracing&&fresh.some(f=>f.object===site)
          const tone:Color=common?'teal':hot?'blue':inputs.some(f=>f.object===site)?'source':'gray'
          const left=-cardW/2,top=-cardH/2
          return <Move key={site} at={[xRight,yRight(site)]}>
            <Hit label={'分配点 '+site+'，回到分配语句'} action={born?()=>choose(born,true):undefined} probe={look('object:'+site)}>
              <rect x={left} y={top} width={cardW} height={cardH} fill="none" pointerEvents="all"/>
              {common?<g>
                {[0,3].map(offset=><rect key={offset} x={left+offset} y={top+offset} width={cardW-offset*2}
                  height={cardH-offset*2} stroke={colors.teal} strokeWidth={1.1} fill="none"/>)}
              </g>:<path className="ptv-underline" d={'M'+(left+8)+' '+(top+4)+'h-8v'+(cardH-8)+'h8'}
                strokeWidth={hot?1.9:1.2} fill="none" stroke={colors[tone]}/>}
              <Word x={left+13} y={top+23} size={13} tone="sub" align="start">new</Word>
              <Word x={left+49} y={top+23} size={18} tone={hot||common?tone:allocated?'ink':'sub'} bold>{site}</Word>
              {born&&<Word x={cardW/2-10} y={top+23} align="end" size={12} tone="sub">L{born.line+1}</Word>}
            </Hit>
            {fieldNames.map(name=>{
              const slot=site+'.'+name,objects=pts(slot)
              const active=roots.some(f=>f.dest===slot),needed=inputs.some(x=>x.dest===slot)
              const color:Color=active?'blue':needed?'source':'gray'
              return <g key={name} transform={'translate(0 '+(slotY(slot)-yRight(site))+')'}>
                <Hit label={slot+' 指向 '+set(objects)+'，追踪字段写入'} probe={look('dest:'+slot)}
                  action={origins.some(f=>f.dest===slot)?()=>browse(slot):undefined}>
                  <rect x={left+5} y={-13} width={cardW-10} height={26}
                    fill={active||needed?colors[color]:'none'} pointerEvents="all" opacity={active||needed?.075:1}/>
                  <path className="ptv-underline" d={'M'+(left+8)+' -13h'+(cardW-16)} stroke="var(--ptv-faint)"/>
                  <Word x={left+12} align="start" size={small?12:13} tone={active?'blue':needed?'ink':'sub'}>.{name}</Word>
                  <Word x={cardW/2-10} align="end" size={small?12:13}
                    tone={active?'blue':objects.length?'ink':'sub'} bold={active||needed}>{objects.join('')||'∅'}</Word>
                  <circle cx={cardW/2} r={3} opacity={objects.length?1:.45} fill={colors[color]}/>
                </Hit>
              </g>
            })}
          </Move>
        })}
      </Board>
    </div>
  </Lesson>
}


// 12.5 — Each type can add a receiver to a method that is already reachable.
function Dispatch({graph}:{graph:ModelDispatch}){
  const {w,index,frames,jump,previous}=useScene()
  const {routes,seed,rounds,known:all,methods}=graph
  const {focus,probe}=useProbe()
  const summary=index===frames.length-1,resolve=index>=2&&!summary
  const returning=resolve&&index%2===1
  const r=summary?rounds.at(-1):rounds[Math.floor((index-2)/2)]
  const known=summary?all:!r?seed:returning?union(r.known,r.added):r.known
  const runs=methods.filter(m=>m.endsWith('.run'))
  const small=w<434,mid=w/2,h=258,cell=Math.min(155,Math.max(80,w*.285))
  const radius=small?18:24,x0=cell/2+5,x1=w-x0
  const shared=(m:string)=>routes.filter(route=>route.run===m).length>1
  const trunk=x0+cell/2+Math.min(47,(mid-radius-x0-cell/2)*.44)
  const at=(i:number,count=3)=>midway(i,count,h-24,5)+24
  const origin=(t:string)=>seed.includes(t)?0:rounds.findIndex(s=>s.added.includes(t))*2+3
  const methodStep=(m:string)=>rounds.findIndex(s=>s.fresh.includes(m))*2+2
  const edges=r?[...r.receivers.values()].filter(a=>a.length).length+1:1
  const fmt=(items:string[])=>items.map(x=>'h'+x).join(',')||'∅'
  const target=focus&&r?.receivers.get(focus)
  const receivers=target&&target.length?target:focus&&known.includes(focus)?[focus]:[]
  const inspect=receivers.length>0
  const highlights=(type:string,m:string)=>receivers.includes(type)&&(!target||m===focus)
  const footer=target&&target.length?<><strong>{focus} · this = {'{'+fmt(target)+'}'}</strong>
    <span>{target.length} 个接收者，1 条调用边</span></>:
    summary?<span>同一目标只计一次，this 合并所有接收者。</span>:
    !r?<><Legend tone="blue">已知接收者</Legend><span>{index?'每行沿接收对象查找实现和返回值':'c₂ 和 c₃ 共用 x'}</span></>:
    returning?<><Legend tone="source">沿 next 返回</Legend><span>新增 {fmt(r.added)}</span>
      <strong>pts(x) = {'{'+fmt(known)+'}'}</strong></>:
      <><Legend tone="blue">传递接收者 {fmt(r.delta)}</Legend><span>新增 {r.fresh.length} 条调用边</span></>
  const active=(type:string)=>!summary&&!!r?.delta.includes(type)
  return <Lesson title={<><button type="button" className="ptv-link" title="回到工厂调用" onClick={()=>jump(0)}>
    c₁ · F.make() <ArrowRight size={14}/> {fmt(seed)}</button>
    <span>{edges} 条调用边</span></>} foot={footer}>
    <Board height={h} label="中间是 x 的接收对象，向两边分派到 run 和 next，虚线把 next 结果带回 x">
      <Word x={x0} y={12} size={small?11:13.5} tone="sub" bold>c₂ · x.run()</Word>
      <Word x={mid} y={12} size={small?11.5:13.5} tone="blue" bold>pts(x)</Word>
      <Word x={x1} y={12} size={small?10.8:13.5} tone="sub" bold>c₃ · x.next()</Word>
      {[x0,mid,x1].map(x=><path key={x} d={'M'+(x-11)+' 27h22'} stroke="var(--ptv-rule)"/>)}
      {routes.flatMap(({type,run,next},i)=>[run,next].map((m,j)=>{
        const resolved=r?.receivers.get(m)?.includes(type)
        const past=rounds[Math.floor((previous-2)/2)]?.receivers.get(m)?.includes(type)
        if(!resolved&&!past)return null
        const y=at(i),v=j?y:at(runs.indexOf(run),runs.length)
        const merged=shared(m)
        const curve=connect([mid+(j?1:-1)*(radius+1),y],[j?x1-cell/2-1:merged?trunk:x0+cell/2+1,v])
        const hot=inspect?highlights(type,m):!returning&&active(type)
        return <Wire key={m+type} curve={curve} active={hot} tone={hot?'blue':'gray'}
          signal={!returning&&active(type)||!resolved} retract={!resolved} opacity={inspect&&!hot?.26:returning?.51:.95} value={small?undefined:'h'+type}
          arrow={!merged} span={merged?.49:.68}/>
      }))}
      {runs.map((m,i)=>{
        if(!shared(m)||!r?.receivers.get(m)?.length)return null
        const y=at(i,runs.length),fresh=!returning&&!summary&&r.fresh.includes(m)
        const receiving=inspect?receivers.some(t=>highlights(t,m)&&r.receivers.get(m)?.includes(t)):
          !returning&&!summary&&r.updated.includes(m)
        return <g key={m+'-target'}>
          <title>{'c₂ → '+m+' 共用一条调用边'}</title>
          <Wire curve={connect([trunk,y],[x0+cell/2+1,y])} active={inspect?receiving:fresh} signal={!returning&&!summary&&r.updated.includes(m)}
            tone={receiving?'blue':'source'} opacity={inspect&&!receiving?.26:1} delay={.47} span={.26}/>
          <circle cx={trunk} cy={y} r={3.7} stroke={paper} strokeWidth={1.3}
            fill={receiving?colors.blue:colors.source}/>
        </g>
      })}
      {(returning||inspect)&&routes.map(({type,returns,next},i)=>{
        const observed=r?.receivers.get(next)?.includes(type)&&known.includes(returns)
        const travelling=returning&&active(type)
        if(returns==='-'||!travelling&&!(inspect&&highlights(type,next)&&observed))return null
        const y=at(i),v=at(routes.findIndex(d=>d.type===returns))
        const left=mid+radius+1,right=x1-cell/2-1
        const curve:Curve=y===v?[right,y+7,right-6,y+29,left+6,y+29,left,y+7]:
          [right,y+Math.sign(v-y)*9,(right+left)/2,y,(right+left)/2,v,left,v-Math.sign(v-y)*8]
        return <Wire key={type} curve={curve} dashed tone="source" signal={travelling} opacity={inspect&&!highlights(type,next)?.2:1} active value={'h'+returns}/>
      })}
      {routes.map(({type},i)=>{
        const found=known.includes(type),fresh=origin(type)===index&&found,hot=inspect?receivers.includes(type):fresh||active(type)
        return <Move key={type} at={[mid,at(i)]}>
          <Hit label={'h'+type+(all.includes(type)?'，定位它首次进入 pts(x) 的步骤':' 未被发现')}
            action={all.includes(type)?()=>jump(origin(type)):undefined} probe={found?probe(type):undefined}>
            <circle className="ptv-outline" r={radius} stroke={hot?'var(--button)':found?colors.source:colors.gray} strokeWidth={1.25}
              strokeDasharray={found?undefined:'3 4'} fill={hot?'var(--button)':paper}/>
            <Word size={small?13:16} tone={hot?'white':found?'ink':'sub'} bold>h{type}</Word>
          </Hit>
        </Move>
      })}
      {methods.map(m=>{
        const run=m.endsWith('.run')
        const route=routes.find(v=>v.next===m)
        const j=run?runs.indexOf(m):routes.indexOf(route!)
        const types=r?.receivers.get(m)??[]
        const hot=inspect?types.some(t=>highlights(t,m)):!!r?.updated.includes(m)&&!summary&&(!returning||!run)
        const result=route?.returns==='-'?'∅':'h'+route?.returns
        const note=run?(small?'':'this ')+fmt(types):
          index===0?'this ∅':(types.length?fmt(types):'∅')+' → '+result
        return <Move key={m} at={[run?x0:x1,at(j,run?runs.length:3)]}>
          <Hit label={m+' 的 this 为 '+fmt(types)+(run?'':'，返回 '+result)+'，定位首次解析'}
            action={methodStep(m)>0?()=>jump(methodStep(m)):undefined} probe={types.length?probe(m):undefined}>
            <LabelRule width={cell} height={51} tone={hot?'blue':'gray'} lit={hot} align={run?'end':'start'}/>
            <Word y={-13} size={small?14:16} tone={hot?'blue':types.length?'ink':'sub'} bold>{m}</Word>
            <Word y={13} size={small?12:13} tone={hot&&returning?'source':types.length?'ink':'sub'}>{note}</Word>
          </Hit>
        </Move>
      })}
    </Board>
  </Lesson>
}


// 12.6 — Arrange logical clones by their shortest distance from an entry.
// In a narrow column, direct id calls and recursive calls occupy separate rows.
function Contexts({flow,objects,recursive}:{flow:ModelContext;objects:string[];recursive:boolean}){
  const {index,previous,w,jump,animated}=useScene()
  const {snapshots,results}=flow
  const {focus,probe}=useProbe()
  const overview=index===0,back=previous>index,portrait=w<533,small=w<398
  const compact:ModelContext['states']=[
    {fn:'walk',context:'',edges:recursive?[0,1]:[1]}, {fn:'id',context:'',edges:[]}
  ]
  const states=overview?compact:flow.states
  const entries=overview?objects.map(()=>0):flow.entries
  // Hovering a clone reveals both its callers and its callees, including the
  // shared suffix of a recursive call string. An entry traces its own path.
  const inspecting=focus!==undefined
  const entryFocus=focus?.startsWith('entry/')?Number(focus.slice(6)):-1
  const root=entryFocus>=0?entries[entryFocus]:Number(focus)
  const ancestors=new Set<number>(),descendants=new Set<number>()
  if(inspecting&&states[root]){
    ancestors.add(root)
    descendants.add(root)
    for(const i of ancestors)states.forEach((node,j)=>{if(node.edges.includes(i))ancestors.add(j)})
    for(const i of descendants)states[i].edges.forEach(k=>descendants.add(k))
  }
  const distance=states.map((_,k)=>entries.includes(k)?0:Infinity)
  const agenda=[...new Set(entries)]
  for(const i of agenda)for(const k of states[i].edges)if(!Number.isFinite(distance[k])){
    distance[k]=distance[i]+1
    agenda.push(k)
  }
  const columns=range(1+Math.max(...distance)).map(d=>range(states.length).filter(i=>distance[i]===d))
  const sameLayer=states.some((s,i)=>s.edges.some(k=>i!==k&&distance[i]===distance[k]))
  const long=columns.length===3
  const n=objects.length
  const h=portrait?(long?418:267):Math.max(253,...columns.map(col=>col.length*59+9))
  const entryW=portrait?Math.min(93,w/n-12):Math.min(98,Math.max(67,w*.12))
  const nodeW=portrait?Math.min(100,w/n-16):Math.min(121,Math.max(88,w/(columns.length+1)*.68))
  const nodeH=46
  const origin=(i:number):Point=>portrait?[midway(i,n,w),26]:[entryW/2+6,midway(i,n,h,5)]
  const end=w-nodeW/2-(sameLayer?58:10)
  const xy:Point[]=states.map((state,i)=>{
    const d=distance[i],col=columns[d]
    const sorted=long&&d===1?[...col].sort((a,b)=>{
      const lane=(k:number)=>2*entries.findIndex(e=>states[e].edges.includes(k))+Number(states[k].fn==='walk')
      return lane(a)-lane(b)
    }):[...col].sort((a,b)=>Number(states[a].fn==='walk')-Number(states[b].fn==='walk'))
    if(!portrait){
      const x=origin(0)[0]+(end-origin(0)[0])*(d+1)/columns.length
      return [x,midway(sorted.indexOf(i),col.length,h,5)]
    }
    if(!d)return [midway(col.indexOf(i),col.length,w),110]
    if(long&&d===1){
      const lane=entries.findIndex(e=>states[e].edges.includes(i))
      return [midway(lane,n,w),state.fn==='id'?195:279]
    }
    return [midway(sorted.indexOf(i),col.length,w),long?368:213]
  })
  const sideLoop=(i:number)=>portrait&&entries.filter(k=>k===i).length>1&&xy[i][0]+nodeW/2+34<w
  function edge(i:number,j:number):Curve{
    const [x,y]=xy[i],[u,v]=xy[j],right=x+nodeW/2
    if(i===j){
      // Keep the recursive edge clear of the entry arrows that converge above walk.
      if(sideLoop(i))return [right+1,y-15,right+35,y-15,right+35,y+15,right+1,y+15]
      const sign=y>h*.68?1:-1
      if(portrait&&sign<0){
        const t=y-nodeH/2-1
        return [x+5,t,x+5,t-25,x+34,t-25,x+34,t]
      }
      const t=y+sign*(nodeH/2+1)
      return [x-18,t,x-30,t+sign*23,x+30,t+sign*23,x+18,t]
    }
    if(distance[i]===distance[j]){
      if(portrait)return connect([x-nodeW/2-1,y],[u+nodeW/2+1,v])
      return [right+1,y,right+65,y,right+65,v,right+2,v]
    }
    if(portrait){
      if(long&&distance[i]===0&&states[j].fn==='walk'){
        const side=x+(nodeW/2+6)
        return [x,y+24,side+(side-x)*.34,y+50,side+(side-x)*.34,v-50,u,v-24]
      }
      return connect([x,y+24],[u,v-24],true)
    }
    return connect([right+1,y],[u-nodeW/2-1,v])
  }
  const phase=index-2
  const stage=snapshots[Math.min(snapshots.length-1,phase)]
  const done=phase>=snapshots.length
  const events=(back?snapshots[previous-2]:snapshots[phase])?.transfers??[]
  const changed=(i:number,col:number)=>!done&&!!stage?.changes.some(([k,c])=>k===i&&col===c)
  const first=(i:number,col:number)=>2+snapshots.findIndex(s=>s.changes.some(([k,c])=>k===i&&col===c))
  const common=intersect(results[0],results[1])
  const name=(i:number)=>states[i].fn+(overview?'':states[i].context?'('+[...states[i].context].join(',')+')':'(ε)')
  const points=(xs?:string[])=>xs?.join(xs.length===3&&nodeW<87?'':',')||'∅'
  const label=(i:number)=>'abc'[i],output=(i:number)=>'pqt'[i]
  const foot=done?<><strong>pts(p) ∩ pts(q) = {set(common)}</strong>
    <span>{common.length?'存在共同候选':'返回集合互不相交'}</span></>:
    <><Legend tone="blue">形参</Legend><ArrowRight size={14}/><Legend tone="teal">返回</Legend>
      <span>{recursive?'r 调用 walk，s 调用 id':'s 调用 id'}</span></>
  return <Lesson title={<><b>{overview?'调用图':states.length+' 个过程实例'}</b>
    <span>{overview?'实参沿调用边传递':!stage?'ε 表示空调用串':done?'返回到入口':'本轮更新 '+stage.changes.length+' 个集合'}</span></>} foot={foot}>
    <Board height={h} label="上下文敏感的指向传播，点选过程定位形参或返回集合首次变化的步骤">
      {states.flatMap((s,i)=>s.edges.map(j=>{
        const call=events.find(t=>!t.returning&&t.from===i&&t.to===j)
        const ret=i!==j?events.find(t=>t.returning&&t.from===j&&t.to===i):undefined
        const path=edge(i,j)
        const rec=states[j].fn==='walk'
        const related=ancestors.has(j)||descendants.has(i)
        const tone=inspecting?related?'blue':'gray':ret?'teal':call?'blue':rec?'source':'gray'
        const send=(returning:boolean)=>returning!==back?reverse(path):path
        const at=along(path,.5)
        return <g key={i+'-'+j}>
          <title>{name(i)+' → '+name(j)+' · '+(rec?'r':'s')}</title>
          <Wire curve={path} tone={tone} active={inspecting?related:!!(ret||call)} signal={false} dashed={rec}
            opacity={inspecting?related?1:.24:ret||call||overview?.97:rec?.68:.92}/>
          {overview&&i!==j&&<Word x={at[0]+(portrait?12:0)} y={at[1]+(portrait?0:-13)} bold>s</Word>}
          {i===j&&<Word x={sideLoop(i)?xy[i][0]+nodeW/2+13:at[0]} y={sideLoop(i)?xy[i][1]:at[1]+(at[1]>xy[i][1]?-9:8)} tone="source" size={11}>r</Word>}
          {call&&<Signal curve={send(false)} value={points(call.objects)} tone="blue"/>}
          {ret&&<Signal curve={send(true)} value={points(ret.objects)} tone="teal" delay={call?.26:0}/>}
        </g>
      }))}
      {entries.map((k,i)=>{
        const [x,y]=origin(i),[u,v]=xy[k]
        const path=portrait?connect([x,y+23],[u,v-24],true):connect([x+entryW/2+1,y],[u-nodeW/2-1,v])
        const onEntry=phase===0,hot=inspecting?(entryFocus>=0?entryFocus===i:ancestors.has(k)):done||onEntry
        const arrow=done?reverse(path):path
        return <g key={i}>
          <Wire curve={arrow} tone={hot?done&&!inspecting?'teal':'blue':'gray'} active={hot}
            signal={false} opacity={inspecting&&!hot?.23:1}/>
          {(done||onEntry)&&<Signal curve={arrow} tone={done?'teal':'blue'} value={done?points(results[i]):objects[i]}/>}
          <Move at={[x,y]}>
            <Hit label={label(i)+' 调用 walk('+objects[i]+')，'+output(i)+' 接收结果，定位入口'} action={()=>jump(2)}
              probe={probe('entry/'+i)}>
              <LabelRule width={entryW} height={42} tone={done?'teal':'blue'} lit={hot}/>
              <Word y={-12} tone={inspecting&&!hot?'sub':'ink'} size={14} bold>{label(i)} · {objects[i]}</Word>
              <Word y={12} tone={done?'teal':'sub'} size={12}>
                {output(i)}{entryW<81?'=':' = '}{done?points(results[i]):'?'}
              </Word>
            </Hit>
          </Move>
        </g>
      })}
      {states.map((state,i)=>{
        const [x,y]=xy[i]
        const hotIn=changed(i,2),hotOut=changed(i,3)
        const inputs=stage?.params[i],outputs=stage?.returns[i]
        const turn=events.find(t=>t.from===i&&t.to===i&&t.returning)
        const offset=nodeW*.256
        const origin:Point=portrait?[w/2,state.fn==='walk'?110:213]:[state.fn==='walk'?w*.53:w*.9,h/2]
        const at=overview?1:phase<first(i,2)-2?first(i,2):index<first(i,3)?first(i,3):first(i,2)
        const linked=ancestors.has(i)||descendants.has(i)
        const incoming=states.filter((s,k)=>i!==k&&s.edges.includes(i)).length+entries.filter(k=>k===i).length
        const description=overview?'展开上下文':name(i)+' 的形参 '+set(inputs??[])+'，返回 '+set(outputs??[])+'，定位到第 '+(at+1)+' 步'
        return <Move key={overview?state.fn:state.fn+state.context} at={[x,y]} origin={previous===0?origin:undefined}>
          <Hit label={description} action={()=>jump(at)} probe={probe(String(i))}>
            <LabelRule width={nodeW} height={nodeH} tone={hotOut&&!inspecting?'teal':'blue'}
              lit={inspecting?linked:hotIn||hotOut}/>
            {incoming>1&&<circle cx={portrait?0:-nodeW/2} cy={portrait?-nodeH/2-3:0} r={3.2}
              fill={paper} stroke={inspecting&&linked||hotIn?colors.blue:colors.source} strokeWidth={1.45}/>}
            <Word y={-12} size={small?12:14} bold tone={inspecting?i===root?'blue':linked?'ink':'sub':'ink'}>{name(i)}</Word>
            {overview?<Word y={12} size={12} tone="sub" ui>{state.fn==='id'?'返回 v':'参数 v'}</Word>:<>
              {[false,true].map((ret,k)=>{
                const hot=ret?hotOut:hotIn,x=ret?offset:-offset,values=ret?outputs:inputs
                return <g key={k}>
                  <Word x={x} y={12} size={small?12:13} tone={values?.length?hot||linked?ret?'teal':'blue':'ink':'sub'} bold={hot}>
                    {points(values)}
                  </Word>
                </g>
              })}
              <Word y={12} size={12} tone="sub">→</Word>
            </>}
          </Hit>
          {turn&&animated&&<Signal tone="teal" curve={connect([-offset,12],[offset,12])} span={.46}/>}
        </Move>
      })}
    </Board>
  </Lesson>
}


// 12.7 — The upper tree, the reduced DAG and the projection share node keys.
type DecisionNode=ReturnType<ModelBdd['diagram']>['nodes'] extends Map<string,infer T>?T:never
const reference=(id:number)=>id<2?String(id):'#'+id
function decisionLayout(bdd:ModelBdd,index:number,last:number,w:number,h:number){
  const tree=bdd.diagram(Math.max(0,3-index),index===last)
  const nodes=[...tree.nodes.values()]
  const levels=[...new Set(nodes.map(n=>n.level))].sort((a,b)=>a-b)
  const small=w<420
  const radius=small?17:22
  const tail=!index?(small?62:Math.min(151,w*.245)):2*radius+5
  const left=radius+8,right=w-tail/2-7
  const position=new Map<string,Point>()
  nodes.forEach(n=>{
    const col=levels.indexOf(n.level)
    const tier=nodes.filter(t=>t.level===n.level)
    if(index&&n.level===3)tier.sort((a,b)=>a.result-b.result)
    const x=levels.length===1?w/2:col===levels.length-1?right:
      left+(right-left-(tail/2-radius))*(col/(levels.length-1))
    const y=midway(tier.indexOf(n),tier.length,h,tier.length>4?4:15)
    position.set(n.key,[x,y])
  })
  const edge=(n:DecisionNode,k:number):Curve=>{
    const [x,y]=position.get(n.key)!,child=tree.nodes.get(n.children![k])!
    const [u,v]=position.get(child.key)!
    const a=x+radius*.91,b=u-(child.level===3?tail/2:radius)-1
    const twin=n.children![0]===n.children![1]
    const sign=k?1:-1
    const start=y+sign*radius*.41,stop=v+(twin?sign*radius*.4:Math.sign(y-v)*Math.min(8,Math.abs(y-v)*.15))
    if(levels.indexOf(child.level)-levels.indexOf(n.level)>1){
      // Route long shortcuts outside the intervening decision level.
      const outside=(y+v>h?h+7:-7)+(twin?sign*8:0)
      return [a,start,a+(b-a)*.28,outside,a+(b-a)*.72,outside,b,stop]
    }
    if(twin)return [a,start,a+(b-a)*.33,start+sign*12,b-(b-a)*.33,stop+sign*12,b,stop]
    return connect([a,start],[b,stop])
  }
  return {nodes,position,edge,radius,tail,entry:tree.entry}
}

function Decisions({bdd,q,query}:{bdd:ModelBdd;q:number;query:string}){
  const {index,previous,frames,w,animated,duration,jump,pause}=useScene()
  const {focus,probe}=useProbe()
  const [selected,select]=useState<{step:number;prefix:string}>()
  const {root,lookup,order,bits,layers}=bdd
  const {path,result}=lookup(root,q)
  const last=frames.length-1
  const projected=index===last,searching=index>=4&&!projected
  const current=searching?Math.min(index-4,path.length):-1
  const checking=searching&&index>4&&index<=4+path.length
  const layer=layers[index-1]
  const picked=selected?.step===index?selected.prefix:undefined
  const selectedRef=layer?.rows.find(row=>row[0]===picked)?.[4]
  const small=w<420,h=small?260:274
  const layout=decisionLayout(bdd,index,last,w,h)
  const old=decisionLayout(bdd,previous,last,w,h)
  const {nodes,position,edge,entry,radius,tail}=layout
  const count=nodes.filter(n=>n.level<3).length
  const active=current>0?reference(path[current-1].to):entry
  const code=bits(q)
  // A shared subgraph can have more than one incoming branch. Trace all of
  // them up to the root instead of highlighting just the first witness.
  const inspected=focus??selectedRef
  const incoming=new Set(inspected?[inspected]:[])
  for(const key of incoming)for(const n of nodes)if(n.children?.includes(key))incoming.add(n.key)
  const branchCount=nodes.reduce((total,n)=>total+(n.children?.filter(c=>c===inspected).length??0),0)
  const preview=nodes.find(n=>n.key===inspected)
  const info=preview?.tuple?preview:nodes.find(n=>n.prefix===picked)
  const birth=(n:DecisionNode)=>n.tuple?0:n.level===3?1:3-n.level
  const action=(n:DecisionNode)=>{
    if(n.tuple){pause();select({step:index,prefix:n.prefix!});return}
    if(searching){
      const check=path.findIndex(p=>reference(p.from)===n.key)
      if(check>=0){jump(5+check);return}
      if(n.level===3&&n.result===result){jump(last-1);return}
    }
    if(projected){jump(last-1);return}
    jump(birth(n))
  }
  const identify=(n:DecisionNode)=>{
    if(n.tuple)return n.tuple+' 编码 '+n.prefix+'，取值 '+n.result
    if(n.level===3)return '终点 '+n.label
    return (n.prefix===undefined?n.key:'前缀 '+(n.prefix||'ε'))+'，判断 '+n.label+'，选择可定位相应步骤'
  }
  const target=(n:DecisionNode)=>{
    const id=projected?(bdd.quantified.get(n.result)??n.result):n.result
    return position.get(reference(id))??position.get(entry)!
  }
  const rightBranch=(s:DecisionNode,choice:number)=>searching?
    path.findIndex(p=>reference(p.from)===s.key&&p.choice===choice):
    index===0&&(picked??code).startsWith((s.prefix??'')+choice)?0:-1
  const foot=layer?<div className="ptv-rewrites">
    {layer.rows.map(([prefix,low,high,action,result])=><button key={prefix} type="button" aria-pressed={prefix===picked}
      data-shared={inspected===result||undefined}
      onMouseEnter={()=>probe(result)(true)} onMouseLeave={()=>probe(result)(false)}
      onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))probe(result)(true)}} onBlur={()=>probe(result)(false)}
      title={'前缀 '+prefix+' 的 0 分支为 '+low+'，1 分支为 '+high+'，选择后突出显示结果'}
      onClick={()=>{pause();select({step:index,prefix})}}>
      <code>{prefix} · {low} / {high}</code><span>{action}</span><b>{result}</b>
    </button>)}
  </div>:!index?<><code>{info?.tuple??query} → {info?.prefix??code}</code><span>每个叶子对应一个元组，取 1 表示存在。</span></>:
    projected?<><strong>∃h pts(v,h)</strong><span>{'footer' in frames[last].fig?frames[last].fig.footer?.split('·').at(-1):''}</span></>:
    <><span className="ptv-bit-line"><i/>0</span><span className="ptv-bit-line ptv-one"><i/>1</span>
      <strong>{current===0?'从根开始':path.slice(0,current).map(s=>s.name+'='+s.choice).join(' → ')}</strong>
      {current===path.length&&<span>{query} 的取值为 {result}</span>}</>
  return <Lesson title={<><code>{projected?'∃h':query}</code>
    <div className="ptv-order">
      {order.map((bit,k)=>{
        const at=path.findIndex(s=>s.name===bit)
        const hot=checking&&at===current-1||layer?.level===k
        const skipped=projected&&bit==='h'||searching&&at<0
        return <button type="button" key={bit} data-hot={hot||undefined} data-omit={skipped||undefined}
          title={at>=0?'定位到检查 '+bit+' 的步骤':'定位到约简 '+bit+' 的步骤'}
          onClick={()=>jump(at>=0?at+5:3-k)}>{bit}<b>{projected?'':code[k]}</b></button>
      })}
    </div>
    <span>{preview&&!preview.tuple&&preview.prefix===undefined?preview.key+' · '+branchCount+' 条入边':count+' 个判断结点'}</span></>} foot={foot}>
    <Board height={h} label="二分决策图，虚线取 0，实线取 1。选择位、结点或元组可追踪约简及查询。">
      {nodes.length===1&&<g transform={'translate('+w/2+' '+h/2+')'}>
        <Word y={-56} size={15} tone="sub">{projected?'∃h pts(v,h)':'pts(v,h)'}</Word>
        <Word y={56} size={14} bold tone="ink" ui>{entry==='1'?'恒真':'恒假'} · 无需读位</Word>
      </g>}
      {nodes.flatMap(n=>n.children?.map((to,k)=>{
        const check=rightBranch(n,k),marked=check>=0&&(index===0||check<current)
        const recent=animated&&checking&&check===current-1
        const rewired=!!layer&&old.nodes.find(o=>o.key===n.key)?.children?.[k]!==to
        const curve=edge(n,k)
        const hot=inspected?incoming.has(to)||n.key===inspected:marked||rewired
        return <Wire key={n.key+'-'+k} curve={curve} active={hot} signal={recent||rewired}
          value={recent?String(k):undefined} delay={rewired?.34:0} dashed={!k}
          tone={hot?'blue':'gray'} opacity={inspected&&!hot?.36:searching&&!hot?.74:1}/>
      })??[])}
      {animated&&old.nodes.filter(n=>!position.has(n.key)).map(n=>{
        const from=old.position.get(n.key)!,to=target(n)
        return <motion.g key={n.key+'-collapse-'+index} pointerEvents="none"
          initial={{x:from[0],y:from[1],opacity:.94}}
          animate={{x:to[0],y:to[1],opacity:[.94,.76,0]}}
          transition={{ease,duration:.63*duration}}>
          <circle r={radius*.77} fill={paper} stroke={colors.source}/>
          <Word tone="source" bold size={12}>{n.label}</Word>
        </motion.g>
      })}
      {nodes.map(n=>{
        const terminal=n.level===3,leaf=!!n.tuple
        const chosen=leaf&&(focus?n.key===focus:n.prefix===(picked??code))
        const visited=searching&&path.slice(0,current).some(p=>reference(p.from)===n.key)
        const hot=inspected?inspected===n.key:layer?n.level===layer.level&&n.prefix===undefined:
          projected?n.key===entry:searching?active===n.key:chosen
        const color:Color=hot||incoming.has(n.key)?'blue':visited?'source':'gray'
        const fill=hot?'var(--button)':paper
        const origin=old.position.get(reference(n.result))??old.position.get(old.entry)
        const subtitle=n.prefix===undefined?n.key:n.prefix||'ε'
        return <Move key={n.key} at={position.get(n.key)!} origin={origin}>
          <Hit label={identify(n)} action={()=>action(n)} selected={leaf?chosen:undefined} probe={probe(n.key)}>
            {leaf?<g>
              <rect x={-tail/2} y={-14} width={tail} height={28} fill={chosen?'var(--blue-pale)':'none'} pointerEvents="all"/>
              <path className="ptv-underline" d={'M'+(-tail/2)+' 14h'+tail}
                stroke={chosen?colors.blue:'var(--ptv-faint)'} strokeWidth={chosen?1.7:1}/>
              <Word x={9-tail/2} align="start" size={small?12:14} bold tone={chosen?'blue':'ink'}>{n.tuple}</Word>
              {!small&&<Word size={13} tone={chosen?'blue':'sub'}>{n.prefix}</Word>}
              <Word x={tail/2-12} tone={chosen?'blue':n.result?'ink':'sub'} bold>{n.label}</Word>
            </g>:terminal?<g>
              <rect className="ptv-outline" x={-tail/2} y={-radius} width={tail} height={radius*2} rx={3}
                fill={fill} stroke={hot?'var(--button)':colors[color]} strokeWidth={1.2}/>
              <rect x={3-tail/2} y={3-radius} width={tail-6} height={radius*2-6} rx={1}
                fill="none" stroke={hot?'white':colors[color]} opacity=".73"/>
              <Word bold size={17} tone={hot?'white':'ink'}>{n.label}</Word>
            </g>:<>
              <circle r={radius} className="ptv-outline" fill={fill} stroke={hot?'var(--button)':colors[color]}
                strokeWidth={visited||hot?1.55:1.15}/>
              <Word bold tone={hot?'white':'ink'} y={-6} size={small?13:15}>{n.label}</Word>
              <Word tone={hot?'white':'sub'} y={8} size={12}>{subtitle}</Word>
            </>}
          </Hit>
        </Move>
      })}
    </Board>
  </Lesson>
}
