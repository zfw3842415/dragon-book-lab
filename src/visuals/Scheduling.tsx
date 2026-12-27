import {useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode} from 'react'
import {animate, motion, MotionConfig} from 'motion/react'
import {defaults, range} from '@/lab/model'
import {
  listSchedule, moduloPlan, motionPlan, pipelinePlan, priorityBlock, registerPlan, scheduling,
} from '@/lab/advanced/scheduling'
import type {VisualProps} from './types'
import './Scheduling.css'

type Stage = VisualProps & {width:number; duration:number; inspect:ReactNode; scrub:(on:boolean)=>void}
type SelectItem = (i:number|null)=>void
type Operation = 'memory'|'add'|'multiply'|'write'|'stall'
const pct=(a:number,b:number)=>100*a/b+'%'
const clamp=(x:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,x))
const curve=[.24,.73,.21,1] as const
function probe(i:number,select?:SelectItem){
  if(!select)return {}
  return {
    onMouseEnter:()=>select(i),onMouseLeave:()=>select(null),
    onFocus:()=>select(i),onBlur:()=>select(null),
  }
}
const supported:Record<string,string[]>={
  '10.1':['table'], '10.2':['graph','table'], '10.3':['graph','table','trace'],
  '10.4':['graph','trace'], '10.5':['table','trace'],
}

export default function Scheduling(p:VisualProps) {
  const demo=scheduling[p.id]
  if(!demo||!supported[p.id]?.includes(p.fig.kind))return p.fallback
  const values=demo.controls?.every(c=>c.key in p.values)?p.values:{...defaults(demo),...p.values}
  for(const c of demo.controls??[]){
    const v=values[c.key]
    if(c.values&&!c.values.includes(v)||c.kind==='number'&&(!Number.isInteger(+v)||+v<c.min!||+v>c.max!))return p.fallback
  }
  return <Board {...p} values={values} key={p.id+JSON.stringify(values)}/>
}

