import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, ArrowRightToLine, Check, ChevronDown, X } from 'lucide-react'
import type { Figure } from '@/lab/model'
import type { ProcessorState, AllocationState } from '@/lab/middle/registers'
import type { AddressState, CostRow } from '@/lab/middle/selection'
import type { VisualProps } from './types'
import './Registers.css'

type Graph=Extract<Figure,{kind:'graph'}>
type Table=Extract<Figure,{kind:'table'}>
type Trace=Extract<Figure,{kind:'trace'}>
type Details={
  processor?:ProcessorState; allocation?:AllocationState; address?:AddressState
  ershov?:Record<string,number>; costs?:CostRow[]
}
type Stage=VisualProps&{width:number}
type Point=[number,number]
type Box={x:number;y:number;w:number;h:number}
type StepLink={line:string;index:number}
const info=(fig?:Figure)=>fig as (Figure&Details)|undefined
const span=({x,y,w,h}:Box):CSSProperties=>({top:y,left:x,width:w,height:h})
const range=(n:number)=>Array.from({length:n},(_,i)=>i)
const uniq=<T,>(items:T[])=>[...new Set(items)]
const colors=['var(--blue)','var(--green)','var(--purple)','var(--orange)']
const math:Record<string,string>={ADD:'+',SUB:'−',MUL:'×',DIV:'÷'}
const hue=(color:string)=>({'--rg-color':color}) as CSSProperties
const duration=(s:VisualProps,time:number)=>s.reduced?0:time/Math.max(.5,s.speed)
const curve=[.24,.72,.19,1] as const
const moving=(s:VisualProps)=>!s.reduced&&s.previous!==s.index

// Actual coordinate space for traces, stack moves and the narrow, folded bus.
function useStageWidth(){
  const ref=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(750)
  useLayoutEffect(()=>{
    const el=ref.current
    if(!el)return
    const measure=()=>{if(el.clientWidth)setWidth(el.clientWidth)}
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  return {ref,width}
}
function useFocusedCell(index:number){
  const [focus,setFocus]=useState({index,id:''})
  return [focus.index===index?focus.id:'',(id:string)=>setFocus(old=>old.index===index&&id===old.id?old:{index,id})] as const
}

function Inspector({children,clear,jump,action='查看步骤'}:{children:ReactNode;clear:()=>void;jump?:()=>void;action?:string}){
  return <div className="rg-inspect" role="status">
    <span>{children}</span>
    {jump&&<button type="button" onClick={jump} className="rg-go">{action} <ArrowRightToLine size={14}/></button>}
    <button type="button" className="rg-close" onClick={clear} title="关闭查看" aria-label="关闭查看"><X size={16}/></button>
  </div>
}

function Pulse({points,ink,s,time=.62,delay=0,label}:{points:Point[];ink:string;s:Stage;time?:number;delay?:number;label?:string}){
  if(!moving(s)||points.length<2)return null
  const path=[points[0]]
  for(const p of points.slice(1)){
    const a=path[path.length-1]
    if(Math.hypot(p[0]-a[0],p[1]-a[1])>1)path.push(p)
  }
  if(path.length<2)return null
  const distances=[0]
  for(let i=1;i<path.length;i++)distances.push(distances[i-1]+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1]))
  const times=distances.map(d=>d/distances[distances.length-1])
  const seconds=duration(s,time)
  return <motion.g aria-hidden initial={{x:path[0][0],y:path[0][1],opacity:0}}
    animate={{x:path.map(p=>p[0]),y:path.map(p=>p[1]),opacity:[0,1,1,0]}}
    transition={{duration:seconds,delay:duration(s,delay),times,ease:'linear',
      opacity:{duration:seconds,delay:duration(s,delay),times:[0,.08,.88,1]}}}>
    {label?<text textAnchor="middle" y={4.5} fontFamily="var(--mono)" fontWeight={650} fontSize={14}
      fill={ink} stroke="var(--rg-page)" strokeWidth={5} paintOrder="stroke">{label}</text>:
      <circle r="3.5" fill={ink} stroke="var(--rg-page)" strokeWidth="1"/>}
  </motion.g>
}

