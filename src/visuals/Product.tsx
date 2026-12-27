import {useId,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent} from 'react'
import {X} from 'lucide-react'
import {productPlan,type ProductPlan} from '@/lab/advanced/locality'
import {range} from '@/lab/model'
import type {VisualProps} from './types'
import './Product.css'

type Operation=ProductPlan['progress'][number]
type Name='A'|'B'|'C'
type Visits=Record<Name,number[][]>
type Wire={name:Name; guide:string; path:string}
const names:Name[]=['A','B','C']
const at=(name:Name,idx:number,n:number)=>name+'['+Math.floor(idx/n)+','+idx%n+']'
const lineOf=(name:Name,idx:number,width:number)=>name+Math.floor(idx/width)
const variable=(vars:Record<string,string|number>)=>vars as CSSProperties

function lineRange(plan:ProductPlan,id:string){
  const start=Number(id.slice(1))*plan.line
  const end=Math.min(start+plan.line,plan.size**2)-1
  const label=(i:number)=>at(id[0] as Name,i,plan.size)
  return start===end?label(start):label(start)+' 至 '+label(end)
}

function indexVisits(plan:ProductPlan){
  const empty=()=>range(plan.size**2).map(():number[]=>[])
  const visits:Visits={A:empty(),B:empty(),C:empty()}
  plan.progress.forEach(({ai,bi,ci},s)=>{
    visits.A[ai].push(s)
    visits.B[bi].push(s)
    visits.C[ci].push(s)
  })
  return visits
}

// Each matrix contributes a single Tab stop. Arrow keys explore its cells locally.
function moveFocus(e:KeyboardEvent<HTMLButtonElement>,idx:number,n:number){
  const col=idx%n,row=Math.floor(idx/n)
  const next:Record<string,number>={
    ArrowLeft:idx-(col>0?1:0),ArrowRight:idx+(col<n-1?1:0),
    ArrowUp:idx-(row>0?n:0),ArrowDown:idx+(row<n-1?n:0),
    Home:idx-col,End:idx-col+n-1
  }
  if(!Object.hasOwn(next,e.key)||e.ctrlKey||e.metaKey||e.altKey)return
  e.preventDefault()
  e.currentTarget.parentElement?.querySelectorAll('button')[next[e.key]]?.focus()
}

type BoardProps={
  plan:ProductPlan; index:number; visits:Visits; inspect:string|null; highlight:string|null
  select:(s:number,scrub?:boolean)=>void; probe:(id:string)=>void; peek:(id:string|null)=>void; pause:()=>void; event:string
}

function followLine(id:string,peek:BoardProps['peek']){
  return {
    onPointerEnter:(e:PointerEvent)=>{if(e.pointerType!=='touch')peek(id)},
    onPointerLeave:()=>peek(null),
    onFocus:()=>peek(id),onBlur:()=>peek(null)
  }
}

