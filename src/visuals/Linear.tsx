import { useEffect, useId, useLayoutEffect, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { coord, det, dot, inequality, linearState, nearestProbe, nonzero, probes, type LinearState, type Pair } from '@/lab/linear'
import type { VisualProps } from './types'
import './Linear.css'

const C = 184
const R = 141
const turn = 2*Math.PI
const origin: Pair = [C,C]
const ease = [.26,.76,.24,1] as const
const unit = (angle:number):Pair => [Math.cos(angle),Math.sin(angle)]
const bearing = ([x,y]:Pair) => Math.atan2(y,x)
const positive = (angle:number) => (angle % turn+turn) % turn
const shortest = (angle:number) => Math.atan2(Math.sin(angle),Math.cos(angle))
const degrees = (angle:number) => Number((angle*180/Math.PI).toFixed(2))+'°'
const point = (v:Pair, distance:number, side=0): Pair => {
  const [x,y] = v
  const n = Math.hypot(x,y) || 1
  return [C + (x*distance+y*side)/n, C + (-y*distance+x*side)/n]
}
const line = (a:Pair, b:Pair) => 'M '+a.join(' ')+' L '+b.join(' ')
const polygon = (points: Pair[]) => 'M '+points.map(p => p.join(' ')).join(' L ')+' Z'
const ticks = Array.from({length:72},(_,i) => unit(i*Math.PI/36))
const round = (v:number) => String(v).replace('-','−')
const ink = (color:string) => 'var(--'+color+')'

// Move only the clipping edge. Every mathematical boundary stays at the origin.
function halfPlane(row:Pair, used:boolean) {
  const v:Pair = nonzero(row) ? row : [1,0]
  const r = R+4
  const offset = used && nonzero(row) ? 0 : -r
  return polygon([point(v,offset,-r),point(v,r,-r),point(v,r,r),point(v,offset,r)])
}

// Keep the arrow attached to the origin as it sweeps the shorter arc. An
// interrupted transition resumes at the actual bearing, including across 0°.
function useNeedle(pair:Pair|undefined, size:number, side:number, duration:number) {
  const present = !!pair && nonzero(pair)
  const target = present ? bearing(pair) : 0
  const length = present ? size : 0
  const angle = useMotionValue(target)
  const radius = useMotionValue(length)
  const offset = useMotionValue(side)
  useLayoutEffect(() => {
    const current = angle.get()
    const destination = !radius.get() ? target : present ? current + shortest(target-current) : current
    if (!duration) {
      angle.jump(target)
      radius.jump(length)
      offset.jump(side)
      return
    }
    if (radius.get() === 0) angle.jump(target)
    const timing = {duration,ease}
    const rotation = Math.abs(angle.get()-destination)>.00001 ? animate(angle,destination,timing) : null
    const travel = radius.get()!==length ? animate(radius,length,timing) : null
    const label = offset.get()!==side ? animate(offset,side,timing) : null
    return () => {rotation?.stop();travel?.stop();label?.stop()}
  },[target,length,side,duration,present,angle,radius,offset])
  return {angle,radius,offset}
}
type Needle = ReturnType<typeof useNeedle>

function Arrow({needle, name, color}: {needle:Needle; name?:string; color:string}) {
  const {angle,radius,offset} = needle
  const path = useTransform(() => {
    const v = unit(angle.get()), len = radius.get()
    const s = Math.min(len/18,1), neck = len-11*s
    return polygon([point(v,0,-1.5*s),point(v,neck,-1.5*s),point(v,neck-2*s,-5*s),
      point(v,len),point(v,neck-2*s,5*s),point(v,neck,1.5*s),point(v,0,1.5*s)])
  })
  const label = useTransform(() => point(unit(angle.get()),radius.get()-15,offset.get()))
  const x = useTransform(label,p => p[0])
  const y = useTransform(label,p => p[1])
  const opacity = useTransform(radius,[0,28,60],[0,0,1])
  return <g color={ink(color)}>
    <motion.path d={path} fill="currentColor" className="lin-arrow"/>
    <motion.text x={x} y={y} style={{opacity}} className="lin-letter"
      textAnchor="middle" dominantBaseline="central" fill="currentColor">{name}</motion.text>
  </g>
}

function Angle({first,second,between}: {first:Needle;second:Needle;between:boolean}) {
  const path = useTransform(() => {
    const from = between ? first.angle.get() : 0
    const to = between ? second.angle.get() : first.angle.get()
    const sweep = between ? shortest(to-from) : positive(to)
    const size = between ? Math.min(first.radius.get(),second.radius.get()) : first.radius.get()
    const radius = Math.min(42,size*.55)
    if (radius<2 || Math.abs(sweep)<.001 || turn-sweep<.001) return 'M '+origin.join(' ')
    if (Math.abs(Math.abs(sweep)-Math.PI/2)<.001) {
      const a = point(unit(from),radius*.4), b = point(unit(to),radius*.4)
      return line(a,[a[0]+b[0]-C,a[1]+b[1]-C])+' L '+b.join(' ')
    }
    const a = point(unit(from),radius), b = point(unit(to),radius)
    const arc = 'M '+a.join(' ')+' A '+radius+' '+radius+' 0 '+(Math.abs(sweep)>Math.PI ? 1 : 0)+' '+(sweep>0 ? 0 : 1)+' '+b.join(' ')
    if (between || sweep<.45 || radius<30) return arc
    const base = unit(to-.28)
    return arc+' '+line(point(base,radius-2.8),point(unit(to-.13),radius))+' L '+point(base,radius+2.8).join(' ')
  })
  return <motion.path d={path} fill="none" stroke="var(--body)" strokeWidth="1.4" strokeLinecap="round"/>
}

function Scale() {
  return <>
    <circle cx={C} cy={C} r={R} fill="none" stroke="var(--sub)" strokeWidth="1" strokeOpacity=".55"/>
    {ticks.map((v,i) => {
      if (i%18===0) return null
      const major = i%9===0
      const [x,y] = point(v,R+26)
      return <g key={i}>
        <path d={line(point(v,R+1.5),point(v,R+(major ? 10 : i%3===0 ? 7 : 4.5)))}
          stroke="var(--sub)" strokeOpacity={major ? .85 : .48} strokeWidth={major ? 1.45 : 1}/>
        {major && <text x={x} y={y} className="lin-degrees" dominantBaseline="central">{i*5}°</text>}
      </g>
    })}
    <path d={'M 17 '+C+' H 343 M '+C+' 351 V 24'} stroke="var(--sub)" strokeWidth="1.25" fill="none"/>
    <path d="M 335 180 L 345 184 L 335 188 L 337 184 Z M 180 32 L 184 22 L 188 32 L 184 30 Z" fill="var(--sub)"/>
    {[-1,-.5,.5,1].map(t => <path key={t}
      d={'M '+(C+t*R)+' '+(C-3.5)+' v 7 M '+(C-3.5)+' '+(C+t*R)+' h 7'}
      stroke="var(--sub)" strokeWidth="1.25"/>)}
    <text x={358} y={189} className="lin-axis">x</text>
    <text x={C+16} y={23} className="lin-axis">y</text>
  </>
}

function Plane({state, vectors, names, colors, duration, inspect, probing}: {
  state:LinearState; vectors:Pair[]; names:string[]; colors:string[]; duration:number; inspect:number; probing:boolean
}) {
  const prefix = useId()
  const id = (k:string) => prefix+'-linear-'+k
  const ref = (k:string) => 'url(#'+id(k)+')'
  const {rows,count,cone,phase} = state
  const active = phase === 'cut' ? count-1 : -1
  const focus = inspect>=0 ? inspect : active
  const timing = {duration,ease}
  const [u,v] = vectors
  const area = v && u ? det(u,v) : 0
  const close = v && u && dot(u,v)>0 && Math.abs(area) < .3*dot(u,v)
  const side = area<0 ? -1 : 1
  const first = useNeedle(u,close ? 78 : 124,side*16,duration)
  const second = useNeedle(v,124,-side*16,duration)
  const tip = probing ? point(u,124) : origin
  const fan = rows.reduce((children,_,i) =>
    <g clipPath={ref('clip'+i)}>{children}</g>,
    <g>
      <circle cx={C} cy={C} r={R} fill="var(--blue)" opacity=".085"/>
      <circle cx={C} cy={C} r={R-1.5} stroke="var(--blue)" strokeWidth="3" fill="none"/>
    </g>)
  return <svg viewBox={'0 0 '+2*C+' '+2*C} className="lin-plot" aria-hidden="true">
    <defs>
      <pattern id={id('cut')} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <path d="M 0 0 V 7" stroke="var(--sub)" strokeWidth="1.2" strokeOpacity=".34"/>
      </pattern>
      <clipPath id={id('disk')}><circle cx={C} cy={C} r={R}/></clipPath>
      {rows.map((r,i) => <clipPath id={id('clip'+i)} key={i}>
        <motion.path initial={false} animate={{d:halfPlane(r,i<count)}} transition={timing}/>
      </clipPath>)}
    </defs>
    <g clipPath={ref('disk')}>
      {active>=0 && nonzero(rows[active]) && rows.slice(0,active).reduce((children,_,i) =>
        <g clipPath={ref('clip'+i)}>{children}</g>,
        <motion.path key={active} initial={duration ? {opacity:0} : false} animate={{opacity:1}} transition={timing}
          d={halfPlane([-rows[active][0],-rows[active][1]],true)} fill={ref('cut')}/>)}
      {fan}
      {[-.5,.5].map(t => <path key={t} d={'M '+(C+t*R)+' 0 V 368 M 0 '+(C+t*R)+' H 368'}
        stroke="var(--sub)" strokeOpacity=".19" strokeWidth=".9" fill="none"/>)}
    </g>
    <Scale/>
    {rows.map((r,i) => nonzero(r) && i!==focus && <path key={i}
      d={line(point(r,0,-R),point(r,0,R))} stroke="var(--sub)" strokeOpacity={i<count ? .67 : .48}
      strokeWidth="1.25" strokeDasharray={i<count ? '5 4' : '2 5'}/>)}
    {focus>=0 && nonzero(rows[focus]) && <g stroke="var(--blue)">
      <motion.path key={focus} d={line(point(rows[focus],0,-R),point(rows[focus],0,R))}
        strokeWidth="1.85" initial={duration && inspect<0 ? {pathLength:0} : false}
        animate={{pathLength:1}} transition={timing}/>
      {[-.81,-.64,.64,.81].map(s => <path key={s} d={line(point(rows[focus],0,s*R),point(rows[focus],6,s*R))}
        strokeWidth="1.5"/>)}
    </g>}
    {cone.rays.map(t => {
      const [cx,cy] = point(t,R)
      return <motion.g key={t.join(',')} initial={duration ? {opacity:0} : false} animate={{opacity:1}} transition={timing}>
        <motion.path d={line(origin,[cx,cy])} stroke="var(--blue)" strokeWidth={cone.basis.length===1 ? 3.5 : 1.55}
          initial={duration ? {pathLength:0} : false} animate={{pathLength:1}} transition={timing}/>
        <circle cx={cx} cy={cy} r="4.5" fill="var(--blue)" stroke="var(--paper)" strokeWidth="1.6"/>
      </motion.g>
    })}
    {probing && <g stroke={ink(colors[0])} strokeWidth="1.25" strokeDasharray="3 3" fill="none">
      <path d={line([tip[0],C],tip)+' L '+C+' '+tip[1]}/>
      <circle cx={tip[0]} cy={tip[1]} r="4" fill="var(--paper)" strokeDasharray="none"/>
    </g>}
    {u && nonzero(u) && <Angle first={first} second={second} between={!!v}/>}
    <Arrow needle={second} name={names[1]} color={colors[1] ?? 'ink'}/>
    <Arrow needle={first} name={names[0]} color={colors[0] ?? 'blue'}/>
    <motion.circle cx={C} cy={C} initial={false} animate={{r:cone.basis.length ? 3.6 : 6}}
      transition={timing} fill={cone.basis.length ? 'var(--ink)' : 'var(--blue)'} stroke="var(--paper)" strokeWidth="1.5"/>
    {!cone.basis.length && <text x={C-15} y={C+20} className="lin-letter" fill="var(--ink)" textAnchor="middle">0</text>}
  </svg>
}

function Formula({row:[a,b]}:{row:Pair}) {
  const factor = (n:number) => Math.abs(n)===1 ? '' : Math.abs(n)
  return <span className="lin-form">
    <span>
      {a!==0 && <>{a<0 && '−'}{factor(a)}<i>x</i></>}
      {b!==0 && <>{a!==0 ? (b<0 ? ' − ' : ' + ') : (b<0 ? '−' : '')}{factor(b)}<i>y</i></>}
      {!a && !b && '0'}
    </span>
    <span>≥ 0</span>
  </span>
}

function Coordinates({vectors, names, colors, output, duration}: {
  vectors:Pair[]; names:string[]; colors:string[]; output:boolean; duration:number
}) {
  const layout = {layout:duration ? 'position' : false,layoutDependency:output,transition:{duration:duration*.8}} as const
  return <div className="lin-output">
    {output && <span><i>B</i> =</span>}
    {vectors.length ? <div className={output ? 'lin-matrix' : 'lin-vectors'} role="group"
      aria-label={vectors.map((v,i) => names[i]+' = '+coord(v)).join('，')}>
      {vectors.map(([x,y],i) => <div key={i} style={{color:ink(colors[i])}}>
        {!output && <span><i>{names[i]}</i> = (</span>}
        <motion.span {...layout}>{round(x)}</motion.span>
        {!output && <span>, </span>}
        <motion.span {...layout}>{round(y)}</motion.span>
        {!output && <span>)</span>}
      </div>)}
    </div> : <span>{output ? '0 × 2 空矩阵' : '(0, 0)'}</span>}
  </div>
}

function Instrument({state, props}: {state:LinearState; props:VisualProps}) {
  const {index,frames,playing,pause,jump,reduced,speed} = props
  const [selection,select] = useState<{state:LinearState; position:number}|null>(null)
  const [hover,track] = useState<{state:LinearState;row:number;column:number}|null>(null)
  useEffect(() => { select(null);track(null) },[index,frames])
  useEffect(() => { if (playing) {select(null);track(null)} },[playing])
  const {rows,count,phase,cone} = state
  const probing = !playing && selection?.state === state
  const position = probing ? selection.position : nearestProbe(state.vectors[0] ?? [1,0])
  const vectors = probing ? [probes[position]] : state.vectors
  const trial = probing || phase === 'cut'
  const names = trial ? ['z'] : ['u','v'].slice(0,vectors.length)
  const rejected = trial ? rows.findIndex((r,i) => i<count && dot(r,vectors[0])<0) : -1
  const colors = trial ? [rejected<0 ? 'blue' : 'orange'] : ['blue',phase === 'collinear' ? 'orange' : 'ink']
  const duration = reduced || probing ? 0 : .64/speed
  const [u,v] = vectors
  const measure = v ? '夹角 '+degrees(Math.atan2(Math.abs(det(u,v)),dot(u,v))) :
    u && nonzero(u) ? '方向角 '+degrees(positive(bearing(u))) : ''
  const inspect = !playing && hover?.state === state ? hover.row : -1
  const column = hover?.column && v ? 1 : 0
  const operand = vectors[column]
  const note = probing ? (!count ? '尚未加约束' : rejected<0 ? '通过已用约束' : '未过第 '+(rejected+1)+' 行') : state.note
  const pick = (p:number) => {
    if (playing) pause()
    track(null)
    select({state,position:(p+probes.length)%probes.length})
  }
  function drag(event:PointerEvent<HTMLDivElement>) {
    const target = event.currentTarget
    if (event.type === 'pointerdown') {
      if (event.button !== 0 || !event.isPrimary) return
      target.setPointerCapture(event.pointerId)
      target.focus({preventScroll:true})
    } else if (!target.hasPointerCapture(event.pointerId)) return
    const rect = target.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width/2
    const y = rect.top + rect.height/2 - event.clientY
    if (Math.hypot(x,y)>5) pick(nearestProbe([x,y]))
  }
  function key(event:KeyboardEvent<HTMLDivElement>) {
    const next: Record<string,number> = {ArrowUp:position+1,ArrowRight:position+1,ArrowDown:position-1,ArrowLeft:position-1,
      Home:0,End:probes.length-1,PageUp:position+10,PageDown:position-10,Enter:position,' ':position}
    if (event.key === 'Escape' && probing) select(null)
    else if (Object.hasOwn(next,event.key)) pick(next[event.key])
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return <div className="lin-lab" data-reduced={reduced}>
    <div className="lin-layout">
      <div className="lin-disk" data-pan="" role="slider" tabIndex={0} aria-label="试探整数向量的方向"
        aria-valuemin={0} aria-valuemax={probes.length-1} aria-valuenow={position}
        aria-valuetext={'向量 '+coord(probes[position])+(probing ? '，'+measure+'，'+note : '，按方向键开始试探')}
        title="拖动或按方向键试探。从 x 轴正向逆时针量取方向角，按 Esc 结束" onKeyDown={key}
        onPointerDown={drag} onPointerMove={drag}>
        <Plane state={state} vectors={vectors} names={names} colors={colors}
          duration={duration} inspect={inspect} probing={probing}/>
      </div>
      <div className="lin-panel">
        <div className="lin-status">
          {inspect>=0 && operand ? <span className="lin-product">
            {coord(rows[inspect])} · <b style={{color:ink(colors[column])}}>{coord(operand)}</b> = {round(dot(rows[inspect],operand))}
          </span> : <>
            <strong>{cone.shape}</strong>
            <span>已用 {count} / {rows.length} 行</span>
          </>}
        </div>
        <div className="lin-constraints">
          <div className="lin-row lin-head">
            <span className="lin-index"><i>i</i></span><span className="lin-form">约束</span>
            {names.map((n,j) => <b key={j}><i>A</i><i style={{color:ink(colors[j])}}>{n}</i></b>)}
          </div>
          {rows.map((r,i) => {
            const current = phase==='cut' && i===count-1
            const pending = i>=count && phase!=='initial'
            const focus = i===inspect
            const trace = (column=0) => track({state,row:i,column})
            return <button type="button" key={i} className={'lin-row'+(current ? ' lin-current' : pending ? ' lin-pending' : '')}
              onClick={() => {track(null);select(null);jump(i+1)}}
              title={'查看加入第 '+(i+1)+' 行后的交集'+(v ? '，左右键切换点积' : '')}
              onPointerEnter={e => {if(e.pointerType!=='touch') trace()}} onPointerLeave={() => track(null)}
              onFocus={() => trace()} onBlur={() => track(null)} data-focus={focus || undefined}
              onKeyDown={e => {
                if (!v || playing || (e.key!=='ArrowLeft' && e.key!=='ArrowRight')) return
                e.preventDefault()
                e.stopPropagation()
                trace(e.key==='ArrowRight' ? 1 : 0)
              }}
              aria-label={'第 '+(i+1)+' 行，'+inequality(r)+vectors.map((v,j) => '，与 '+names[j]+' 点积为 '+dot(r,v)).join('')+'。查看本步'}
              aria-current={current ? 'step' : undefined}>
              <span className="lin-index">{i+1}</span>
              <Formula row={r}/>
              {vectors.map((v,j) => {
                const d = dot(r,v)
                return <b key={j} className={d<0 && !pending ? 'lin-failed' : ''} data-traced={focus && column===j || undefined}
                  onPointerEnter={e => {if(e.pointerType!=='touch') trace(j)}}
                  onPointerLeave={e => {if(e.pointerType!=='touch' && e.currentTarget.parentElement?.matches(':hover')) trace()}}>
                  {round(d)}
                </b>
              })}
            </button>
          })}
        </div>
        <div className="lin-proof">
          <Coordinates vectors={vectors} colors={colors} names={names} duration={duration} output={phase==='result' && !probing}/>
          <span className={rejected>=0 || (!probing && phase==='collinear') ? 'lin-caution' : ''}>
            {note}{measure && <small>{measure}</small>}
          </span>
        </div>
        <div className="lin-probe">
          <button type="button" onClick={() => probing ? select(null) : pick(position)} aria-pressed={probing}
            title={probing ? '恢复本步的向量' : '拖动圆盘或用方向键试验各个约束'}>
            {probing ? '结束试探' : '试探方向'}
          </button>
          {probing ? <div>
            <button type="button" title="顺时针一个方向" onClick={() => pick(position-1)}>顺时针</button>
            <button type="button" title="逆时针一个方向" onClick={() => pick(position+1)}>逆时针</button>
          </div> : <small>箭头仅示方向</small>}
        </div>
      </div>
    </div>
  </div>
}

export default function Linear(props: VisualProps) {
  const state = linearState(props.fig)
  return props.id === 'B.1' && state ? <Instrument props={props} state={state}/> : props.fallback
}