const instructionTone=(line:string)=>line.startsWith('LD ')||line.startsWith('PUSH ')?'var(--blue)':line.startsWith('ST ')?'var(--orange)':'var(--sub)'
const operandPattern=/^(?:tmp\d+|[RS]\d+|#-?\d+|[a-z]|\d+)$/
const cellId=(name:string)=>name.startsWith('#')?'#':name
function Assembly({line,focus,inspect}:{line:string;focus?:string;inspect?:(id:string)=>void}){
  const opcode=/^[A-Z]+\b/.exec(line)?.[0]
  const text=opcode?line.slice(opcode.length).trimStart():line
  return <code className="rg-asm">{opcode&&<><b>{opcode}</b>{' '}</>}{text.split(/(tmp\d+|[RS]\d+|#-?\d+|[a-z]|\d+)/g).map((raw,i)=>{
    if(!operandPattern.test(raw))return raw
    const id=cellId(!opcode&&/^\d+$/.test(raw)?'#'+raw:raw)
    const place=raw.startsWith('#')?raw:id
    const match=focus===place||focus===id
    return inspect?<button type="button" key={i} data-place={place} title={'查看 '+raw}
      className={match?'rg-symbol':''} onClick={()=>inspect(id)}>{raw}</button>:
      <span key={i} data-place={place} className={match?'rg-symbol':''}>{raw}</span>
  })}</code>
}

function CodeTape({entries,s,current}:{entries:StepLink[];s:Stage;current?:number}){
  const [focus,highlight]=useState('')
  const panel=useRef<HTMLOListElement>(null)
  useLayoutEffect(()=>{
    const list=panel.current
    const active=list?.querySelector<HTMLElement>('[aria-current="step"]')
    if(active&&list){
      const top=active.getBoundingClientRect().top-list.getBoundingClientRect().top
      if(top<0||top+active.offsetHeight>list.clientHeight)list.scrollTop+=top-list.clientHeight/2
    }
  },[current])
  const columns=Math.min(Math.max(1,Math.floor(s.width/235)),Math.ceil(entries.length/6))
  return <ol className="rg-tape" data-pan="" aria-label="目标指令" ref={panel}
    style={{gridTemplateRows:'repeat('+Math.ceil(entries.length/columns)+', minmax(32px,auto))'}}
    onPointerOver={e=>highlight((e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place??'')}
    onPointerLeave={()=>highlight('')} onBlur={()=>highlight('')}>
    {entries.map(({line,index},i)=><li key={i}>
      <button type="button" onClick={()=>s.jump(index)} title={'第 '+(i+1)+' 条，点击查看执行过程'}
        onFocus={()=>highlight(line.split(/[\s,]+/)[1]??'')}
        aria-current={index===current?'step':undefined} style={hue(instructionTone(line))}>
        <span className="rg-gutter">{String(i+1).padStart(2,'0')}</span>
        <Assembly line={line} focus={focus}/>
      </button>
    </li>)}
  </ol>
}

function Program({s,fig,entries}:{s:Stage;fig:Table;entries:StepLink[]}){
  const stores=entries.filter(t=>t.line.startsWith('ST ')).length
  const loads=entries.filter(t=>t.line.startsWith('LD ')).length
  return <div className="rg-program">
    <div className="rg-heading"><strong>{fig.caption}</strong><span>{entries.length} 条目标指令</span></div>
    <div className="rg-summary">
      <div className="rg-sequence">
        {entries.map(({line,index},i)=><motion.button key={index} type="button" style={hue(instructionTone(line))}
          initial={moving(s)?{scaleY:.15}:false} animate={{scaleY:1}} transition={{duration:duration(s,.32),delay:duration(s,.48*i/entries.length)}}
          title={'第 '+(i+1)+' 条 '+line} aria-label={'转到指令 '+line} onClick={()=>s.jump(index)}/>)}
      </div>
      <span>加载 {loads}</span><span>运算 {entries.length-loads-stores}</span><span>写回 {stores}</span>
    </div>
    <CodeTape entries={entries} s={s}/>
    <div className="rg-foot">{fig.footer}</div>
  </div>
}

const opLabels:Record<string,string>={
  entry:'就绪',prepare:'查找位置',LD:'加载',PUSH:'压入栈顶',alias:'共享位置',ST:'写回',spill:'溢出写回',exit:'出口写回',
  result:'保留结果',ADD:'加法',SUB:'减法',MUL:'乘法',DIV:'除法',
}
type ListingRow=StepLink&{number?:number;source?:boolean}
type Listing={rows:ListingRow[];active:number;source:boolean}
function listing(s:Stage,entries:StepLink[],cpu:ProcessorState):Listing{
  const all=entries.map((entry,i)=>({...entry,number:i+1}))
  const shown=all.filter(row=>row.index<=s.index)
  if(s.id==='8.2')return {rows:all,active:Math.max(0,shown.length-1),source:false}
  // Before the first emission there is a real source program to inspect. Once
  // generation begins, expose only the emitted instructions unless expanded.
  if(s.id==='8.6'&&!shown.length){
    const rows=s.frames.flatMap(({fig},index)=>{
      const f=info(fig)
      if(f?.kind!=='trace'||f.processor?.op!=='prepare')return []
      return [{line:f.caption?.replace(/^第 \d+ 行\s+/,'')??'',index,source:true}]
    }).map((item,i)=>({...item,number:i+1}))
    return {rows,active:Math.max(0,rows.filter(row=>row.index<=s.index).length-1),source:true}
  }
  const rows:ListingRow[]=[...shown]
  if(!cpu.emitted&&s.id==='8.6'&&s.fig.kind==='trace'){
    rows.push({index:s.index,line:s.fig.caption?.replace(/^第 \d+ 行\s+/,'')??'',source:true})
  }
  return {rows,active:Math.max(0,rows.length-1),source:false}
}

type Cell=Box&{id:string;bank:'memory'|'file';immediate?:boolean}
type Circuit={
  height:number;mobile:boolean;core:Box;memory:Box;file:Box;cells:Cell[]
  activeY:number;first:number;lineTop:number;lineHeight:number;capacity:number
}
const isSlot=(name:string)=>/^[RS]\d+$/.test(name)
const isTemp=(name:string)=>name.startsWith('tmp')
const aliasOf=(name:string,cpu:ProcessorState)=>cpu.registers.findIndex(names=>names.includes(name))
const slotId=(i:number,cpu:ProcessorState)=>(cpu.stack?'S':'R')+i
function circuit(s:Stage,cpu:ProcessorState,program:Listing):Circuit{
  const snapshots=s.frames.map(f=>info(f.fig)?.processor).filter((a):a is ProcessorState=>!!a)
  const slots=Math.max(1,...snapshots.map(t=>t.registers.length))
  const names=uniq(snapshots.flatMap(t=>t.memory.map(m=>m.name)))
  const variables=names.filter(n=>!isTemp(n))
  const temps=names.filter(isTemp)
  const hasImmediate=snapshots.some(t=>t.reads.some(n=>n.startsWith('#')))
  const width=s.width,mobile=width<570
  const margin=mobile?22:Math.min(width*.016,14)
  const smallWidth=width/2-margin-8
  const left=mobile?smallWidth:Math.round(width*.222)
  const right=mobile?smallWidth:Math.round(width*.245)
  const columns=s.id==='8.2'?1:Math.max(1,Math.min(Math.ceil(variables.length/5),Math.floor(left/44)))
  const rows=Math.max(1,Math.ceil(variables.length/columns)+temps.length+(hasImmediate?1:0))
  const bankH=Math.max(mobile?137:199,rows*(rows>5?31:35)+36,slots*39+36)
  const memory={x:margin,y:0,w:left,h:bankH}
  const file={x:width-margin-right,y:0,w:right,h:bankH}
  const cx=(memory.x+left+file.x)/2
  const coreW=mobile?Math.min(width-50,320):Math.max(192,Math.min(287,width*.328))
  const core={x:cx-coreW/2,y:mobile?bankH+13:0,w:coreW,h:mobile?135:bankH}
  const height=core.y+core.h+5
  const capacity=mobile?3:5
  const first=Math.max(0,Math.min(program.active-Math.floor(capacity/2),program.rows.length-capacity))
  const lineHeight=Math.min(37,(core.h-32)/capacity)
  const lineTop=32+(core.h-32-lineHeight*Math.min(capacity,program.rows.length))/2
  const activeY=core.y+lineTop+(program.active-first+.5)*lineHeight
  const cells:Cell[]=[]
  function drawCells(bank:'memory'|'file',tray:Box,count:number){
    const dy=Math.min(bank==='file'?58:46,(bankH-32)/count)
    const start=tray.y+32+(bankH-32-dy*count)/2
    const place=(id:string,row:number,cols=1,col=0,immediate=false)=>{
      const dx=tray.w/cols
      cells.push({id,bank,x:tray.x+dx*col,y:start+row*dy+1,w:dx-(cols>1?3:0),h:dy-2,immediate})
    }
    if(bank==='file'){
      range(slots).forEach(i=>place(slotId(i,cpu),cpu.stack?slots-i-1:i))
    }else{
      variables.forEach((name,i)=>place(name,Math.floor(i/columns),columns,i%columns))
      let next=Math.ceil(variables.length/columns)
      temps.forEach(t=>place(t,next++))
      if(hasImmediate)place('#',next,1,0,true)
    }
  }
  drawCells('memory',memory,rows)
  drawCells('file',file,slots)
  return {height,mobile,core,memory,file,cells,activeY,first,lineTop,lineHeight,capacity}
}

function Disassembly({layout,program,cpu,s,focus,pick}:{
  layout:Circuit;program:Listing;cpu:ProcessorState;s:Stage;focus:string;pick:(key:string)=>void
}){
  const {core,first,capacity,lineTop,lineHeight,activeY}=layout
  const visible=program.rows.slice(first,first+capacity)
  const backwards=s.previous>s.index
  const spill=cpu.op==='spill'
  return <div className="rg-disassembly" style={{...span(core),...hue(spill?'var(--orange)':'var(--blue)')}}>
    <div className="rg-tray-name">{program.source?'基本块':'目标指令'}<small>{opLabels[cpu.op]}</small></div>
    <motion.div aria-hidden className="rg-line-selection" initial={false} animate={{y:activeY-core.y-lineHeight/2}}
      transition={{duration:duration(s,.32),ease:curve}} style={{height:lineHeight}}/>
    {visible.map((row,i)=>{
      const current=program.active===first+i
      const content=<><span className="rg-gutter">{row.number==null?'·':String(row.number).padStart(2,'0')}</span>
        <Assembly line={row.line} focus={focus} inspect={current?pick:undefined}/></>
      const props={className:'rg-line'+(current?' rg-line-current':'')+(row.source?' rg-source':''),
        style:{height:lineHeight},animate:{opacity:1,y:lineTop+i*lineHeight},
        transition:{duration:duration(s,.31),ease:curve}}
      const key=(row.source?'t':'a')+row.index
      const initial=moving(s)?{opacity:.28,y:lineTop+(i+(backwards?-.45:.45))*lineHeight}:false
      return current?<motion.div {...props} key={key} initial={initial} aria-current="step">{content}</motion.div>:
        <motion.button type="button" {...props} key={key} initial={initial} title={'查看 '+row.line} onClick={()=>s.jump(row.index)}>{content}</motion.button>
    })}
  </div>
}

function readValue(cpu:ProcessorState,name:string){
  if(isSlot(name))return cpu.registers[Number(name.slice(1))]?.join(', ')||'—'
  return cpu.memory.find(x=>x.name===name)?.value??name.replace(/^#/,'')
}
function pathFor(layout:Circuit,cell:Cell,lane:number){
  const {mobile,core,activeY}=layout
  const tray=layout[cell.bank]
  const left=cell.bank==='memory',dir=left?-1:1
  const x=tray.x+(left!==mobile?tray.w:0)
  const near=left!==mobile?cell.x+cell.w:cell.x
  const internal=Math.abs(x-near)>5
  const y=internal?cell.y+cell.h+1:cell.y+cell.h/2+lane*5
  const y1=activeY+lane*7
  const x1=core.x+(left?0:core.w)
  const mid=mobile?x+dir*(11+lane*4):x+(x1-x)*(.5+lane*.155)
  const bend=Math.min(Math.abs(y-y1)/2,Math.abs(x-mid)*.38,Math.abs(x1-mid)*.38,6)
  const dx=Math.sign(mid-x),dy=Math.sign(y1-y),out=Math.sign(x1-mid)
  return [[internal?cell.x+cell.w/2:x,y],[mid-dx*bend,y],[mid,y+dy*bend],[mid,y1-dy*bend],[mid+out*bend,y1],[x1,y1]] as Point[]
}
function wirePath(points:Point[]){return 'M'+points.map(point=>point.join(',')).join(' L')}
function Bus({layout,s,cpu,before,focus}:{layout:Circuit;s:Stage;cpu:ProcessorState;before:ProcessorState;focus:string}){
  const circuitCell=(name:string)=>layout.cells.find(cell=>cell.id===cellId(name))
  const preview=cpu.op==='prepare'||cpu.op==='entry'
  const io=cpu.op==='entry'?info(s.frames[s.index+1]?.fig)?.processor??cpu:cpu
  const wire=(name:string,index:number,write=false)=>{
    const cell=circuitCell(name)
    if(!cell)return null
    const lane=write?1:io.reads.length===2?index-1:-1
    const relevant=!focus||cell.id===focus
    const ink=cpu.op==='spill'&&write?'var(--orange)':write||focus===cell.id?'var(--blue)':'var(--sub)'
    const points=pathFor(layout,cell,lane)
    if(write)points.reverse()
    const [x,y]=points.at(-1)!,dir=Math.sign(x-points[points.length-2][0])
    const [fromX,fromY]=points[0]
    const value=readValue(write?cpu:before,name)
    const showValue=!layout.mobile&&value.length<=Math.min(5,s.width/170)&&value!=='—'
    return <g key={write?'write':index} opacity={relevant?(preview ? .6 : 1):.24}>
      {write&&<path d={wirePath(points)} stroke="var(--rg-page)" strokeWidth="4.5" fill="none"/>}
      <path d={wirePath(points)} stroke={ink} strokeWidth={write?1.6:1.25} fill="none" strokeLinejoin="round"
        strokeDasharray={preview?'3 4':undefined}/>
      <circle cx={fromX} cy={fromY} r={2.1} fill={ink}/>
      <path d={'M'+(x-dir*5)+','+(y-3.5)+' L'+x+','+y+' l'+(-dir*5)+' 3.5'} stroke={ink} strokeWidth="1.4" fill="none"/>
      {!preview&&<Pulse key={s.index} points={points} ink={ink} time={.4} delay={write ? .46 : index*.055} s={s} label={showValue?value:undefined}/>}
    </g>
  }
  return <svg className="rg-wires rg-over" width="100%" height={layout.height} aria-hidden="true">
    {io.op!=='alias'&&io.reads.map((name,i)=>wire(name,i))}
    {io.write&&io.op!=='alias'&&wire(io.write,0,true)}
  </svg>
}

function choiceLabel(cpu:ProcessorState,index:number,detail=false){
  const option=cpu.choice?.options[index]
  if(!option)return ''
  const {blocked,rank,stores,active,next}=option
  const why=blocked?'保留已就位的源':rank===0?'复用左输入':rank===1?'原本空闲':rank===2?'旧值不再需要':
    stores.length?'先写回 '+stores.join('、'):'已有内存副本'
  const future=detail&&active.length&&!blocked?'，'+active.join('、')+' 中最近的使用在'+(next?'第 '+next+' 行':'块外'):''
  return 'R'+index+' '+why+future
}
function describeCell(cell:Cell,cpu:ProcessorState,s:Stage){
  if(cell.immediate){
    const operand=cpu.reads.find(n=>n.startsWith('#'))
    return operand?'立即数 '+operand+' 随指令编码，不占内存槽。':'立即数直接来自指令，无需访问内存。'
  }
  const prior=info(s.frames[s.index-1]?.fig)?.processor
  const read=cpu.reads.includes(cell.id)&&cpu.op!=='prepare'&&cpu.op!=='alias'
  const was=prior&&read?readValue(prior,cell.id):''
  const detail=was&&was!=='—'&&was!==readValue(cpu,cell.id)?'　这条指令先读出 '+was:''
  if(cell.bank==='file'){
    const index=Number(cell.id.slice(1)), names=cpu.registers[index]||[]
    const decision=cpu.choice?'　选择前，'+choiceLabel(cpu,index,true):''
    if(!names.length)return cell.id+' 当前空闲'+detail+decision
    if(s.id!=='8.6')return cell.id+' = '+names.join(', ')+detail
    const locations=names.map(x=>x.startsWith('#')?x+' 可重装':x+' → '+(cpu.memory.find(m=>m.name===x)?.stale?'':'M / ')+cell.id)
    return cell.id+' = {'+names.join(', ')+'}　'+locations.join('　')+detail+decision
  }
  const address=cpu.memory.find(m=>m.name===cell.id)
  if(!address)return cell.id+' 当前空闲'+detail
  const prefix='M['+cell.id+']'
  if(address.value!=null)return prefix+' = '+address.value
  const owner=aliasOf(cell.id,cpu)
  if(address.stale)return owner<0?cell.id+' 的旧值已不活跃':prefix+' 已过期，最新值只在 R'+owner
  return prefix+' 有效'+(s.id==='8.6'&&owner>=0?'，R'+owner+' 也保存了相同的值':'')
}
function StateCell({cell,s,cpu,before,onSelect,picked,pressed}:{cell:Cell;s:Stage;cpu:ProcessorState;before:ProcessorState;onSelect:()=>void;picked:string;pressed:boolean}){
  const {id,bank}=cell,file=bank==='file'
  const position=Number(id.slice(1))
  const names=file?cpu.registers[position]??[]:[]
  const memory=cpu.memory.find(m=>m.name===id)
  const immediate=cpu.reads.find(n=>n.startsWith('#'))
  const value=file?names.join(' · '):cell.immediate?immediate:memory?.value
  const top=cpu.stack&&file&&position===cpu.registers.length-1
  const empty=file?!value:cell.immediate?!immediate:!memory
  const stale=!file&&memory?.stale
  const reading=cpu.reads.some(r=>cellId(r)===id),writing=id===cpu.write
  const selected=picked===id || (s.id==='8.6'&&(file?names.includes(picked):picked.startsWith('R')&&cpu.registers[Number(picked.slice(1))]?.includes(id)))
  const label=cell.immediate?'立即数':!file&&!isTemp(id)&&cell.w>=77?'M['+id+']':id
  const previous=file?before.registers[position]?.join(' · '):before.memory.find(m=>m.name===id)?.value
  const changed=previous!==value||!!memory?.stale!==!!before.memory.find(m=>m.name===id)?.stale
  const oldValue=moving(s)&&changed&&!!previous&&(writing||reading)
  const replaceAt=writing ? .68 : reading ? .29 : 0
  const tone=writing?cpu.op==='spill'?'var(--orange)':'var(--blue)':'var(--body)'
  const compact=cell.w<92
  const squeezed=!!value&&value.length>(cell.w-(top?56:39))/9
  const classes=['rg-cell',file?'rg-register':'rg-address',empty?'rg-empty':'',reading?'rg-reading':'',writing?'rg-writing':'',
    stale?'rg-stale':'',selected?'rg-picked':'',compact?'rg-compact':'',squeezed?'rg-squeezed':'',cell.immediate?'rg-immediate':'']
  const desc=describeCell(cell,cpu,s)
  return <button type="button" className={classes.join(' ')} style={{...span(cell),...hue(tone)}}
    data-place={id} aria-pressed={pressed} aria-label={desc} title={desc} onClick={onSelect}>
    <b>{label}</b>
    {value!=null||file||cell.immediate||isTemp(id)?
      <span className="rg-cell-content">
        {oldValue&&<motion.span key={'old'+s.index} aria-hidden="true" initial={{opacity:1,y:0}} animate={{opacity:0,y:-5}}
          transition={{duration:duration(s,.16),delay:duration(s,replaceAt-.09)}}>{previous}</motion.span>}
        <motion.span key={s.index}
          initial={moving(s)&&changed?{opacity:0,y:6}:false} animate={{opacity:1,y:0}}
          transition={{duration:duration(s,.24),delay:duration(s,replaceAt)}}>
          {value||'—'}
        </motion.span>
      </span>:
      stale?<X className="rg-status" size={14} aria-hidden/>:<Check className="rg-status" size={14} aria-hidden/>}
    {top&&<i title="栈顶" aria-hidden>顶</i>}
    {moving(s)&&changed&&writing&&<motion.em key={s.index} initial={{scaleX:0}} animate={{scaleX:1}}
      transition={{duration:duration(s,.29),delay:duration(s,.59),ease:curve}}/>}
  </button>
}

function formula(s:Stage,cpu:ProcessorState,before:ProcessorState){
  const {op,reads,write}=cpu
  if(!write)return op==='prepare'?'源操作数　'+reads.join('、'):op==='result'?'结果　'+cpu.registers[0]?.[0]:s.id==='8.2'?'寄存器初值均为 0':'入口值来自内存'
  if(op==='alias')return write+' = {'+readValue(cpu,write)+'}'
  const arg=(name:string)=>isSlot(name)||name.startsWith('#')?name:'M['+name+']'
  const rhs=math[op]?reads.map(r=>{
    if(s.id!=='8.2')return arg(r)
    const value=readValue(before,r)
    return value.startsWith('-')?'('+value+')':value
  }).join(' '+math[op]+' '):arg(reads[0])
  return arg(write)+' ← '+rhs+(s.id==='8.2'?' = '+readValue(cpu,write):'')
}

function Processor({s,cpu,fig,entries}:{s:Stage;cpu:ProcessorState;fig:Trace;entries:StepLink[]}){
  const [selected,pick]=useFocusedCell(s.index)
  const [pointed,point]=useFocusedCell(s.index)
  const focus=pointed||selected
  const [showTape,setShowTape]=useState(false)
  const program=listing(s,entries,cpu)
  const layout=circuit(s,cpu,program)
  const before=info(s.frames[s.index-1]?.fig)?.processor??cpu
  const selectedCell=layout.cells.find(c=>c.id===selected)
  const origin=selected&&cpu.reads.includes(selected)?s.frames.reduce((last,{fig},i)=>
    i<s.index&&info(fig)?.processor?.write===selected?i:last,-1):-1
  const recent=entries.filter(e=>e.index<=s.index)
  const current=recent.at(-1)
  const toggle=(id:string)=>{if(layout.cells.some(c=>c.id===id)){s.pause();pick(id===selected?'':id)}}
  const caption=fig.caption
  const locations=s.id==='8.6'?fig.rows[1].cells.join('　'):''
  const simpleMemory=s.id!=='8.2'
  const costs=cpu.cost!==undefined?cpu.cost-(before.cost??0):0
  return <>
    <div className="rg-heading">
      <strong className="rg-source-line">{caption}</strong>
      <button type="button" className="rg-show-code" onClick={()=>{s.pause();setShowTape(v=>!v)}} aria-expanded={showTape}
        title={showTape?'收起目标指令':'展开全部目标指令并跳转'}>
        <span>{showTape?'收起指令':current?'全部指令':s.id==='8.2'?'等待执行':'尚未发出'}</span>
        <code>{recent.length} / {entries.length}</code><ChevronDown size={14}/>
      </button>
    </div>
    {showTape&&<CodeTape entries={entries} s={{...s,jump:i=>{setShowTape(false);s.jump(i)}}} current={current?.index}/>}
    <div className="rg-board" style={{height:layout.height}}
      onPointerOver={e=>point((e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place??'')}
      onPointerLeave={()=>point('')} onFocus={e=>point(e.target.dataset.place??'')} onBlur={()=>point('')}>
      <div className="rg-tray" style={span(layout.memory)}>
        <div className="rg-tray-name">{layout.cells.some(c=>c.immediate)?'操作数':'内存'}{!layout.mobile&&simpleMemory&&<small>{s.id==='8.6'?'✓ 有效　× 过期':'输入与暂存'}</small>}</div>
        {!layout.cells.some(c=>c.bank==='memory')&&<div className="rg-none">无访存</div>}
      </div>
      <div className="rg-tray rg-file" style={span(layout.file)}>
        <div className="rg-tray-name">{cpu.stack?'求值栈':'寄存器'}
          {!layout.mobile&&<small>{cpu.stack?'栈底在下':s.id==='8.6'?'共享同值的名字':'当前值'}</small>}
        </div>
      </div>
      <Disassembly layout={layout} s={s} cpu={cpu} program={program} focus={focus} pick={toggle}/>
      <Bus layout={layout} s={s} cpu={cpu} before={before} focus={cellId(focus)}/>
      {layout.cells.map(cell=><StateCell key={cell.id} cell={cell} s={s} cpu={cpu} before={before} picked={cellId(focus)}
        pressed={selected===cell.id} onSelect={()=>toggle(cell.id)}/>)}
    </div>
    {cpu.choice&&<div className="rg-comparison" aria-label="分配前的寄存器比较">
      {cpu.choice.options.map((_,i)=><button type="button" key={i} onClick={()=>toggle('R'+i)}
        title={choiceLabel(cpu,i,true)} data-chosen={i===cpu.choice?.selected||undefined}>
        {i===cpu.choice?.selected&&<Check size={13}/>}{choiceLabel(cpu,i)}
      </button>)}
    </div>}
    {selectedCell?<Inspector clear={()=>pick('')} action="追溯来源" jump={origin>=0?()=>s.jump(origin):undefined}>{describeCell(selectedCell,cpu,s)}</Inspector>:
      <div className="rg-equation"><code>{formula(s,cpu,before)}</code>
        {locations&&locations!=='—'&&<span>{locations}</span>}
        {cpu.cost!==undefined&&<span>指令代价 +{costs}</span>}
        {cpu.stack&&<span>栈深 {cpu.registers.length}</span>}
      </div>}
    <div className="rg-foot">{fig.footer}</div>
  </>
}

function graphStyle(a:AllocationState,id:string){
  if(a.spills.includes(id))return 'var(--red)'
  if(a.assignment[id]!=null)return colors[a.assignment[id]]
  if(a.stack.includes(id))return a.candidates.includes(id)?'var(--orange)':'var(--sub)'
  return 'var(--blue)'
}
function Allocation({s,fig,a}:{s:Stage;fig:Graph;a:AllocationState}){
  const [picked,pick]=useFocusedCell(s.index)
  const [preview,show]=useFocusedCell(s.index)
  const {nodes,edges}=fig
  const {width}=s,small=width<555,side=small?width:Math.min(394,Math.floor(width*.46))
  const plotW=small?width:width-side-24
  const plotH=small?234:264
  const x=width-side, y=small?plotH+12:0
  const count=nodes.length, num=a.count
  const trayH=small?Math.max(202,108+num*34):plotH
  const disk=Math.round(Math.min(54,Math.max(43,plotW*.165)))
  const cx=plotW/2,cy=plotH/2+10
  const radiusX=Math.max(0,Math.min(plotW*.5-disk*.5-13,plotH*.55))
  const radiusY=plotH/2-disk/2-20
  const positions:Record<string,Point>={}
  nodes.forEach(({id},i)=>{
    const theta=i*2*Math.PI/count-(count===2?0:Math.PI/2)
    positions[id]=count===1?[cx,cy]:[cx+radiusX*Math.cos(theta),cy+radiusY*Math.sin(theta)]
  })
  const stackW=(side-16)/count
  const token=Math.min(37,stackW-4)
  const stackPoint=(i:number):Point=>[x+8+stackW*(i+.5),y+50]
  const bankY=y+105
  const rowH=(trayH-105)/num
  const hot=nodes.find(n=>n.active)?.id||''
  const target=nodes.find(n=>n.id===picked)
  const focus=preview||picked
  const selected=isSlot(focus)?'':focus||hot
  const group=isSlot(focus)?Number(focus.slice(1)):-1
  const groupMembers=(i:number)=>nodes.filter(n=>a.assignment[n.id]===i).map(n=>n.id)
  const neighbors=(id:string)=>edges.flatMap(e=>e.from===id?[e.to]:e.to===id?[e.from]:[])
  const blocked=(i:number)=>neighbors(selected).filter(id=>a.assignment[id]===i)
  const visible=Object.keys(a.assignment).length
  const previous=info(s.frames[s.previous]?.fig)?.allocation
  const choose=(id:string)=>{s.pause();pick(id===picked?'':id)}
  const at=s.frames.findIndex(f=>info(f.fig)?.allocation?.stack.includes(picked))
  const back=s.frames.findIndex(f=>{
    const c=info(f.fig)?.allocation
    return c&&(c.assignment[picked]!=null||c.spills.includes(picked))
  })
  const degree=(id:string)=>neighbors(id).filter(id=>!a.stack.includes(id)).length
  const center:Point=[cx,cy]
  const groupTitle=isSlot(picked)?picked+'　'+(groupMembers(+picked.slice(1)).join('、')||'尚未分配'):''
  const vertexTitle=target?target.id+' 的冲突邻居　'+(neighbors(target.id).join('、')||'无')+'　'+target.note:''
  const candidate=nodes.some(n=>a.stack.includes(n.id)&&a.candidates.includes(n.id))
  return <>
    <div className="rg-allocation" style={{height:y+trayH+4}}
      onPointerOver={e=>show((e.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place??'')}
      onPointerLeave={()=>show('')} onFocus={e=>show(e.target.dataset.place??'')} onBlur={()=>show('')}>
      <div className="rg-graph-head" style={{width:plotW}}>
        <strong>冲突图</strong>
        <span>{visible||a.spills.length?'已着色 '+visible+' / '+count:'度 < '+num+' 可直接移去'}</span>
      </div>
      <svg className="rg-wires" width={width} height={plotH} aria-hidden>
        {edges.map(({from,to})=>{
          const absent=a.stack.includes(from)||a.stack.includes(to)
          const linked=from===selected||to===selected
          const inGroup=group>=0&&(a.assignment[from]===group||a.assignment[to]===group)
          const ink=linked||inGroup?'var(--blue)':'var(--sub)'
          const key=from+to
          const [x1,y1]=positions[from], [x2,y2]=positions[to]
          return <motion.line key={key} x1={x1} x2={x2} y1={y1} y2={y2} stroke={ink}
            strokeWidth={linked||inGroup?1.85:1.25} strokeDasharray={absent?'3 6':undefined} strokeLinecap="round"
            initial={false} animate={{opacity:absent?(linked ? .55 : .16):linked||inGroup?1:focus ? .2 : .68}}
            transition={{duration:duration(s,.33),delay:duration(s,absent?0:.12)}}/>
        })}
        {nodes.map(({id})=>{
          const [nx,ny]=positions[id]
          return <g key={id}><circle cx={nx} cy={ny} r={disk*.37} fill="var(--rg-page)" stroke="var(--rg-wire)" strokeDasharray="3 4"/>
            <text x={nx} y={ny+5} textAnchor="middle" fill="var(--sub)" fontSize={15} fontFamily="var(--mono)">{id}</text></g>
        })}
      </svg>
      <div className="rg-stack-label" style={{left:x,top:y,width:side}}>
        <strong>简化栈</strong><span>栈底 <ArrowRight size={15}/> 栈顶</span>
        <code>{a.stack.length}/{count}</code>
      </div>
      <div className="rg-stack" style={{left:x,top:y+25,width:side,height:50}}>
        {range(count).map(i=><span key={i}>{i+1}</span>)}
        <motion.i aria-hidden initial={false} animate={{x:a.stack.length*stackW,opacity:a.stack.length?1:0}}
          transition={{duration:duration(s,.4),ease:curve}}/>
      </div>
      <div className="rg-stack-label" style={{left:x,top:y+79,width:side}}>
        <strong>寄存器</strong><span>{a.spills.length?'待溢出 '+a.spills.join('、'):candidate?'* 溢出候选':'k = '+num}</span>
      </div>
      {range(num).map(i=>{
        const members=groupMembers(i), conflicts=blocked(i)
        const blockedNow=selected&&conflicts.length>0
        const current=a.assignment[selected]===i
        const desc='R'+i+'　'+(members.join('、')||'空闲')
        return <button type="button" key={i} className={'rg-color-row'+(current?' rg-used':'')+(blockedNow?' rg-blocked':'')}
          aria-label={desc} title={desc} data-place={'R'+i} aria-pressed={picked==='R'+i} onClick={()=>choose('R'+i)}
          style={{left:x,top:bankY+i*rowH,width:side,height:rowH-5,...hue(colors[i])}}>
          <span className="rg-swatch"/> <b>R{i}</b>
          <span className="rg-members">{members.length?members.map(id=>
            <motion.i key={id} initial={moving(s)?{scale:.5,opacity:0}:false} animate={{scale:1,opacity:1}}
              transition={{duration:duration(s,.3),delay:duration(s,.34)}}>{id}</motion.i>):'—'}</span>
          {selected&&(visible>0||a.spills.length>0)&&<span className="rg-verdict">{current?'已选':blockedNow?'冲突':'可选'}</span>}
        </button>
      })}
      {nodes.map(n=>{
        const {id}=n
        const slot=a.stack.indexOf(id), stacked=slot>=0, assigned=a.assignment[id]
        const [nx,ny]=stacked?stackPoint(slot):positions[id]
        const size=stacked?token:disk,active=id===selected||group===assigned
        const candidate=stacked&&a.candidates.includes(id)
        const removedNow=stacked&&!previous?.stack.includes(id)
        const note=a.spills.includes(id)?'待溢出':assigned!=null?'R'+assigned:'度 '+degree(id)
        const title=id+'　'+n.note+'　冲突邻居 '+(neighbors(id).join('、')||'无')
        return <motion.button type="button" key={id} title={title} aria-label={title} data-place={id}
          className={['rg-vertex',stacked?'rg-on-stack':'',assigned!=null?'rg-painted':'',active?'rg-current':'',
            candidate?'rg-candidate':'',a.spills.includes(id)?'rg-spill':''].join(' ')}
          aria-pressed={picked===id} onClick={()=>choose(id)} style={{...hue(graphStyle(a,id)),zIndex:active||removedNow?4:2}}
          initial={false} animate={{x:nx-size/2,y:ny-size/2,width:size,height:size}}
          transition={{duration:duration(s,.62),ease:curve}}>
          <b>{id}{candidate?'*':''}</b>{!stacked&&<small>{note}</small>}
        </motion.button>
      })}
      {moving(s)&&<svg className="rg-wires rg-over" height={y+trayH} width={width} aria-hidden>
        {nodes.map(({id})=>{
          const color=a.assignment[id]
          if(color==null||previous?.assignment[id]===color)return null
          const dest=positions[id]
          return <Pulse key={id+s.index} ink={colors[color]} s={s} time={.55} delay={.2} label={'R'+color}
            points={[[x+22,bankY+(color+.5)*rowH],small?[center[0],plotH]:[x-10,dest[1]],dest]}/>
        })}
      </svg>}
    </div>
    {picked?<Inspector clear={()=>pick('')} jump={target&&target.jump!=null?()=>{pick('');s.jump(target.jump!)}:undefined}>
      {groupTitle||vertexTitle}
      {target&&back>=0&&back!==at&&<button type="button" className="rg-go" onClick={()=>{pick('');s.jump(back)}}>查看回填</button>}
    </Inspector>:null}
    <div className="rg-foot">{fig.footer}</div>
    <span className="sr-only">{fig.caption}</span>
  </>
}

type TreeState={address?:AddressState;ershov?:Record<string,number>}
function ExpressionTree({s,fig,state}:{s:Stage;fig:Graph;state:TreeState}){
  const [picked,pick]=useFocusedCell(s.index)
  const {width}=s
  const {nodes,edges}=fig
  const {address,ershov}=state
  const small=width<545
  const side=small?width:Math.min(352,Math.round(width*.4))
  const plotW=small?width:width-side-26
  const plotH=small?229:253
  const x=width-side,y=small?plotH+9:0
  const edgeHeight=small?202:plotH
  const find=(id?:string)=>nodes.find(n=>n.id===id)
  const ordered=nodes.map(n=>n.id)
  const children=(id:string)=>edges.flatMap(e=>ershov?e.to===id?[e.from]:[]:e.from===id?[e.to]:[])
    .sort((a,b)=>ordered.indexOf(a)-ordered.indexOf(b))
  const root=nodes[nodes.length-1]
  const expression=(id:string):string=>{
    const [left,right]=children(id), op=find(id)?.label??''
    if(!left||!right)return op
    const expr=(name:string)=>children(name).length?'('+expression(name)+')':expression(name)
    return expr(left)+op+expr(right)
  }
  const leaves=nodes.filter(n=>children(n.id).length===0).length
  const size=Math.min(43,Math.max(27,(plotW-12)/leaves-3))
  const positions:Record<string,Point>={}
  nodes.forEach(n=>{
    positions[n.id]=[
      size/2+4+(n.x-9)/82*(plotW-size-8),
      size/2+4+(n.y-11)/72*(plotH-size-26),
    ]
  })
  const selected=find(picked)
  const overview=!address&&!ershov
  const hot=selected??nodes.find(n=>n.active)??(overview?nodes[0]:root)
  const target=hot.jump==null?undefined:info(s.frames[hot.jump]?.fig)
  const example=target?.processor
  const exampleCosts=target?.costs?.at(-1)?.choices
  const [left,right]=children(hot.id)
  const k=Number(s.values.regs)
  const score=ershov?.[hot.id]??0
  const a=ershov?.[left]??0,b=ershov?.[right]??0
  const formula=!left?'叶子装入一只寄存器':a===b?a+' + 1 = '+score:'max('+a+', '+b+') = '+score
  const base=find(address?.base),index=find(address?.index)
  const shift=nodes.find(n=>n.note==='位移'),scale=nodes.find(n=>n.note==='比例')
  const word=(n:typeof base)=>n?n.note??expression(n.id):'—'
  const field=(label:string,value:string,source?:typeof base,focused?:boolean)=>({label,value,source,focused})
  const fields=address?[
    field('基址',word(base),base),field('下标',word(index),index),
    field('比例',index?'× '+address.scale:'—',scale,address.field==='scale'),
    field('位移','+ '+address.offset,shift,address.field==='offset'),
  ]:[]
  const fieldTop=y+30,fieldH=(edgeHeight-80)/4
  const fieldY=(i:number)=>fieldTop+i*fieldH
  const symbol=(op:string)=>({ '*':'×','-':'−','/':'÷' } as Record<string,string>)[op]??op
  const onPick=(id:string)=>{s.pause();pick(id===picked?'':id)}
  return <>
    <div className="rg-heading"><strong>{fig.caption}</strong>
      {address&&<span>已折叠 {nodes.filter(n=>address.fused.includes(n.id)&&children(n.id).length).length} 个运算</span>}
      {overview&&<span>{example?'数字表示指令次序':'数字表示后序遍历次序'}</span>}
    </div>
    <div className="rg-tree" style={{height:y+edgeHeight}}>
      <svg className="rg-wires" width={plotW} height={plotH} aria-hidden>
        {edges.map(({from,to})=>{
          const parent=ershov?to:from,child=ershov?from:to
          const active=hot.id===parent||(!picked&&find(parent)?.active)
          const fused=address&&address.fused.includes(from)&&address.fused.includes(to)
          const [x1,y1]=positions[from], [x2,y2]=positions[to]
          const color=active||fused?'var(--blue)':'var(--sub)'
          const d='M'+x1+','+y1+' Q'+x1+','+(y1+(y2-y1)*.38)+' '+(x1+x2)/2+','+(y1+y2)/2+' T'+x2+','+y2
          return <g key={from+to}>
            <path d={d} stroke={color} strokeWidth={active||fused?1.65:1.15} opacity={active||fused ? .88 : .52} fill="none"/>
            {fused&&<motion.path initial={moving(s)?{pathLength:0}:false} animate={{pathLength:1}} transition={{duration:duration(s,.42)}}
              d={d} stroke="var(--purple)" strokeWidth={2.2} strokeLinecap="round" fill="none"/>}
            {active&&ershov&&ershov[child]&&ershov[parent]&&<Pulse key={s.index} s={s} ink={color}
              points={[positions[child],positions[parent]]} time={.5} label={String(ershov[child])}/>}
          </g>
        })}
      </svg>
      {nodes.map(n=>{
        const [nx,ny]=positions[n.id]
        const note=ershov?(ershov[n.id]?'E='+ershov[n.id]:''):overview?n.jump:n.note
        const color=n.tone==='amber'?'var(--orange)':n.tone==='violet'?'var(--purple)':'var(--blue)'
        const focused=picked||overview?n.id===hot.id:n.active
        const title=expression(n.id)+(note?'　'+note:'')
        return <button type="button" className={['rg-branch',n.shape==='circle'?'rg-round':'',focused?'rg-selected':'',note||n.tone?'rg-noted':''].join(' ')}
          key={n.id} aria-pressed={n.id===picked} title={title} aria-label={title} onClick={()=>onPick(n.id)}
          style={{...hue(color),left:nx-size/2,top:ny-size/2,width:size,height:size}}>
          <b>{symbol(n.label)}</b>
          {note&&<motion.span key={note} initial={moving(s)?{scale:.5,opacity:.2}:false}
            animate={{scale:1,opacity:1}} transition={{duration:duration(s,.3),delay:duration(s,.22)}}>{note}</motion.span>}
        </button>
      })}
      {overview&&<div className="rg-budget" style={{top:y,left:x,width:side,height:edgeHeight}}>
        <div className="rg-budget-title">{example?s.values.mode:'代价向量'} <code>{expression(hot.id)}</code></div>
        {example&&<>
          <strong className="rg-preview">{example.emitted}</strong>
          <div className="rg-demand">{example.stack?
            example.op==='PUSH'?'把叶子的值压入栈顶。':'先弹出右操作数，再弹出左操作数。':
            example.op==='LD'?'先将叶子的值装入寄存器。':!left?'右侧叶子直接作为指令的输入。':'把计算结果写回左操作数的位置。'}</div>
        </>}
        {exampleCosts&&<>
          <div className="rg-chips">{exampleCosts.map((c,i)=><span key={i} className={i===0?'rg-short':'rg-full'}>C[{i}]<br/>{c.cost}</span>)}</div>
          <div className="rg-demand">C[0] 允许直接用内存或立即数，其他列要求结果留在寄存器。</div>
        </>}
        {hot.jump!=null&&<button type="button" className="rg-preview-jump" onClick={()=>s.jump(hot.jump!)}>
          {example?'执行第 '+hot.jump+' 条指令':'查看该子树的代价'}<ArrowRight size={15}/>
        </button>}
      </div>}
      {address&&<>
        <div className="rg-stack-label" style={{left:x,width:side,top:y}}>
          <strong>LD 寻址字段</strong><span>{address.result?'结果 '+address.result:'有效地址'}</span>
        </div>
        {fields.map(({label,value,source,focused},i)=>
          <button type="button" key={label} disabled={!source} onClick={()=>source&&onPick(source.id)}
            className={'rg-field'+(focused||source?.active||source?.id===picked?' rg-lit':'')}
            title={label+'　'+value} style={{...hue(source&&i>=2?'var(--purple)':'var(--blue)'),left:x,top:fieldY(i),width:side,height:fieldH}}>
            <span>{label}</span><motion.b key={value}
              initial={moving(s)?{y:-7,opacity:.25}:false} animate={{y:0,opacity:1}}
              transition={{duration:duration(s,.38),delay:duration(s,.2)}}>{value}</motion.b>
          </button>)}
        <div className="rg-tree-formula" style={{left:x,width:side,top:y+edgeHeight-46}}>
          {address.result?<code>{address.line}</code>:address.field==='scale'?'比例可取 1、2、4、8':address.field==='offset'?'位移范围为 0 到 15':
            address.line?<code>{address.line}</code>:s.values.mode==='普通加载'?'先把整个地址放入寄存器':'从最外层加法开始匹配'}
        </div>
        {moving(s)&&<svg className="rg-wires rg-over" height={y+edgeHeight} width={width} aria-hidden>
          {fields.map(({source,focused,value},i)=>{
            if(!source||source.note==null||(!focused&&!source.active))return null
            const [x1,y1]=positions[source.id],x2=x+side-18,y2=fieldY(i)+fieldH/2
            return <Pulse key={s.index+'-'+i} s={s} ink={i<2?'var(--blue)':'var(--purple)'} points={[[x1,y1],[(x1+x2)/2,Math.max(14,(y1+y2)/2-35)],[x2,y2]]}
              label={value.length<4?value:source.label}/>
          })}
        </svg>}
      </>}
      {ershov&&<div className="rg-budget" style={{top:y,left:x,width:side,height:edgeHeight}}>
        <div className="rg-budget-title">子树标号 <code>{expression(hot.id)}</code></div>
        <div className="rg-ershov">
          <code>{score?'E = '+score:'E = ?'}</code>
          <span>{score?formula:'从叶子向上计算'}</span>
        </div>
        <div className="rg-chips">
          {range(Math.max(k,score)).map(i=>
            <motion.span key={i} className={i>=k?'rg-short':i<score?'rg-full':''}
              animate={{y:i<score?-2:0}} transition={{duration:duration(s,.26),delay:duration(s,i*.075)}}>
              {i<k?'R'+i:'缺 1 只'}
            </motion.span>)}
        </div>
        <div className="rg-demand">{score?score>k?'需要 '+score+' 只，得借助临时槽':!left?'一条 LD 装入叶子':
          a===b?'两侧需求相等，先算左侧':a>b?'左侧需要更多寄存器，先算左侧':'右侧需要更多寄存器，先算右侧':'可用 '+k+' 只寄存器'}</div>
      </div>}
    </div>
    {selected&&!overview&&<Inspector clear={()=>pick('')} jump={selected.jump!=null?()=>{pick('');s.jump(selected.jump!)}:undefined}>
      <code>{expression(selected.id)}</code>　{selected.note??(address?.fused.includes(selected.id)?'并入 LD':'尚未标记')}
    </Inspector>}
    {fig.footer!==address?.line&&<div className="rg-foot">{fig.footer}</div>}
  </>
}

type CostOption={name:string;terms:number[];selected:boolean;origin:[number,number][]}
function optionsFor(rows:CostRow[],row:number,budget:number):CostOption[]{
  const {left:l,right:r,choices}=rows[row]
  const chosen=choices[budget], capacity=choices.length-1
  if(l===undefined||r===undefined)return [{name:budget?'装入寄存器':'直接使用',terms:[chosen.cost],selected:true,origin:[]}]
  const cost=(child:number,registers:number)=>rows[child].choices[registers].cost
  if(!budget)return [{name:'求值再写回',terms:[cost(row,capacity),1],selected:true,origin:[[row,capacity]]}]
  const options:CostOption[]=[{name:'右侧在内存',terms:[cost(r,0),cost(l,budget),1],selected:chosen.order==='memory',origin:[[r,0],[l,budget]]}]
  if(budget>1)options.push(
    {name:'先左后右',terms:[cost(l,budget),cost(r,budget-1),1],selected:chosen.order==='left',origin:[[l,budget],[r,budget-1]]},
    {name:'先右后左',terms:[cost(r,budget),cost(l,budget-1),1],selected:chosen.order==='right',origin:[[r,budget],[l,budget-1]]},
  )
  return options
}

function CostPlanner({s,fig,rows}:{s:Stage;fig:Table;rows:CostRow[]}){
  const [probe,setProbe]=useState<{index:number;cell:[number,number]}|null>(null)
  const cell=probe?.index===s.index?probe.cell:null
  const pick=(next:[number,number]|null)=>setProbe(next?{index:s.index,cell:next}:null)
  const capacity=rows[0].choices.length-1
  const [row,budget]=cell&&cell[0]<rows.length?cell:[rows.length-1,capacity]
  const choices=optionsFor(rows,row,budget)
  const total=(c:CostOption)=>c.terms.reduce((sum,x)=>sum+x,0)
  const max=Math.max(...choices.map(total),1)
  const trace=choices.find(c=>c.selected)!.origin
  const [name]=fig.data[row]
  const tableRef=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const panel=tableRef.current
    if(!panel)return
    const line=panel.querySelector<HTMLElement>('[data-row="'+row+'"]')
    if(!line)return
    const above=line.getBoundingClientRect().top-panel.getBoundingClientRect().top
    if(above<32)panel.scrollTop+=above-32
    else if(above+line.offsetHeight>panel.clientHeight)panel.scrollTop+=above+line.offsetHeight-panel.clientHeight
  },[row])
  return <>
    <div className="rg-heading"><strong>{fig.caption}</strong></div>
    <div className="rg-dp">
      <div className="rg-costs" data-pan="" ref={tableRef}>
        <table aria-label="点击代价查看方案">
          <thead><tr>{fig.head.map((head,i)=><th key={i}>{head}</th>)}</tr></thead>
          <tbody>{fig.data.map((line,i)=>
            <motion.tr key={i} data-row={i} initial={moving(s)?{opacity:.2,y:9}:false} animate={{opacity:1,y:0}}
              transition={{duration:duration(s,.32)}} data-active={i===row||undefined}>
              <td title={line[0]}>{line[0]}</td>
              {rows[i].choices.map(({cost},j)=>
                <td key={j}><button type="button" title={line[0]+' 的 C['+j+'] = '+cost}
                  aria-label={line[0]+' 的 C['+j+'] = '+cost} aria-pressed={i===row&&j===budget}
                  className={trace.some(([r,col])=>r===i&&j===col)?'rg-origin':''}
                  onClick={()=>{s.pause();pick([i,j])}}>{cost}</button></td>)}
              <td>{line[line.length-1]}</td>
            </motion.tr>)}</tbody>
        </table>
      </div>
      <div className="rg-candidates">
        <div className="rg-budget-title">{budget?'寄存器结果':'内存结果'} <code>{name}</code></div>
        <strong>C[{budget}] = {rows[row].choices[budget].cost}</strong>
        {choices.map(c=>
          <div className={'rg-choice'+(c.selected?' rg-win':'')} key={c.name}>
            <div><span>{c.selected&&<Check size={14}/>}{c.name}</span><code>{c.terms.length>1?c.terms.join(' + ')+' = ':''}{total(c)}</code></div>
            <span><motion.i initial={false} animate={{width:(100*total(c)/max)+'%'}} transition={{duration:duration(s,.42),ease:curve}}/></span>
          </div>)}
        <small>{trace.length?'绿色下划线标出所选方案的输入代价。':'叶子可直接读取，装入寄存器需一条 LD。'}</small>
      </div>
    </div>
    {cell&&<Inspector clear={()=>pick(null)} jump={()=>{pick(null);s.jump(row+1)}}>查看第 {row+1} 个子树的推导</Inspector>}
    <div className="rg-foot">{fig.footer}</div>
  </>
}

function Sheet({s}:{s:Stage}){
  const data=info(s.fig)
  if(!data)return s.fallback
  if(data.kind==='graph'){
    if(data.allocation)return <Allocation s={s} fig={data} a={data.allocation}/>
    if(data.address||data.ershov||((s.id==='8.1'||s.id==='8.11')&&s.index===0&&data.nodes.every(n=>n.jump!=null)))
      return <ExpressionTree s={s} fig={data} state={data}/>
  }
  if(data.kind==='table'&&data.costs?.length)return <CostPlanner s={s} fig={data} rows={data.costs}/>
  const entries=s.frames.flatMap(({fig},index)=>{
    const meta=info(fig)
    const line=meta?.processor?.emitted??meta?.address?.line
    return line?[{line,index}]:[]
  })
  if(data.kind==='trace'&&data.processor)return <Processor s={s} fig={data} cpu={data.processor} entries={entries}/>
  if(data.kind==='table'&&entries.length&&data.data.length===entries.length&&data.data.every((line,i)=>line[1]===entries[i].line))
    return <Program s={s} fig={data} entries={entries}/>
  return s.fallback
}

export default function Registers(props:VisualProps){
  const {ref,width}=useStageWidth()
  if(!['8.1','8.2','8.6','8.8','8.9','8.10','8.11'].includes(props.id))return props.fallback
  const key=props.id+JSON.stringify(props.values)
  return <div ref={ref} className="rg-stage" data-reduced={props.reduced||undefined}>
    <Sheet key={key} s={{...props,width}}/>
  </div>
}