function Board(p:VisualProps){
  const root=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(760)
  const [details,setDetails]=useState(false)
  const [dragging,scrub]=useState(false)
  useLayoutEffect(()=>{
    const el=root.current!
    const measure=()=>setWidth(el.clientWidth||760)
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  const duration=p.reduced||dragging?0:.62/(p.speed||1)
  const inspect=p.fallback&&<button type="button" className="sch-inspect" aria-pressed={details}
    onClick={()=>{p.pause();scrub(false);setDetails(!details)}} title={details?'返回动态图':'查看本步的原始数据和说明'}>
    {details?'返回图解':'明细'}
  </button>
  const props={...p,width,duration,inspect,scrub}
  return <div className="sch-board" ref={root} data-reduced={p.reduced||dragging} style={{'--sch-time':duration*.35+'s'} as CSSProperties}>
    <MotionConfig reducedMotion={p.reduced?'always':'never'} transition={{duration,ease:curve}}>
      {details?<div className="sch-details" data-pan><div>{inspect}</div>{p.fallback}</div>:
        p.id==='10.1'?<Pipeline {...props}/>:p.id==='10.4'?<Branch {...props}/>:
          p.id==='10.5'?<Software {...props}/>:<Scheduler {...props}/>}
    </MotionConfig>
  </div>
}

function Head({p,children}:{p:Stage;children:ReactNode}){
  return <div className="sch-head"><div className="sch-tally">{children}</div>{p.inspect}</div>
}

interface Track {
  text:string
  sub?:string
  title?:string
  start?:number
  lit?:boolean
  picked?:boolean
}
type GridProps={
  p:Stage; tracks:Track[]; cols:number; stepOffset:number; rowHeight:number
  labelWidth:number; minCell:number; axis?:string; steps?:number; children:ReactNode; select?:SelectItem
}

/** Only the time axis scrolls. The row keys, instruction names and current hardware stay put. */
function Timeline({p,tracks,cols,stepOffset,rowHeight,labelWidth,minCell,axis='拍',steps=cols,children,select}:GridProps){
  const scroll=useRef<HTMLDivElement>(null)
  const drag=useRef<{pointer:number;col:number}|null>(null)
  const t=p.index-stepOffset, current=t>=0&&t<steps
  const zero=axis==='时刻'
  const go=(col:number)=>{if(col<steps)p.jump(col+stepOffset)}
  // Capture only the ruler. The trace body remains a native horizontal pan surface.
  function readRuler(e:PointerEvent<HTMLDivElement>){
    const ruler=e.currentTarget
    const bounds=ruler.getBoundingClientRect()
    const col=clamp(Math.floor((e.clientX-bounds.left)/bounds.width*cols),0,steps-1)
    if(e.type==='pointerdown'){
      if(!e.isPrimary||e.button!==0||(e.target as Element).closest(':disabled'))return
      ruler.setPointerCapture(e.pointerId)
      drag.current={pointer:e.pointerId,col:-1}
      p.scrub(true)
    }
    if(!drag.current||drag.current.pointer!==e.pointerId||drag.current.col===col)return
    drag.current.col=col
    go(col)
  }
  function releaseRuler(e:PointerEvent<HTMLDivElement>){
    if(drag.current?.pointer!==e.pointerId)return
    drag.current=null
    p.scrub(false)
  }
  useLayoutEffect(()=>{
    const el=scroll.current!
    if(drag.current)return
    const cell=el.scrollWidth/cols
    const end=el.scrollWidth-el.clientWidth
    if(!end)return
    const x=clamp(t,0,cols-1)*cell
    const margin=Math.min(el.clientWidth*.2,2*cell)
    let next=el.scrollLeft
    if(t<0)next=0
    else if(x<next+margin)next=x-margin*1.5
    else if(x+cell>next+el.clientWidth-margin)next=x+cell-el.clientWidth+margin*1.5
    next=clamp(next,0,end)
    if(next===el.scrollLeft)return
    if(!p.duration||p.previous===p.index){el.scrollLeft=next;return}
    const movement=animate(el.scrollLeft,next,{duration:p.duration*.8,ease:curve,onUpdate:v=>{el.scrollLeft=v}})
    return ()=>movement.stop()
  },[t,cols,p.width,p.duration])
  return <div className="sch-timeline" style={{'--sch-rh':rowHeight+'px','--sch-cols':cols} as CSSProperties}>
    <div className="sch-keys" style={{width:labelWidth}}>
      <div className="sch-axis-label">{axis}</div>
      {tracks.map(({text,sub,start,title,lit,picked},i)=>{
        const content=<><b>{text}</b>{sub&&<span>{sub}</span>}</>
        return start===undefined?<div key={i}>{content}</div>:
          <button key={i} type="button" className={lit?'sch-lit':''} title={title} data-picked={picked} {...probe(i,select)}
            aria-label={title} onClick={()=>go(start)}>{content}</button>
      })}
    </div>
    <div ref={scroll} className="sch-scroll" data-pan>
      <div className="sch-scale" style={{minWidth:minCell*cols}}>
        <motion.div className="sch-sweep" aria-hidden="true" initial={false}
          animate={{left:pct(clamp(t,0,cols-1),cols),opacity:current?1:0}}/>
        <div className="sch-axis" role="group" aria-label="时间刻度，可拖动或按左右方向键逐拍查看"
          onPointerDown={readRuler} onPointerMove={readRuler} onPointerUp={releaseRuler}
          onLostPointerCapture={releaseRuler} onPointerCancel={releaseRuler}>
          {range(cols).map(k=><button key={k} type="button" onClick={()=>go(k)} disabled={k>=steps}
            onKeyDown={e=>{
              if(e.altKey||e.ctrlKey||e.metaKey)return
              const target=e.key==='Home'?0:e.key==='End'?steps-1:e.key==='ArrowLeft'?k-1:e.key==='ArrowRight'?k+1:null
              if(target===null||target<0||target>=steps)return
              e.preventDefault()
              const button=e.currentTarget.parentElement!.children[target] as HTMLButtonElement
              button.focus({preventScroll:true})
              go(target)
            }}
            title={k>=steps?'另一方案的完成拍':p.frames[k+stepOffset]?.title}
            aria-label={k<steps?p.frames[k+stepOffset]?.title:undefined}
            aria-current={current&&k===t?'step':undefined}>{k+(zero?0:1)}</button>)}
        </div>
        <div className="sch-marks" style={{height:tracks.length*rowHeight}}
          onClick={e=>{
            if(e.target!==e.currentTarget)return
            const r=e.currentTarget.getBoundingClientRect()
            go(clamp(Math.floor((e.clientX-r.x)/r.width*cols),0,cols-1))
          }}>{children}</div>
      </div>
    </div>
  </div>
}

interface BlockProps {
  row:number; start:number; duration:number; cols:number; t:number
  text:string; title:string; op?:Operation; small?:boolean; go:(t:number)=>void
  group?:number; match?:boolean; select?:SelectItem
}
function Block({row,start,duration,cols,t,text,title,op,small,go,group,match,select}:BlockProps) {
  const state=t<start?'future':t<start+duration?'active':'past'
  return <motion.button type="button" className="sch-block" data-state={state} data-op={op}
    data-match={match} {...probe(group??row,select)}
    data-small={small||undefined} initial={false} animate={{left:pct(start,cols)}}
    style={{top:'calc(var(--sch-rh) * '+row+' + 2px)',width:pct(duration,cols)}}
    onClick={()=>go(start)} title={title} aria-label={title}>
    <span style={{backgroundSize:pct(1,duration)+' 100%'}}>{text}</span>
    {duration>1&&<motion.i initial={false} animate={{scaleX:clamp((t-start+1)/duration,0,1)}}/>}
  </motion.button>
}

function Delay({row,start,duration,cols,t,text,title,go}:BlockProps){
  return <button type="button" className="sch-delay" data-hot={t>=start&&t<start+duration}
    style={{top:'calc(var(--sch-rh) * '+row+' + 2px)',left:pct(start,cols),width:pct(duration,cols)}}
    title={title} aria-label={title} onClick={()=>go(start)}>{text}</button>
}

function Pipeline(p:Stage) {
  const {lanes,raw,miss,starts,total,ideal,phases}=useMemo(()=>pipelinePlan(p.values),[p.values])
  const t=p.index
  const [focus,select]=useState<number|null>(null)
  const [stage,point]=useState<number|null>(null)
  const retired=starts.filter(s=>s+4<=t).length
  const blocked=raw&&t<starts.at(-1)!&&!starts.includes(t)
  const wrong=miss&&t>starts[1]&&t<=starts[1]+2
  const next=starts.findIndex(s=>s>t)
  const tracks=starts.map((s,i)=>({
    text:'I'+(i+1),start:s,lit:t>=s&&t<=s+4,picked:focus===i,
    title:'I'+(i+1)+' · 第 '+(s+1)+' 拍取指，第 '+(s+5)+' 拍写回',
  }))
  return <>
    <Head p={p}>
      <b>{p.values.width}</b><span>第 <strong>{t+1}</strong> 拍</span>
      <span>已写回 <strong>{retired}</strong> / {starts.length}</span>
      {blocked?<em>等待 I{next} 写回</em>:wrong?<em>{t===starts[1]+2?'冲刷错路':'分支未决'}</em>:null}
    </Head>
    <div className="sch-pipe" style={{'--sch-lanes':lanes} as CSSProperties}>
      {phases.map((phase,s)=>{
        const [symbol,label]=phase.split(' ')
        const target=(starts.find(start=>start+s>t)??starts[0])+s
        return <button key={symbol} type="button" className="sch-chip" onClick={()=>p.jump(target)}
          data-picked={stage===s} {...probe(s,point)}
          aria-label={phase+'，查看第 '+(target+1)+' 拍'} title={phase+' · 跳到第 '+(target+1)+' 拍'}>
          <span><b>{symbol}</b>{label}</span>
          {range(lanes).map(lane=><i key={lane} className="sch-socket" aria-hidden="true">·</i>)}
        </button>
      })}
      <div className="sch-bus" aria-hidden="true">
        {starts.map((start,i)=>{
          const s=t-start
          const lane=raw?0:i%lanes
          return <motion.div key={i} className="sch-packet" data-retire={s===4} data-picked={i===focus||stage===s}
            initial={false} style={{top:lane*32}}
            animate={{left:pct(clamp(s,-1,5),5),opacity:s>=0&&s<=4?1:0}}>
            <span>I{i+1}</span>
          </motion.div>
        })}
        {miss&&range(2).map(i=>{
          const s=t-starts[1]-i-1
          return <motion.div key={'wrong'+i} className="sch-packet sch-wrong" initial={false}
            animate={{left:pct(clamp(s,-1,1-i),5),opacity:wrong&&s>=0?1:0,y:t>starts[1]+2?14:0}}>
            {range(lanes).map(lane=><span key={lane}>错路</span>)}
          </motion.div>
        })}
        {blocked&&<div className="sch-packet sch-wrong"><span>等</span></div>}
      </div>
    </div>
    <Timeline p={p} tracks={tracks} cols={total} stepOffset={0} rowHeight={27} minCell={31} labelWidth={42} select={select}>
      {starts.map((start,i)=><div key={i} className="sch-layer" {...probe(i,select)} data-picked={i===focus}>
        {(raw&&i>0||miss&&i===2)&&<Delay row={i} t={t} cols={total} start={start-2} duration={2}
          text={raw?'等待':'错路'} title={raw?'等待前一条写回，推迟取指两拍':'错路取指无效，改向损失两拍'} go={p.jump}/>}
        {phases.map((phase,s)=><Block key={s} row={i} start={start+s} duration={1} cols={total} t={t}
          text={phase.split(' ')[0]} title={'第 '+(start+s+1)+' 拍 · I'+(i+1)+' '+phase}
          op={s===4?'write':undefined} group={s} match={s===stage} select={point} go={p.jump}/>)}
        {raw&&i>0&&<span className="sch-link" data-hot={t===start+1}
          style={{left:pct(start+1.5,total),top:27*i}}/>}
      </div>)}
    </Timeline>
    <div className="sch-note">
      <span>理想 ⌈{starts.length} / {lanes}⌉ + 4 = {ideal} 拍</span>
      {raw&&<span>WB 写回后，同拍 ID 读数</span>}
      <b>实际 {total} 拍{total>ideal&&<em>　+{total-ideal}</em>}</b>
    </div>
  </>
}

function getPlan(p:Stage){
  if(p.id==='10.2')return {...registerPlan(p.values),reg:true as const}
  const {load,mul,width,mode}=p.values
  const block=priorityBlock(+load,+mul)
  const critical=mode==='关键路径优先'
  const other=listSchedule(block,+width,!critical,true)
  return {reg:false as const,block,other,critical,...listSchedule(block,+width,critical,true)}
}
type Plan=ReturnType<typeof getPlan>

function Circuit({p,plan,focus,select}:{p:Stage;plan:Plan;focus:number|null;select:SelectItem}){
  const {block,reg,starts,deps,height,ticks}=plan
  const arrow=useId()
  const W=p.width, t=p.index-1, current=ticks[t], cols=reg?3:4
  const gap=reg?clamp(W*.108,28,61):clamp(W*.078,20,48)
  const w=Math.min(reg?148:136,(W-gap*(cols-1))/cols), pitch=(W-w)/(cols-1)
  const first=(i:number)=>t===-1&&!reg&&ticks[0].ready.includes(i)
  const nodes=block.map((_,i)=>{
    const last=i===block.length-1
    return {x:pitch*(last?cols-1:i<2?i:i-2),y:last?36:i<2?0:72}
  })
  return <div className="sch-circuit">
    <svg width="100%" height="118" aria-hidden="true" className="sch-wire">
      <defs>
        <marker id={arrow} viewBox="0 0 7 8" markerWidth="5.5" markerHeight="6" refX="6" refY="4"
          orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L7 4 L0 8Z" fill="context-stroke"/></marker>
      </defs>
      {deps.map(({from,to,kind,gap},i)=>{
        const a=nodes[from], b=nodes[to], naming=kind!=='RAW'
        const fromX=naming?a.x+w*(kind==='WAW' ? .23 : .5):a.x+w
        const fromY=naming?a.y+46:a.y+23
        const toX=naming?b.x+w*(kind==='WAW' ? .23 : .78):b.x-2
        const toY=naming?b.y-2:b.y+23+Math.sign(a.y-b.y)*9
        const midX=(fromX+toX)/2, midY=(fromY+toY)/2
        const path=naming?
          'M'+fromX+' '+fromY+' C'+fromX+' '+midY+' '+toX+' '+midY+' '+toX+' '+toY:
          'M'+fromX+' '+fromY+' C'+midX+' '+fromY+' '+midX+' '+toY+' '+toX+' '+toY
        const highlight=focus!==null?focus===from||focus===to:
          t<0?(reg?naming:height[from]===height[to]+gap&&from>=2):starts[to]===t
        const ready=t>=starts[from]+gap
        const color=naming?'var(--orange)':highlight?'var(--blue)':ready?'var(--sub)':'var(--sch-rail)'
        const label=reg?kind:String(gap), size=reg?30:10
        const labelX=kind==='WAW'?midX+18:naming?midX:midX-3.5
        return <g key={i}>
          <path d={path} fill="none" stroke={color} opacity={highlight?1:.75} strokeDasharray={naming?'4 3':undefined}
            strokeWidth={highlight?1.65:1.15} markerEnd={'url(#'+arrow+')'}/>
          {starts[to]===t&&!p.reduced&&p.index!==p.previous&&
            <motion.path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
              initial={{pathLength:.12,pathOffset:0,opacity:1}} animate={{pathOffset:.88,opacity:[1,1,0]}}/>}
          {(naming||toX-fromX>=size+7)&&<g transform={'translate('+labelX+','+(midY-.5)+')'}>
            <rect x={-size/2} y="-8" width={size} height="16" fill="var(--scene)"/>
            <text x="0" y="4" textAnchor="middle" fill={naming?'var(--orange)':highlight?'var(--blue)':'var(--sub)'}>{label}</text>
          </g>}
        </g>
      })}
    </svg>
    {block.map((b,i)=>{
      const status=current?.issued.includes(i)?'issued':current?.busy.includes(i)?'busy':
        current?.ready.includes(i)||first(i)?'ready':starts[i]+b.latency<=t+1?'done':''
      const tip=b.id+' · '+b.label+' · '+(reg?'占用至第 '+(plan.span[i]+1)+' 拍':'高度 '+height[i])+
        ' · 第 '+(starts[i]+1)+' 拍发射'
      return <button key={b.id} type="button" className="sch-op" data-state={status} data-narrow={w<67}
        style={{left:nodes[i].x,top:nodes[i].y,width:w}} data-focus={focus===i}
        {...probe(i,select)} onClick={()=>p.jump(starts[i]+1)}
        title={tip} aria-label={tip}>
        <b>{b.id}</b>
        {w>=(reg?117:104)&&<code>{b.label}</code>}
        {!reg?<small>高{height[i]}</small>:w<117&&<small>{b.writes}</small>}
        <motion.i initial={false} animate={{scaleX:clamp((t-starts[i]+1)/b.latency,0,1)}}/>
      </button>
    })}
  </div>
}

function Scheduler(p:Stage){
  const plan=useMemo(()=>getPlan(p),[p.id,p.values])
  const {reg,block,ticks,starts,height}=plan
  const t=p.index-1, tick=ticks[t], final=t===ticks.length
  const [focus,select]=useState<number|null>(null)
  const [pressure,inspectPressure]=useState<number|null>(null)
  const picked=(i:number)=>focus===i||reg&&pressure!==null&&starts[i]<=pressure&&pressure<=plan.span[i]
  const compare=!reg&&final?plan.other:null
  const cols=Math.max(ticks.length,compare?.ticks.length??0)
  const label=(ids:number[])=>ids.map(i=>block[i].id).join(' ')||'—'
  const go=(s:number)=>p.jump(s+1)
  const tracks:Track[]=block.map(({id,label,unit,writes,latency},i)=>({
    text:id,sub:reg?writes:unit,start:starts[i],picked:picked(i),
    lit:focus===i||t>=starts[i]&&t<=(reg?plan.span[i]:starts[i]+latency-1),
    title:id+' · '+label+' · 第 '+(starts[i]+1)+' 拍发射',
  }))
  if(reg)tracks.push({text:'占用'})
  const heights=focus===null?'':block[focus].id+' · '+block[focus].label
  const sample=pressure??t
  const names=reg?plan.activeAt(sample):[]
  return <>
    <Head p={p}>
      {focus!==null?<><b>{heights}</b><span>延迟 {block[focus].latency} 拍</span>
        {reg?<span>保留至第 {plan.span[focus]+1} 拍</span>:<span>高度 {height[focus]}</span>}</>:
        reg?<><b>{sample<0?'寄存器依赖':sample===ticks.length?'寄存器占用':'第 '+(sample+1)+' 拍'}</b>
          {sample<0?<span>{plan.rename?'换名后只剩 RAW 真依赖':'实线 RAW · 虚线 WAR / WAW'}</span>:!!names.length&&<span>{names.join('、')}</span>}
          <span>峰值 <strong>{plan.peak}</strong> 个</span></>:
          <><b>{t<0?block.length+' 条指令':final?'调度对比':'第 '+(t+1)+' 拍'}</b><span>发射宽度 {p.values.width}</span>
            <span>依赖下界 <strong>{Math.max(...height)}</strong> 拍</span></>}
    </Head>
    <Circuit p={p} plan={plan} focus={focus} select={select}/>
    <Timeline p={p} tracks={tracks} cols={cols} steps={ticks.length} stepOffset={1}
      minCell={29} labelWidth={reg?66:70} rowHeight={26} select={select}>
      {block.map((b,i)=>{
        const start=starts[i], end=start+b.latency
        const startReady=ticks.findIndex(x=>x.ready.includes(i))
        const tail=reg?plan.span[i]+1-end:0
        const title=b.id+' · '+b.label+' · 第 '+(start+1)+' 拍发射，第 '+end+' 拍末完成'
        return <div key={i} className="sch-layer" data-picked={picked(i)} {...probe(i,select)}>
          {!compare&&startReady>=0&&startReady<start&&<Delay row={i} cols={cols} t={t}
            start={startReady} duration={start-startReady} text="等" go={go}
            title={b.id+' 已就绪，等待发射槽或'+b.unit+'通路'}/>}
          {tail>0&&<button type="button" className="sch-tail"
            style={{top:i*26,left:pct(end,cols),width:pct(tail,cols)}} data-live={t>=end+tail-1}
            onClick={()=>go(end+tail-1)} title={b.writes+' 已就绪，保留到第 '+(end+tail)+' 拍末'}
            aria-label={b.writes+' 的最后一次读，第 '+(end+tail)+' 拍'}>
            <motion.i initial={false} animate={{scaleX:clamp((t-end+1)/tail,0,1)}}/>
          </button>}
          <Block t={t} row={i} start={start} duration={b.latency} cols={cols} title={title} small={!!compare}
            op={reg?undefined:b.unit==='乘法'?'multiply':b.unit==='加法'?'add':'memory'} go={go}
            text={b.id}/>
          {compare&&<motion.div initial={{scaleX:p.reduced?1:0}} animate={{scaleX:1}}
            className="sch-alt" style={{top:i*26+21,left:pct(compare.starts[i],cols),width:pct(b.latency,cols)}}
            title={b.id+' · 另一种顺序在第 '+(compare.starts[i]+1)+' 拍发射'}/>}
        </div>
      })}
      {reg&&<div className="sch-pressure">
        {ticks.map((_,j)=>{
          const a=plan.activeAt(j)
          return <button key={j} type="button" onClick={()=>go(j)} data-peak={a.length===plan.peak}
            data-live={t===j} data-future={j>t} {...probe(j,inspectPressure)} title={'第 '+(j+1)+' 拍 · '+a.join('、')}
            aria-label={'第 '+(j+1)+' 拍占用 '+a.join('、')}>
            <i style={{transform:'scaleY('+a.length/plan.peak+')'}}/>{a.length}
          </button>
        })}
      </div>}
    </Timeline>
    {reg?<div className="sch-note">
      <span><i className="sch-swatch"/>执行</span>
      <span><i className="sch-swatch sch-sw-tail"/>保留到末次读</span>
      <b>共 {ticks.length} 拍</b>
    </div>:<div className="sch-note">
      {final?<><span><i className="sch-swatch sch-sw-units"/>{p.values.mode} {ticks.length} 拍</span>
        <span><i className="sch-swatch sch-sw-alt"/>{plan.critical?'原序优先':'关键路径优先'} {plan.other.ticks.length} 拍</span></>:
      !tick?<><span>边上数字为最小发射间隔</span><span><i className="sch-swatch sch-sw-delay"/>就绪等待</span></>:
        <>{['就绪','发射','在途','完成'].map((text,i)=><span key={text}>{text} <b>{label([tick.ready,tick.issued,tick.busy,tick.finished][i])}</b></span>)}</>}
    </div>}
  </>
}

function Branch(p:Stage){
  const {up,ok,costly,op,h,c,baseline,moved}=motionPlan(p.values)
  const [focus,select]=useState<number|null>(null)
  const after=ok&&p.index>=2, before=ok&&p.previous>=2
  const W=p.width, w=clamp(W*.22,72,168), bh=clamp(W*.16,49,126)
  const right=W-w-clamp(W*.14,33,106)
  const middle=(w+right)/2, mid=105, exit=W-15
  const S={x:0,y:mid}, H={x:right,y:43}, C={x:right,y:167}
  const gap=right-middle-bh/2
  const track=(y:number)=>{
    const x=middle+bh/2, end=right+w
    return 'M'+x+' '+mid+' C'+(x+gap*.46)+' '+mid+' '+(x+gap*.4)+' '+y+' '+right+' '+y+
      ' H'+end+' C'+(exit-13)+' '+y+' '+(exit-21)+' '+mid+' '+exit+' '+mid
  }
  const source=up?H:S, destination=up?S:H
  const run=after!==before&&!p.reduced
  const reject=!ok&&p.index===2&&p.previous!==2&&!p.reduced
  const operation=(copy:boolean)=>{
    const dest=copy?C:destination, start=before?dest:source, end=after?dest:source
    const via=middle-w/2
    return <motion.div className="sch-transfer" aria-hidden="true" data-copy={copy} initial={false}
      style={{width:w}}
      transition={{duration:p.duration*1.24,ease:'easeInOut'}}
      animate={{
        x:run?[start.x,via,end.x]:reject?[source.x,source.x+(via-source.x)*.35,source.x]:end.x,
        y:run?[start.y-21,mid-21,end.y-21]:end.y-21,opacity:!copy||after?1:0,
      }}>{op}</motion.div>
  }
  const actual=after?moved:baseline
  const message=p.index===0?(up?'H 有计算，分支前有空槽':'分支前有计算，H 有空槽'):
    !ok?(costly?'异常顺序可能改变':'a 的定义改变'):p.index===1?'操作数不变，可以移动':
      up?'两条路径都执行一次':'两条路径各保留一份'
  return <>
    <Head p={p}><b>{p.values.kind}</b><span>{message}</span></Head>
    <div className="sch-fork">
      <svg width="100%" height="196" aria-hidden="true">
        <path d={'M'+w+' '+mid+' H'+middle} fill="none" stroke="var(--sch-rail)" strokeWidth="1.25"/>
        {[H,C].map(({y},i)=>{
          const count=i?c:h
          const dye=focus===null?(i?'var(--sub)':'var(--blue)'):focus===0||focus===i+1?'var(--blue)':'var(--sch-rail)'
          const path=track(y), stroke=1.2+count*.09
          return <g key={i}>
            <path d={path} stroke={dye} fill="none" opacity=".2" strokeWidth={stroke}/>
            <path d={path} stroke={dye} fill="none" strokeWidth="1"/>
            {p.index!==p.previous&&!p.reduced&&p.index!==2&&
              <motion.path key={p.index} d={path} stroke={dye} strokeWidth={stroke*.84} fill="none"
                initial={{pathLength:0,opacity:.9}} animate={{pathLength:1,opacity:[.9,.9,0]}}/>}
            <path d={'M'+(right-8)+' '+(y-4)+' l7 4 -7 4z'} fill={dye}/>
            <g transform={'translate('+(middle+bh/2+gap*.52)+' '+((mid+y)/2)+')'}>
              <rect x="-17" y="-9" width="34" height="18" fill="var(--scene)"/>
              <text textAnchor="middle" y="4" fill={dye}>{count}%</text>
            </g>
          </g>
        })}
      </svg>
      {[S,H,C].map(({x,y},i)=>{
        const name=['分支前','H · 需结果',up?'C · 无需求':'C · 需结果'][i]
        const label=['空槽',up?'使用 t':'空槽',up?'绕过':'使用 t'][i]
        const occupied=i===0?(up?after:!after):i===1?(up?!after:after):!up&&after
        const target=up?i===1?0:2:i===0?0:2
        return <button key={i} type="button" className="sch-slot" style={{left:x,top:y-21,width:w}}
          {...probe(i,select)} data-empty={label==='空槽'}
          onClick={()=>p.jump(target)} title={name+' · '+(occupied?op:label)}
          aria-label={name+' · '+(occupied?op:label)+'，查看'+(target?'移动结果':'初始位置')}>
          <b>{name}</b>{label}
        </button>
      })}
      <button type="button" className="sch-junction" data-check={p.index>0?(ok?'ok':'stop'):''}
        style={{left:middle-bh/2,width:bh,top:mid-24}} onClick={()=>p.jump(1)}
        aria-label="核对分支处的数据和控制依赖" title="检查能否跨越分支">
        <span>{p.index===0?'分支':ok?'可跨越':'受限'}</span>
        <b>{p.values.kind==='分支改值'?'a += 1':'记录事件'}</b>
      </button>
      <button type="button" className="sch-exit" style={{left:exit-14,top:mid-14}}
        title="出口 · 查看每百次的收益" aria-label="查看每百次的收益" onClick={()=>p.jump(3)}>出口</button>
      {!up&&operation(true)}{operation(false)}
    </div>
    <div className="sch-cost">
      {['原位置','当前方案'].map((text,i)=>{
        const count=i?actual:baseline
        return <div key={text}><span>{text}</span><div><motion.i initial={false} animate={{width:count+'%'}}/></div><b>{count} 拍</b></div>
      })}
    </div>
    <div className="sch-note"><span>每百次通过分支的额外开销</span>
      <b>{p.index<2?'H / C = '+h+' / '+c:'节省 '+(baseline-actual)+' 拍'}</b>
    </div>
  </>
}

const names=['LD','MUL','ADD','ST']
const operations:Operation[]=['memory','multiply','add','memory']
const ports=[0,1,2,0]

function Dial({p,ii,t,active}:{p:Stage;ii:number;t:number;active:boolean}){
  const angle=Math.max(0,t%ii)*360/ii
  const turn=((t-Math.max(0,p.previous-2))%ii)*360/ii
  return <div className="sch-dial">
    <svg viewBox="0 0 92 92" aria-hidden="true">
      <circle cx="46" cy="46" r="27" stroke="var(--sch-rail)" strokeWidth="1" fill="none"/>
      {range(ii).map(i=>{
        const a=i*2*Math.PI/ii
        return <g key={i}>
          <path d="M46 15v8" stroke="var(--sub)" transform={'rotate('+(i*360/ii)+' 46 46)'}/>
          <text x={46+39*Math.sin(a)} y={50-39*Math.cos(a)} textAnchor="middle"
            fill={active&&i===t%ii?'var(--blue)':'var(--sub)'}>{i}</text>
        </g>
      })}
      <motion.g key={t} initial={active&&p.duration?{rotate:angle-turn}:false}
        style={{transformBox:'view-box',transformOrigin:'46px 46px'}} animate={{rotate:angle,opacity:active?1:0}}>
        <circle cx="46" cy="19" r="3.5" fill="var(--blue)" stroke="var(--scene)" strokeWidth="1"/>
      </motion.g>
    </svg>
    <b>II<span> = </span><strong>{ii}</strong><span> 拍</span></b>
  </div>
}

function Software(p:Stage){
  const {n,mul,add,mode}=p.values
  const [operation,point]=useState<number|null>(null)
  const [focus,select]=useState<number|null>(null)
  const carry=mode==='上轮的和'
  const {ii,starts,earliest,total,offsets,resources,recurrence}=useMemo(
    ()=>moduloPlan(+n,+mul,+add,carry),[n,mul,add,carry])
  const t=p.index-2, final=t>=total, active=t>=0&&!final
  const delayed=offsets[3]!==earliest, trial=t===-2&&delayed
  const lengths=[2,+mul,+add,1]
  const go=(s:number)=>p.jump(s+2)
  const tracks=starts.map((times,i)=>({
    text:'i='+i,start:times[0],lit:t>=times[0]&&t<=times[3],picked:i===focus,
    title:'第 '+i+' 轮 · 从时刻 '+times[0]+' 开始，在时刻 '+times[3]+' 写回',
  }))
  const head=t===-2?(trial?'LD 与 ST 争用槽 0':'由资源和递推确定 II'):
    t===-1?(delayed?'ST 偏移 '+earliest+' → '+offsets[3]:'访存槽互不冲突'):
      final?'总用时 '+total+' 拍':p.frames[p.index].title
  return <>
    <Head p={p}><b>{head}</b>
      {active?<span>已启动 {starts.filter(r=>r[0]<=t).length} 轮 · 写回 {starts.filter(r=>r[3]<=t).length} 轮</span>:
        final?<span>逐轮执行需 {(earliest+1)*+n} 拍</span>:<span>每拍每条通路最多发射一条</span>}
    </Head>
    <div className="sch-modulo">
      <div className="sch-period">
        <Dial p={p} ii={ii} t={t} active={active}/>
        <span>访存 ≥ {resources}</span>
        <span>{carry?'递推 ≥ '+recurrence:'无递推限制'}</span>
      </div>
      <div className="sch-map">
        <div className="sch-units"><b>模槽</b><span>访存</span><span>乘法</span><span>加法</span></div>
        <div className="sch-ports" style={{'--sch-ii':ii} as CSSProperties}>
          <div className="sch-residue">{range(ii).map(r=>
            <button key={r} type="button" aria-current={active&&t%ii===r?'step':undefined}
              title={'跳到槽 '+r+' 对应的时刻'} onClick={()=>{
                const time=t+1+(r-(t+1)%ii+ii)%ii
                go(t<0||time>=total?r:time)
              }}>{r}</button>)}</div>
          <div className="sch-boardwise">
            <motion.div className="sch-mod-stripe" key={Math.floor(t/ii)} initial={false}
              animate={{opacity:active?1:0,left:pct(Math.max(0,t%ii),ii)}}/>
            {offsets.map((offset,j)=>{
              const slot=(trial&&j===3?earliest:offset)%ii
              const conflict=trial&&ports[j]===0
              const k=starts.findIndex(row=>row[j]===t)
              const next=starts.find(row=>row[j]>t)?.[j]??starts[0][j]
              const target=conflict&&j===3?1:next+2
              const chip=names[j]+(k>=0?k:'')
              const hint=chip+' · 偏移 '+(trial&&j===3?earliest:offset)+'，占用槽 '+slot
              return <motion.button key={j} className="sch-reserve" type="button" title={hint}
                aria-label={hint+'，'+(target===1?'查看冲突解决办法':'定位到时刻 '+next)}
                data-op={conflict?'stall':operations[j]} data-live={k>=0}
                data-picked={operation===j} {...probe(j,point)}
                initial={false} onClick={()=>p.jump(target)}
                style={{top:ports[j]*28}}
                animate={{left:pct(slot+(conflict&&j===3 ? .5 : 0),ii),width:pct(conflict ? .5 : 1,ii)}}>
                <b>{chip}</b>
                {k<0&&<span>+{trial&&j===3?earliest:offset}</span>}
              </motion.button>
            })}
          </div>
        </div>
      </div>
    </div>
    <Timeline p={p} tracks={tracks} cols={total} stepOffset={2} rowHeight={28} minCell={29}
      labelWidth={48} axis="时刻" select={select}>
      {starts.map((times,i)=><div className="sch-layer" key={i} data-picked={i===focus} {...probe(i,select)}>
        {times.map((s,j)=>{
          const start=trial&&j===3?s-1:s
          const title=names[j]+i+' · 时刻 '+start+(trial&&j===3?' 试排':' 发射')+'，耗时 '+lengths[j]+' 拍'
          return <Block key={j} row={i} duration={lengths[j]} start={start} cols={total} t={t}
            title={title} op={trial&&j===3?'stall':operations[j]} text={names[j]}
            group={j} match={operation===j} select={point}
            go={()=>trial&&j===3?p.jump(1):go(s)}/>
        })}
        {delayed&&!trial&&<Delay row={i} start={times[3]-1} cols={total} duration={1} t={t}
          text="等" title="让出槽 0 给加载，存储推迟一拍" go={go}/>}
        {carry&&i>0&&<span className="sch-carry" data-hot={times[2]===t}
          style={{top:i*28,left:pct(times[2]-ii+(+add)-.33,total),width:pct(ii-(+add)+.66,total)}}/>}
      </div>)}
    </Timeline>
    <div className="sch-note">
      {final?<b>首轮 {offsets[3]+1} + {+n-1} × {ii} = {total} 拍</b>:
        <><span>第 i 轮从 i × {ii} 开始</span>
          {carry&&<span><i className="sch-swatch sch-sw-carry"/>传递上轮的和</span>}
          {delayed&&<span><i className="sch-swatch sch-sw-delay"/>访存冲突</span>}
        </>}
    </div>
  </>
}