function Plate({name,plan,index,visits,inspect,highlight,select,probe,peek,event}:BoardProps & {name:Name}){
  const [focused,setFocused]=useState<number|null>(null)
  const {size:n,progress}=plan
  const op:Operation|undefined=progress[index]
  const side=names.indexOf(name)
  const touch=op?.touches[side]
  const picked=op?[op.ai,op.bi,op.ci][side]:-1
  const items=name==='A'?plan.a:name==='B'?plan.b:op?.sums??plan.c
  const row=Math.floor(picked/n),col=picked%n
  const top=2*Math.floor(row/2),left=2*Math.floor(col/2)
  const percent=(v:number)=>100*v/n+'%'
  const caption=op?at(name,picked,n):name==='C'?'乘积 C':'矩阵 '+name
  const detail=touch?touch.lineId+(touch.hit?' 命中':' 缺失')+'，'+lineRange(plan,touch.lineId)+
    (touch.removed?'，替换 '+touch.removed:'')+'。点击查看缓存行。':''
  return <div className={'pdt-plate pdt-'+name} role="group" aria-label={caption+'，方向键选择格子，回车查看乘加'}>
    <div className="pdt-header">
      <strong>{name}{op&&<span>[<b data-k={name==='B'||undefined}>{row}</b>,<b data-k={name==='A'||undefined}>{col}</b>]</span>}</strong>
      {touch?<button type="button" className="pdt-access" aria-pressed={inspect===touch.lineId}
        {...followLine(touch.lineId,peek)} data-linked={highlight===touch.lineId||undefined}
        title={detail} aria-label={detail} onClick={()=>probe(touch.lineId)}>
        <span key={event} className={touch.hit?'pdt-hit':'pdt-miss'}><b>{touch.lineId}</b>{touch.hit?'命中':'缺失'}</span>
      </button>:<small>{n} × {n}</small>}
    </div>
    <div className="pdt-tray" data-plate={name}>
      <div className="pdt-matrix" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocused(null)}}>
        {op&&name!=='C'&&<div aria-hidden className="pdt-axis" style={{
          transform:name==='A'?'translateY('+row*100+'%)':'translateX('+col*100+'%)'
        }}/>}
        {items.map((v,idx)=>{
          const steps=visits[name][idx],past=steps.filter(i=>i<=index)
          const latest=past.at(-1),target=latest??steps[0]
          const active=idx===picked,read=past.length>0
          const line=lineOf(name,idx,plan.line)
          const label=at(name,idx,n)+' = '+v+'，缓存行 '+line+(name==='C'?'，已累加 '+past.length+'/'+n+' 项':'')+'。'+(active?'重看本次乘加':
            (read?'回看第 ':'跳到首次访问的第 ')+(target+1)+' 步')
          return <button key={idx} type="button" tabIndex={idx===(focused??Math.max(0,picked))?0:-1}
            aria-label={label} title={label} aria-current={active?'step':undefined}
            className="pdt-cell" data-active={active?name:undefined} data-read={read||undefined}
            data-done={name==='C'&&past.length===n||undefined} data-line={highlight===line||undefined}
            {...followLine(line,peek)} onClick={()=>select(target)}
            onFocus={()=>{setFocused(idx);peek(line)}} onKeyDown={e=>moveFocus(e,idx,n)}>
            {name==='C'&&active&&op?<span key={event} className="pdt-update">
              <span className="pdt-old" aria-hidden>{op.old}</span><span>{v}</span>
            </span>:v}
            {touch?.lineId===line&&<span key={'line'+event} aria-hidden
              className={'pdt-access-line '+(touch.hit?'pdt-hit':'pdt-miss')}/>}
            {name==='C'&&read&&op&&<i aria-hidden key={'sum'+event} className="pdt-progress">
              {range(n).map(k=><i key={k} data-filled={k<past.length||undefined} data-receiving={active&&k===op.k||undefined}/>)}
            </i>}
          </button>
        })}
        {op&&plan.tiled&&<div className="pdt-tile" aria-hidden style={{
          left:percent(left),top:percent(top),width:percent(Math.min(2,n-left)),height:percent(Math.min(2,n-top))
        }}/>}
        {op&&name!=='C'&&<div className="pdt-cursor" aria-hidden style={{transform:'translate('+col*100+'%,'+row*100+'%)'}}/>}
      </div>
    </div>
  </div>
}

// The equation and the plates reflow independently. Anchor paths to their actual
// positions, including when C wraps below the equation on a narrow screen.
function Wires({numbers,event,linked}:{numbers:number[]; event:string; linked?:Name}){
  const uid=useId()
  const ref=useRef<HTMLDivElement>(null)
  const [wires,setWires]=useState<Wire[]>([])
  useLayoutEffect(()=>{
    const layer=ref.current!,board=layer.parentElement!
    const measure=()=>{
      const base=layer.getBoundingClientRect()
      if(!base.width||!base.height)return
      const routes=names.flatMap(name=>{
        const rect=(key:string)=>board.querySelector('[data-'+key+'="'+name+'"]')?.getBoundingClientRect()
        const plate=rect('plate'),cell=rect('active'),slot=rect('term')
        if(!plate||!cell||!slot)return []
        const centreX=(r:DOMRect)=>r.left+r.width/2-base.left
        const centreY=(r:DOMRect)=>r.top+r.height/2-base.top
        const below=plate.top>slot.bottom
        const plateY=(below?plate.top-2:plate.bottom+2)-base.top
        const slotY=(below?slot.bottom:slot.top)-base.top
        const mid=(plateY+slotY)/2
        const output=name==='C'
        const [from,to,y1,y2]=output?[slot,cell,slotY,plateY] as const:[cell,slot,plateY,slotY] as const
        const x1=centreX(from),x2=centreX(to)
        // Two tangent elbows stay valid as the central operand passes its source.
        const r=Math.min(8,Math.abs(x2-x1)/2,Math.abs(y2-y1)/2)
        const dx=r*Math.sign(x2-x1),dy=r*Math.sign(y2-y1)
        const bend=`${x1} ${y1} V ${mid-dy} Q ${x1} ${mid} ${x1+dx} ${mid} H ${x2-dx} Q ${x2} ${mid} ${x2} ${mid+dy} V ${y2}`
        return [{name,guide:'M '+bend,path:`M ${x1} ${centreY(from)} L ${bend} L ${x2} ${centreY(to)}`}]
      })
      setWires(old=>old.length===routes.length&&old.every((w,i)=>w.path===routes[i].path)?old:routes)
    }
    measure()
    if(typeof ResizeObserver==='undefined')return
    const watch=new ResizeObserver(measure)
    watch.observe(layer)
    return ()=>watch.disconnect()
  },[event])
  return <div ref={ref} aria-hidden className="pdt-wires">
    <svg width="100%" height="100%">
      {wires.map(({name,guide})=><g key={name} className={'pdt-'+name} data-linked={name===linked||undefined}>
        <marker id={uid+name+'-pin'} markerWidth="6" markerHeight="6" refX="3" refY="3" markerUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="2" fill="currentColor"/>
        </marker>
        <marker id={uid+name} markerWidth="8" markerHeight="8" orient="auto" refX="6" refY="4" markerUnits="userSpaceOnUse">
          <path d="M1 1 5.5 4 1 7" fill="none" stroke="currentColor" strokeWidth="1.3"/>
        </marker>
        <path className="pdt-cable" d={guide} markerStart={'url(#'+uid+name+'-pin)'} markerEnd={'url(#'+uid+name+')'}/>
      </g>)}
    </svg>
    {wires.map(({name,path},i)=><span key={event+name} className={'pdt-cargo pdt-'+name}
      style={{offsetPath:'path("'+path+'")'}}>{numbers[i]}</span>)}
  </div>
}

// The k scale follows all contributions to one C cell, including non-adjacent
// steps in i-k-j and tiled loops. Dragging back always reads the saved frame.
function Terms({plan,op,visits,select,pause}:BoardProps & {op:Operation}){
  const hold=useRef<{id:number; k:number}|null>(null)
  const moved=useRef(false)
  const steps=visits.C[op.ci]
  const slide=(e:PointerEvent<HTMLButtonElement>)=>{
    if(hold.current?.id!==e.pointerId)return
    const box=e.currentTarget.parentElement!.getBoundingClientRect()
    const k=Math.max(0,Math.min(steps.length-1,Math.floor((e.clientX-box.left)*steps.length/box.width)))
    if(k===hold.current.k)return
    hold.current.k=k
    moved.current=true
    select(steps[k],true)
  }
  const release=(e:PointerEvent<HTMLButtonElement>)=>{
    if(hold.current?.id!==e.pointerId)return
    if(moved.current)e.currentTarget.parentElement?.querySelectorAll('button')[hold.current.k]?.focus({preventScroll:true})
    hold.current=null
  }
  const navigate=(e:KeyboardEvent<HTMLButtonElement>,k:number)=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return
    const target=e.key==='Home'?0:e.key==='End'?steps.length-1:e.key==='ArrowLeft'?k-1:e.key==='ArrowRight'?k+1:null
    if(target===null)return
    e.preventDefault()
    if(steps[target]===undefined)return
    e.currentTarget.parentElement?.querySelectorAll('button')[target]?.focus({preventScroll:true})
    select(steps[target])
  }
  return <div className="pdt-terms" role="group" aria-label={at('C',op.ci,plan.size)+' 的各项乘积，拖动或按左右键切换'}>
    <b>k</b>
    <div className="pdt-scale" data-pan="">
      {steps.map((s,k)=>{
        const item=plan.progress[s]
        const label='k = '+k+'，第 '+(s+1)+' 步，'+plan.a[item.ai]+' × '+plan.b[item.bi]+' + '+item.old+' = '+item.result
        return <button type="button" key={k} aria-current={op.k===k?'step':undefined}
          title={label} aria-label={label} data-read={k<op.k||undefined}
          onPointerDown={e=>{
            if(e.button!==0||!e.isPrimary)return
            pause()
            moved.current=false
            hold.current={id:e.pointerId,k}
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={slide} onLostPointerCapture={release} onPointerCancel={release}
          onClick={e=>{if(!moved.current||!e.detail)select(s)}} onKeyDown={e=>navigate(e,k)}>{k}</button>
      })}
      <i aria-hidden style={{transform:'translateX('+op.k*100+'%)'}}/>
    </div>
  </div>
}

function Equation(props:BoardProps & {op:Operation}){
  const {plan,op,index,visits,highlight,peek,event}=props
  const {a,b,c}=plan
  const completed=visits.C.filter(v=>v[v.length-1]<=index).length
  const terms=[a[op.ai],b[op.bi],op.result]
  const linked=names[op.touches.findIndex(t=>t.lineId===highlight)]
  const term=(i:number)=>{
    const name=names[i]
    return <span data-term={name} className={'pdt-'+name} data-linked={name===linked||undefined}
      title={at(name,[op.ai,op.bi,op.ci][i],plan.size)} {...followLine(op.touches[i].lineId,peek)}>
      <b key={event}>{terms[i]}</b>
    </span>
  }
  return <>
    <div className="pdt-eq" role="math" aria-label={terms[0]+' × '+terms[1]+' + '+op.old+' = '+op.result}>
      {term(0)} × {term(1)} +
      <span className="pdt-addend" title="累加前的值" {...followLine(op.touches[2].lineId,peek)}>{op.old}</span>
      = {term(2)}
    </div>
    <div className="pdt-side">
      <Terms {...props}/>
      <span className="pdt-complete">已算完 <b>{completed}/{c.length}</b> 格</span>
    </div>
    <Wires numbers={terms} event={event} linked={linked}/>
  </>
}

// A hit moves an existing tag to the front. A miss inserts a new tag and can
// evict the tail. Animate snapshots from this operation, even after a long seek.
function tagMotion(id:string,states:string[][]){
  const vars:Record<string,string|number>={}
  states.forEach((lines,i)=>{
    const pos=lines.indexOf(id)
    const last=i>0?states[i-1].indexOf(id):-1
    const outgoing=pos<0&&last!==-1
    vars['--pdt-pos'+i]='translate('+(pos>=0?pos:outgoing?last:0)*100+'%,'+(pos>=0?0:outgoing?12:-12)+'px)'
    vars['--pdt-o'+i]=Number(pos>=0)
  })
  return variable(vars)
}

function Cache({plan,index,op,inspect,highlight,probe,peek,event}:BoardProps & {op:Operation}){
  const {progress,capacity,line}=plan
  const states=[progress[index-1]?.touches[2].lines??[],...op.touches.map(t=>t.lines)]
  const present=states[3],ids=Array.from(new Set(states.flat()))
  const accessed=3*(index+1),examined=op.touches.find(t=>t.lineId===inspect)
  return <div className="pdt-cache" role="group" aria-label={'LRU 缓存，从最近到最久，共 '+capacity+' 行，每行 '+line+' 个元素'}>
    {inspect?<button type="button" className="pdt-range" onClick={()=>probe(inspect)} title="取消缓存行高亮">
      <strong>{inspect}{examined?.removed?' 替换 '+examined.removed:''}
        {!present.includes(inspect)?'，已淘汰':''}<X aria-hidden size={14}/></strong>
      <span>{lineRange(plan,inspect)}</span>
    </button>:<div className="pdt-cache-title"><strong>LRU 缓存</strong><span>每行 {line} 个元素</span></div>}
    <div className="pdt-bank">
      <span>最近</span>
      <div className="pdt-rack" style={variable({'--pdt-cap':capacity})}>
        {range(capacity).map(i=><i key={i} aria-hidden>{i>=present.length?'–':null}</i>)}
        <div key={event} className="pdt-tags" aria-hidden>
          {ids.map(id=><span key={id} className={'pdt-tag pdt-'+id[0]} style={tagMotion(id,states)}
            data-line={id===highlight||undefined}><b>{id}</b></span>)}
        </div>
        {present.map((id,i)=>{
          const detail=id+'，'+lineRange(plan,id)+'，最近使用顺序第 '+(i+1)+'。点击查看这行的矩阵元素。'
          return <button type="button" key={id} style={{left:100*i/capacity+'%'}}
            title={detail} aria-label={detail} aria-pressed={id===inspect} {...followLine(id,peek)} onClick={()=>probe(id)}/>
        })}
      </div>
      <span>最久</span>
    </div>
    <div className="pdt-counts">
      <strong>访问 {accessed} 次</strong>
      <span>命中 {accessed-op.misses} <span className="pdt-miss">缺失 {op.misses}</span></span>
    </div>
  </div>
}

function Comparison({plan,caption}:{plan:ProductPlan; caption?:string}){
  const total=plan.progress.length*3
  return <div className="pdt-summary">
    <div className="pdt-notes"><span>缓存缺失 · 共访问 {total} 次</span><b>{caption}</b></div>
    {plan.alternatives.map(({mode,misses})=><div key={mode} className="pdt-compare" data-current={plan.mode===mode||undefined}>
      <span>{mode}</span>
      <span className="pdt-meter" aria-hidden><i style={{width:100*misses/total+'%'}}/></span>
      <b>{misses} 次</b><small>{(100*misses/total).toFixed(1)}%</small>
    </div>)}
  </div>
}

function Diagram({plan,fig,index,jump,pause,playing,speed,reduced}:VisualProps<'matrix'> & {plan:ProductPlan}){
  const visits=useMemo(()=>indexVisits(plan),[plan])
  const [examined,setExamined]=useState<{index:number; id:string}|null>(null)
  const [hover,setHover]=useState<{index:number; id:string}|null>(null)
  const [scrubbed,setScrubbed]=useState<number|null>(null)
  const [replay,setReplay]=useState(0)
  const firstPlay=useRef(!playing)
  // Keep the committed sum visible on release. Only a new operation animates.
  useLayoutEffect(()=>{
    if(scrubbed!==null&&scrubbed!==index)setScrubbed(null)
  },[index,scrubbed])
  useLayoutEffect(()=>{
    if(!playing)return
    setExamined(null)
    setHover(null)
    setScrubbed(null)
    if(firstPlay.current){
      firstPlay.current=false
      setReplay(n=>n+1)
    }
  },[playing])
  const inspect=examined?.index===index?examined.id:null
  const op:Operation|undefined=plan.progress[index]
  const highlight=inspect??(hover?.index===index?hover.id:null)
  const peek=(id:string|null)=>{
    if(!playing&&op)setHover(id?{index,id}:null)
  }
  const select=(s:number,scrub=false)=>{
    setExamined(null)
    setHover(null)
    setScrubbed(scrub?s:null)
    if(s===index)setReplay(n=>n+1)
    jump(s)
  }
  const probe=(id:string)=>{
    pause()
    setHover(null)
    setExamined(id===inspect?null:{index,id})
  }
  const board={plan,index,visits,inspect,highlight,peek,pause,select,probe,event:index+'-'+replay}
  return <div className="pdt-diagram" data-reduced={reduced||scrubbed===index||undefined} data-size={plan.size}
    style={variable({'--pdt-n':plan.size,'--pdt-t':1/Math.max(.5,speed||1)+'s'})}>
    <div className="pdt-board" data-summary={!op||undefined}>
      <Plate name="A" {...board}/>
      <span className="pdt-mul" aria-hidden>×</span>
      <Plate name="B" {...board}/>
      <span className="pdt-equals" aria-hidden>{op?'→':'='}</span>
      <Plate name="C" {...board}/>
      {op?<Equation {...board} op={op}/>:<div className="pdt-hint">点选矩阵元素，回看乘加</div>}
    </div>
    {op?<Cache {...board} op={op}/>:<Comparison plan={plan} caption={fig.caption}/>}
    <span className="sr-only">{op?fig.caption+'。':''}{fig.footer}</span>
  </div>
}

export default function Product(props:VisualProps){
  const {fig,index,frames}=props
  const plan=productPlan(frames)
  if(props.id!=='11.2'||fig.kind!=='matrix'||!plan||plan.size!==fig.w||plan.size!==fig.h||
    index<0||index>plan.progress.length||frames.length!==plan.progress.length+1)return props.fallback
  return <Diagram {...props} fig={fig} plan={plan} key={[plan.mode,plan.size,plan.capacity,plan.line].join('/')}/>
}
