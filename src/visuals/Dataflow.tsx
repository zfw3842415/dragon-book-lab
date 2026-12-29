import { Fragment, useId, useLayoutEffect, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import type { OptimizationView } from '@/lab/advanced/optimization'
import type { Figure } from '@/lab/model'
import type { VisualProps } from './types'
import { useBoardWidth } from './useBoardWidth'
import './Dataflow.css'

type Study<K extends OptimizationView['id']> = Extract<OptimizationView, {id:K}>
type Draw<K extends OptimizationView['id']> = {d:Study<K>; p:VisualProps; w:number; t:number}
type Pt = [number,number]
type Curve = [Pt,Pt,Pt,Pt]
const blue='var(--blue)', ink='var(--body)', amber='var(--orange)'
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n))
const series=(n:number)=>Array.from({length:n},(_,i)=>i)
const setOf=(xs:string[])=>xs.length?'{'+xs.join(',')+'}':'∅'
const asFact=(s:string)=>s==='∅'?[]:[...s]
const place=([left,top]:Pt,width?:number,height?:number):CSSProperties=>({left,top,width,height})
const at=(a:Pt,b:Pt,f:number):Pt=>[a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1])]
const line=(a:Pt,b:Pt):Curve=>[a,at(a,b,1/3),at(a,b,2/3),b]
const cubic=([a,b,c,d]:Curve)=>`M${a} C${b} ${c} ${d}`
function onCurve([a,b,c,d]:Curve,f:number):Pt {
  return at(at(at(a,b,f),at(b,c,f),f),at(at(b,c,f),at(c,d,f),f),f)
}

function readView(fig?:Figure) {
  return (fig as (Figure & {optimizationView?:OptimizationView})|undefined)?.optimizationView
}
function useChoice(p:VisualProps) {
  const [pick,setPick]=useState<string>()
  useLayoutEffect(()=>setPick(undefined),[p.index])
  return [pick,(key:string)=>{p.pause();setPick(current=>key===current?undefined:key)}] as const
}
function caption(p:VisualProps) {return 'caption' in p.fig?p.fig.caption:undefined}
function footer(p:VisualProps) {return 'footer' in p.fig?p.fig.footer:undefined}

export default function Dataflow(p:VisualProps) {
  const d=readView(p.fig)
  if(!d||d.id!==p.id)return p.fallback
  return <Surface key={p.id+JSON.stringify(p.values)} p={p} d={d}/>
}

function Surface({p,d}:{p:VisualProps;d:OptimizationView}) {
  const {ref,width:w}=useBoardWidth(760)
  const t=p.reduced?0:1/clamp(p.speed||1,.5,3)
  const opts={p,w,t}
  function illustration(){
    switch(d.id){
      case '9.1':return <Numbering {...opts} d={d}/>
      case '9.2':return <Transfers {...opts} d={d}/>
      case '9.3':return <Lattice {...opts} d={d}/>
      case '9.4':return <Constants {...opts} d={d}/>
      case '9.5':return <Placement {...opts} d={d}/>
      case '9.6':return <Dominance {...opts} d={d}/>
      case '9.7':return <Region {...opts} d={d}/>
      case '9.8':return <Affine {...opts} d={d}/>
      default:return p.fallback
    }
  }
  return <div className="d9" data-static={!t||undefined} style={{'--d9-t':`${.32*t}s`} as CSSProperties} ref={ref}>
    {w>0&&illustration()}
  </div>
}

function Plot({w,h,children}:{w:number;h:number;children:ReactNode}){
  return <div className="d9-plot" style={{width:w,height:h}}>{children}</div>
}
function Lines({children}:{children:ReactNode}){
  return <svg className="d9-lines" width="100%" height="100%" aria-hidden="true">{children}</svg>
}

// Sample a Bézier in diagram coordinates so the carried value remains upright,
// including along the backwards edge of the loop and multi-edge lattice paths.
function Packet({points,color,t,label,delay=0,duration=.64}:{
  points:Pt[];color:string;t:number;label?:string;delay?:number;duration?:number
}){
  if(!t||points.length<2)return null
  const width=10+(label?.length??0)*7.4
  return <motion.g initial={{x:points[0][0],y:points[0][1],opacity:0}}
    animate={{x:points.map(a=>a[0]),y:points.map(a=>a[1]),opacity:[0,1,1,0]}}
    transition={{duration:duration*t,delay:delay*t,ease:points.length>6?'linear':'easeInOut',
      opacity:{duration:duration*t,delay:delay*t,times:[0,.12,.84,1]}}}>
    {label?<><rect x={-width/2} y={-10} width={width} height={20} rx={3} fill="var(--scene)"/>
      <text textAnchor="middle" y={4} fill={color} className="d9-packet">{label}</text></>:
      <circle r="3.8" fill={color} stroke="var(--scene)" strokeWidth="1.4"/>}
  </motion.g>
}
type WireProps={path:Curve; t:number; active?:boolean; label?:string; color?:string; weight?:number; delay?:number; arrow?:boolean; dashed?:boolean; pulse?:boolean}
function Wire({path,t,active=false,label,color=blue,weight=1.15,delay=0,arrow=true,dashed=false,pulse=true}:WireProps){
  const marker='d9-arrow-'+useId().replace(/:/g,'')
  const stroke=active?color:'var(--d9-wire)'
  return <>
    {arrow&&<defs><marker id={marker} refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8">
      <path d="M1 1L7 4L1 7" fill="none" stroke={stroke} strokeWidth={active?1.65:1.25} strokeLinecap="round"/>
    </marker></defs>}
    <path d={cubic(path)} stroke={stroke} strokeWidth={active?weight+.45:weight} fill="none" strokeLinecap="round"
      markerEnd={arrow?`url(#${marker})`:undefined} strokeDasharray={dashed?'4 4':undefined}/>
    {active&&!!t&&pulse&&<Packet points={series(21).map(i=>onCurve(path,(1-Math.cos(Math.PI*i/20))/2))}
      t={t} color={color} label={label} delay={delay}/>}
  </>
}

function Head({children,aside}:{children:ReactNode;aside?:ReactNode}){
  return <div className="d9-head"><strong>{children}</strong>{aside&&<span>{aside}</span>}</div>
}
function Hint({children}:{children:ReactNode}){
  return <div className="d9-hint">{children}</div>
}
function Info({children}:{children:ReactNode}){
  return <div className="d9-info">{children}</div>
}
// Keep the current result next to its graph on phones. The table stays
// mounted, so closing the derivation preserves any pinned fact.
function Inspector({w,p,label,result,className='',children}:{
  w:number;p:VisualProps;label:string;result:string;className?:string;children:ReactNode
}){
  const [open,toggle]=useState(false)
  const id=useId()
  const table=<div className={'d9-side '+className}>{children}</div>
  if(w>=550)return table
  return <div className="d9-inspector">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>{p.pause();toggle(!open)}}>
      <span>{label}</span>
      <motion.code key={result} initial={p.reduced?false:{y:-3,opacity:.48}} animate={{y:0,opacity:1}}
        transition={{duration:p.reduced?0:.2}}>{result}</motion.code>
      <ChevronDown size={16} aria-hidden/>
    </button>
    <div className="d9-drawer" id={id} inert={!open} aria-hidden={!open}><div>{table}</div></div>
  </div>
}
function split(w:number,min:number,inspector:number) {
  const side=w>=min
  const detail=side?clamp(w*.37,inspector,342):w
  const chart=side?w-detail-22:Math.min(530,w)
  return {chart,style:{gridTemplateColumns:side?`${chart}px minmax(0,1fr)`:'minmax(0,1fr)',
    '--d9-divider':side?'0 0 0 1px':'1px 0 0','--d9-padding':side?'0 0 0 18px':'12px 0 0'} as CSSProperties}
}

type FlowBlock=Study<'9.2'>['blocks'][number]
type SourceSet={name:string; values:string[]}

function FactSet({values,trace}:{values:string[];trace?:string}){
  if(!values.length)return <>∅</>
  return <>{'{'}{values.map((v,i)=><Fragment key={v}>
    {i>0&&','}<span data-mark={v===trace||undefined}>{v}</span>
  </Fragment>)}{'}'}</>
}

// A column is one fact throughout a transfer. The stroke starts at the
// contributing predecessor, stops at a failed meet or a kill, and can start
// again at a generator. Empty source rows never acquire membership in transit.
const rowPitch=(sourceCount:number)=>174/(sourceCount+4)
function FactTrace({fact,sources,block,t,emphasized}:{
  fact:string;sources:SourceSet[];block:FlowBlock;t:number;emphasized:boolean
}){
  const first=sources.findIndex(s=>s.values.includes(fact))
  const meet=block.meet.includes(fact)
  const kill=block.kill.includes(fact), gen=block.gen.includes(fact)
  const survives=block.value.includes(fact)
  const join=sources.length, output=join+3
  const pitch=rowPitch(join)
  const y=(row:number)=>pitch*(row+.5)
  const bottom=y(output)
  const color=emphasized?blue:ink
  const lineColor=emphasized?blue:'var(--d9-flow)'
  const drop=kill&&meet||first>=0&&!meet
  function stem(from:number,to:number,delay:number,duration:number,loses=false) {
    return <motion.line x1={13} x2={13} y1={y(from)} initial={t?{y2:y(from)}:false}
      animate={{y2:y(to)}} transition={{delay:delay*t,duration:duration*t,ease:[.22,.5,.36,1]}}
      stroke={loses?amber:lineColor} strokeWidth={emphasized?1.9:1.2} strokeDasharray={loses?'2 3':undefined}/>
  }
  return <svg width={26} height={(output+1)*pitch} aria-hidden="true">
    {first>=0&&stem(first,join,.15,.35,!meet)}
    {meet&&stem(join,kill?join+1:gen?join+2:output,.51,kill ? .18 : .46,kill)}
    {gen&&stem(join+2,output,.76,.24)}
    {sources.map((s,i)=>{
      const has=s.values.includes(fact)
      return <circle key={s.name} cx={13} cy={y(i)} r={has?3.2:1.45}
        fill={has?color:'var(--d9-wire)'} stroke={has?'none':'var(--scene)'} strokeWidth="1"/>
    })}
    {meet?<motion.circle cx={13} cy={y(join)} fill="var(--scene)" stroke={color} strokeWidth="1.65"
      initial={t?{r:0}:false} animate={{r:4}} transition={{delay:.43*t,duration:.14*t}}/>:
      first>=0?<path d={`M8 ${y(join)}h10`} stroke={amber} strokeWidth="1.7"/>:
      <circle cx={13} cy={y(join)} r={1.4} fill="var(--d9-wire)"/>}
    {kill&&<motion.path d={`M9 ${y(join+1)-4}l8 8m-8 0l8-8`} stroke={drop?amber:'var(--sub)'}
      initial={t&&drop?{pathLength:0}:false} animate={{pathLength:1}} transition={{delay:.61*t,duration:.17*t}} strokeWidth="1.8"/>}
    {gen&&<g>
      <circle cx={13} cy={y(join+2)} r={6} fill="var(--scene)"/>
      <motion.path d={`M8 ${y(join+2)}h10m-5-5v10`} stroke={blue}
        initial={t?{pathLength:0}:false} animate={{pathLength:1}} transition={{delay:.61*t,duration:.16*t}} strokeWidth="1.8"/>
    </g>}
    {survives&&<rect width="26" height="21" y={bottom-11} fill="var(--scene)"/>}
    <motion.g initial={t&&survives?{y:-6,opacity:0}:false} animate={{y:0,opacity:1}}
      transition={{delay:.86*t,duration:.22*t}}>
      <text x={13} y={bottom+4.5} textAnchor="middle" fill={survives?blue:'var(--d9-wire)'}>{survives?fact:'·'}</text>
    </motion.g>
  </svg>
}

function Transfers({d,p,t,w}:Draw<'9.2'>) {
  const [pick,choose]=useChoice(p)
  const [pin,setPin]=useState<string>()
  const [hot,setHot]=useState<string>()
  const trace=hot??pin
  const {chart:g,style}=split(w,580,251)
  const {blocks,focus,phase,live,available}=d
  const selected=pick==null?focus:Number(pick)
  const block=blocks[selected]
  const preview=phase==='start'||(phase==='step'&&selected!==focus)
  const stable=phase==='fixed'
  const packet=(i:number)=>live?blocks[i].input:blocks[i].output
  const was=preview||stable?packet(selected):d.before
  const into=live?'OUT':'IN', out=live?'IN':'OUT'
  const changed=setOf(was)!==setOf(block.value)
  const facts=[...new Set(blocks.flatMap(b=>[...b.gen,...b.kill]))].sort()
  const processed=live?blocks.length-focus:focus+1
  const h=g<390?232:263, nw=Math.min(186,Math.floor((g-44)/2),Math.max(109,Math.floor(g*.39)))
  const nh=g<334?82:88, y=nh/2+6, x=nw/2+4, r=g-x
  const positions:Pt[]=[[x,y],[r,y],[r,h-y],[x,h-y]]
  const y0=y+nh/2+3,y1=h-y0
  const forks=Math.min(nw*.21,31), bend=nw<130?6:17
  const ax=x+nw/2+3,bx=r-nw/2-3
  const edges:{a:number;b:number;path:Curve;label?:string}[]=[
    {a:0,b:1,path:[[ax,y+28],[ax+(bx-ax)*.47,y+28],[bx-(bx-ax)*.47,y+7],[bx,y+7]]},
    {a:1,b:3,path:[[r-nw/2+7,y0],[r-nw/2+7,y0+16],[x+nw/2-7,y1-16],[x+nw/2-7,y1]],label:'退出'},
    {a:1,b:2,path:line([r-forks,y0],[r-forks,y1]),label:'继续'},
    {a:2,b:1,path:[[r+forks,y1],[r+forks+bend,y1-13],[r+forks+bend,y0+13],[r+forks,y0]],label:'回边'}
  ]
  const sources:SourceSet[]=block.sources.length?block.sources.map(i=>({name:blocks[i].name,values:packet(i)})):
    [{name:live?'出口':'入口',values:block.meet}]
  const join=available?'∩':'∪'
  const labels=[...sources.map(s=>[block.sources.length?s.name+'.'+out:s.name,s.values] as const),
    [(sources.length>1?join+' ':'')+into,block.meet] as const,
    [live?'− DEF':'− KILL',block.kill] as const,
    [live?'+ USE':'+ GEN',block.gen] as const,
    ['= '+out,block.value] as const]
  function explanation(f:string){
    const paths=sources.filter(s=>s.values.includes(f)).map(s=>s.name)
    if(available&&paths.length&&!block.meet.includes(f)){
      const missing=sources.filter(s=>!s.values.includes(f)).map(s=>s.name).join('、')
      return block.gen.includes(f)?`${missing} 缺少 ${f}，${block.name} 重新计算`:`${missing} 缺少 ${f}，交集舍去它`
    }
    if(block.gen.includes(f))return live?`${block.name} 读取 ${f}，入口需要它`:`${block.name} 生成 ${f}`
    if(block.meet.includes(f))return block.kill.includes(f)?
      `${block.name} 改写 ${block.statement[0]}，移去 ${f}`:`${f} 从 ${paths.join('、')} 传入，原样保留`
    if(block.kill.includes(f))return `${f} 未传入，无需实际移去`
    return `${block.name} 没有收到 ${f}，本步也未产生它`
  }
  return <div className="d9-split d9-transfer" style={style}>
    <div className="d9-map">
      <Head aside={stable?'不动点':phase==='start'?'初始化':`第 ${d.round} 轮 · ${processed}/4`}>{caption(p)}</Head>
      <Plot w={g} h={h}>
        <Lines>
          {edges.map(({a,b,path})=>{
            const source=live?b:a, target=live?a:b
            const carrying=!!trace&&packet(source).includes(trace)
            const active=target===selected
            return <Wire key={`${a}${b}/${p.index}/${selected}`} path={live?[path[3],path[2],path[1],path[0]]:path}
              t={t} active={active||carrying} color={trace&&!carrying?ink:blue} pulse={active}
              dashed={preview&&active} label={packet(source).join('·')||'∅'}/>
          })}
        </Lines>
        {edges.map(({a,b,path,label})=>label&&<motion.span key={[a,b,p.index,selected].join('/')} className="d9-wire-label"
          initial={t&&selected===(live?a:b)?{opacity:0}:false} animate={{opacity:1}} transition={{duration:.18*t,delay:.57*t}}
          style={{...place(onCurve(path,.5)),color:selected===(live?a:b)?blue:undefined}}>{label}</motion.span>)}
        {blocks.map((b,i)=>{
          const active=i===selected
          const origin=!!trace&&b.gen.includes(trace)
          return <button type="button" className="d9-pin d9-block" data-small={nw<127||undefined} style={place(positions[i],nw,nh)}
            key={b.name} aria-pressed={active} data-source={block.sources.includes(i)||undefined} data-origin={origin||undefined}
            onClick={()=>choose(String(i))} title={`检查 ${b.name} 的${live?'使用和定义':'生成和杀死集合'}`}>
            <span className="d9-stmt"><b>{b.name}</b><span>{b.statement}</span></span>
            {[b.input,b.output].map((xs,j)=><span key={j} className="d9-io" data-feed={block.sources.includes(i)&&j===(live?0:1)||undefined}>
              <small>{j?'OUT':'IN'}</small>
              <motion.span key={xs.join('|')} initial={active&&t?{y:-4,opacity:.36}:false}
                animate={{y:0,opacity:1}} transition={{duration:.25*t,delay:(live?j===0:j===1) ? .86*t : .46*t}}>
                <FactSet values={xs} trace={trace}/>
              </motion.span>
            </span>)}
          </button>
        })}
      </Plot>
      <Hint>{trace?explanation(trace):'点选基本块或事实列，追踪传递过程'}</Hint>
    </div>
    <Inspector w={w} p={p} label={preview?'试算传递表':'传递表'} result={block.name+'.'+out+' = '+setOf(block.value)}>
      <Head aside={preview?'试算':stable?'已稳定':out+(changed?' 更新':' 不变')}>
        <code>{block.name} · {block.statement}</code>
      </Head>
      <div className="d9-provenance" style={{gridTemplateColumns:`62px repeat(${facts.length}, minmax(0,1fr))`,
        '--d9-pitch':rowPitch(sources.length)+'px'} as CSSProperties}>
        <div className="d9-labels">
          <span>事实</span>
          {labels.map(([name,xs])=><code key={name} title={name+' = '+setOf(xs)}>{name}</code>)}
        </div>
        {facts.map(f=><button type="button" key={f} className="d9-column" aria-pressed={pin===f} data-lit={trace===f||undefined}
          onMouseEnter={()=>setHot(f)} onMouseLeave={()=>setHot(undefined)}
          onFocus={()=>setHot(f)} onBlur={()=>setHot(undefined)} title={explanation(f)}
          aria-label={[`追踪 ${f}`,explanation(f),...labels.filter(([,xs])=>xs.includes(f)).map(([name])=>name)].join('，')}
          onClick={()=>{p.pause();setHot(undefined);setPin(pin===f?undefined:f)}}>
          <code>{f}</code>
          <FactTrace key={p.index+'/'+selected} sources={sources} fact={f} block={block} t={t} emphasized={trace===f}/>
        </button>)}
      </div>
      <div className="d9-delta"><code>{out}</code><code><FactSet values={was} trace={trace}/></code>
        <ArrowRight size={15}/><code><FactSet values={block.value} trace={trace}/></code></div>
      <Info><code>{footer(p)}</code></Info>
    </Inspector>
  </div>
}

function Lattice({d,p,t,w}:Draw<'9.3'>) {
  const [pick,choose]=useChoice(p)
  const {must,acc,tiers,paths}=d
  const {chart:g,style}=split(w,551,244)
  const prior=pick?acc:d.prior
  const other=pick||d.other
  const op=must?'∩':'∪'
  const result=pick?[...'abc'].filter(x=>must?acc.includes(x)&&pick.includes(x):acc.includes(x)||pick.includes(x)).join('')||'∅':acc
  const h=g<380?256:283, s=clamp(g*.145,43,48), pad=s/2+5
  const pos:Record<string,Pt>={}
  tiers.forEach((tier,i)=>tier.forEach((v,j)=>{
    pos[v]=[g*(tier.length===1 ? .5 : .16+j*.34),pad+(h-2*pad)*i/3]
  }))
  // All chains share the same meet. Illuminate one shortest witness per operand,
  // including intermediate covers when two or three bits change in one step.
  const above=(a:string,b:string)=>asFact(must?b:a).every(x=>(must?a:b).includes(x))
  function chain(start:string) {
    if(!start)return []
    const out=[start]
    for(const tier of tiers.slice(tiers.findIndex(r=>r.includes(start))+1)){
      if(out.at(-1)===result)break
      const next=tier.find(v=>above(out.at(-1)!,v)&&above(v,result))
      if(next)out.push(next)
    }
    return out
  }
  const sources=[chain(prior),chain(other)]
  const edges=p.fig.kind==='graph'?p.fig.edges:[]
  const cursor=other&&!pick?p.index-1:-1
  const step=p.index+'/'+(pick??'')
  return <div className="d9-split" style={style}>
    <div className="d9-map">
      <Head aside={<code>{must?'⊆':'⊇'}</code>}>{caption(p)}</Head>
      <Plot w={g} h={h}>
        <Lines>
          {edges.map(({from,to})=>{
            const a=pos[from], b=pos[to]
            const length=Math.hypot(a[0]-b[0],a[1]-b[1])
            const index=sources.findIndex(r=>r.some((v,i)=>v===from&&r[i+1]===to))
            const segment=line(at(a,b,(s/2+3)/length),at(b,a,(s/2+4)/length))
            return <Wire path={segment} key={from+'-'+to} t={t} active={index!==-1}
              color={index===1?ink:blue} dashed={index===1} weight={index===-1?1:1.45} pulse={false}/>
          })}
          {sources.map((route,i)=><Packet key={step+'/'+i} points={route.map(v=>pos[v])} label={route[0]} color={i?ink:blue} t={t} duration={.82}/>)}
        </Lines>
        <span className="d9-top" style={place([g/2+s/2+28,pad])}>顶</span>
        <span className="d9-top" style={place([g/2+s/2+28,h-pad])}>底</span>
        {Object.keys(pos).map(v=>{
          const current=v===result
          const role=current?'answer':v===prior?'first':v===other?'second':''
          return <button key={v} className="d9-vertex d9-pin" data-part={role}
            style={place(pos[v],s,s)} aria-pressed={pick===v} onClick={()=>choose(v)} type="button"
            title={`用 ${acc} ${op} ${v} 试算`}>
            <b>{v}</b>
            <span className="d9-marks" aria-hidden>{[...'abc'].map(x=><i key={x} data-bit={v.includes(x)||undefined}/>)}</span>
          </button>
        })}
      </Plot>
      <Hint>点选格元素，与当前集合试算</Hint>
    </div>
    <Inspector w={w} p={p} className="d9-paths" label="沿路径交汇" result={other?prior+' '+op+' '+other+' = '+result:result}>
      <Head aside={pick?'试算':`${Math.min(paths.length,p.index)} / ${paths.length}`}>沿路径交汇</Head>
      <div className="d9-path-list">
        <div><span>路径</span><span>输入</span><span>累计</span></div>
        {paths.map((path,i)=><button type="button" key={i} aria-current={i===cursor?'step':undefined}
          data-past={i<p.index||undefined} onClick={()=>p.jump(i+1)} title={`跳到路径 ${i+1}，输入 ${path}`}>
          <span>P{i+1}</span>
          {path==='∅'?<span className="d9-empty">∅</span>:[...'abc'].map(b=>
            <span className="d9-bit" key={b} data-bit={path.includes(b)||undefined}>{path.includes(b)?b:'·'}</span>)}
          <code>{i<p.index?readLatticeResult(p.frames[i+1]?.fig):'—'}</code>
        </button>)}
      </div>
      <div className="d9-algebra">
        {other?<><code style={{color:blue}}>{prior}</code><span>{op}</span><code className="d9-operand">{other}</code><span>=</span></>:
          <span>{p.index?'最终交汇':'顶元素'}</span>}
        <motion.code key={step} className="d9-answer" initial={t?{opacity:.3,y:-6}:false} animate={{opacity:1,y:0}}
          transition={{delay:other ? .58*t : 0,duration:.3*t}}>{result}</motion.code>
      </div>
      <Info>{pick?`当前集合仍为 ${acc} · 再点 ${pick} 退出试算`:other?
        (prior===result?'本次交汇没有改变集合':`${must?'去掉':'加入'} ${asFact(must?prior:result).filter(x=>!(must?result:prior).includes(x)).join('、')}`):
        p.index?footer(p):must?'全集与任意集合取交集，保留该集合':'空集与任意集合取并集，保留该集合'}</Info>
    </Inspector>
  </div>
}

function readLatticeResult(fig?:Figure) {
  const frame=readView(fig)
  return frame?.id==='9.3'?frame.acc:'—'
}

function Constants({d,p,w,t}:Draw<'9.4'>) {
  const [pick,choose]=useChoice(p)
  const {k,x,y,u,v,p:a,q:b,mx,my,mode,after,before}=d
  const op=mode.split(' ')[1]
  const expression=(left:number,right:number)=>`${left}${op}${right<0?'('+right+')':right}`
  const compact=w<496, narrow=w<616
  const iWidth=compact?clamp(w*.247,60,95):clamp(w*.234,118,173)
  const mWidth=compact?clamp(w*.361,91,140):clamp(w*.358,152,221)
  const oWidth=compact?clamp(w*.205,55,86):clamp(w*.195,93,155)
  const gap=(w-iWidth-mWidth-oWidth-10)/2
  const left=5+iWidth/2, mid=5+iWidth+gap+mWidth/2, right=w-5-oWidth/2
  const h=compact?133:117, dy=compact?33:29, rowH=compact?55:45
  const xy=[[x,y],[u,v]], zs=[a,b], merged=[mx,my]
  const letters=['上支','下支']
  const details:Record<string,string>={}
  const fromPath=pick&&(pick[1]==='a'||pick.startsWith('sb'))?Number(pick[2]):null
  const byVariable=pick?.startsWith('mb')?Number(pick[2]):null
  const tracing=fromPath!==null||byVariable!==null
  const marked=(row:number,column:number)=>fromPath===row||byVariable===column
  const literal=(row:number,column:number,bracket=false)=>{
    const v=xy[row][column]
    return <span data-mark={marked(row,column)||undefined}>{bracket&&v<0?'('+v+')':v}</span>
  }
  function branch(pathFirst:boolean){
    const active=pathFirst?k>=3:k<3
    const showMiddle=pathFirst?k>=3:k>=1
    const done=pathFirst?k>=4:k>=2
    const final=pathFirst?before:after
    const side=pathFirst?'s':'m'
    const row=(i:number)=>h/2+(i?dy:-dy)
    const result=side+'z'
    const rhs=pathFirst?`${a} ⊓ ${b}`:`${mx} ${op} ${my}`
    details[result]=done?`${rhs} = ${final}`:'等待两路输入后求 z'
    return <div className="d9-circuit" data-active={active||undefined}>
      <Head aside={<code>{pathFirst?'z₁ ⊓ z₂':'z = '+mode}</code>}>
        {pathFirst?'先在各路径求值，再合并结果':'先合并各变量，再计算表达式'}
      </Head>
      <Plot w={w} h={h}>
        <Lines>
          {xy.flatMap((vals,i)=>(pathFirst?[i]:[0,1]).map(j=>{
            const offset=pathFirst?0:8
            const start:Pt=[left+iWidth/2+1,row(i)+(j?offset:-offset)]
            const end:Pt=[mid-mWidth/2-2,row(j)+(i?offset:-offset)]
            const link:Curve=[start,[start[0]+gap*.42,start[1]],[end[0]-gap*.42,end[1]],end]
            const selected=pathFirst?i===fromPath||byVariable!==null:marked(i,j)
            const second=(pathFirst?i:j)===1
            return <Wire key={`${i}${j}/${k}/${side}`} path={link} active={tracing?selected:showMiddle}
              label={gap>(pathFirst?64:36)?pathFirst?vals.join(','):String(vals[j]):undefined}
              color={selected||active&&!done&&!second?blue:ink} dashed={second} t={active&&!done&&showMiddle?t:0}
              weight={1.1} delay={i*.12}/>
          }))}
          {xy.map((_,i)=>{
            const start:Pt=[mid+mWidth/2+1,row(i)],end:Pt=[right-oWidth/2-2,h/2+(i?12:-12)]
            const selected=pathFirst?fromPath===i||byVariable!==null:byVariable===i||fromPath!==null
            return <Wire key={side+i+k} path={[start,[start[0]+gap*.45,start[1]],[end[0]-gap*.42,end[1]],end]}
              active={done&&(!tracing||selected)} label={gap>43?String(pathFirst?zs[i]:merged[i]):undefined}
              color={pick===result||selected||active&&!i?blue:ink} dashed={!!i} t={active?t:0}/>
          })}
        </Lines>
        {xy.map(([l,r],i)=>{
          const id=side+'a'+i, merge=side+'b'+i
          const arg=pathFirst?expression(l,r):`${xy[0][i]}⊓${xy[1][i]}`
          const value=pathFirst?String(zs[i]):merged[i]
          const variable=pathFirst?'z'+(i?'₂':'₁'):i?'y':'x'
          details[id]=`${letters[i]}取 x = ${l}，y = ${r}`
          details[merge]=showMiddle?`${variable} = ${arg} = ${value}`:
            pathFirst?'先把同一条路径上的 x、y 代入表达式':'尚未收到定义，交汇点为 UNDEF'
          return <Fragment key={id}>
            <button type="button" style={place([left,row(i)],iWidth,rowH)} className="d9-pin d9-pair" aria-pressed={pick===id}
              title={details[id]} onClick={()=>choose(id)} data-hot={active&&(pathFirst?k===3:k===0)||undefined}>
              {!narrow&&<span>{letters[i]}</span>}
              <code>x={literal(i,0)}</code><code>y={literal(i,1)}</code>
            </button>
            <button type="button" style={place([mid,row(i)],mWidth,rowH)} className="d9-pin d9-pair d9-meet"
              aria-pressed={pick===merge} title={details[merge]} onClick={()=>choose(merge)} data-hot={active&&showMiddle&&!done||undefined}>
              <code>{showMiddle?pathFirst?<>{literal(i,0)}{op}{literal(i,1,true)}</>:<>{literal(0,i)}⊓{literal(1,i)}</>:
                pathFirst?mode:i?'y₁ ⊓ y₂':'x₁ ⊓ x₂'}</code>
              {!compact&&<ArrowRight size={14}/>}
              <motion.code key={showMiddle?'known':'pending'} initial={t&&showMiddle&&active?{opacity:.1,y:-7}:false}
                animate={{opacity:1,y:0}} transition={{delay:.47*t,duration:.26*t}}
                style={{color:value==='NAC'&&showMiddle?amber:active&&showMiddle?blue:ink}}>
                {variable}={showMiddle?value:pathFirst?'?':'UNDEF'}
              </motion.code>
            </button>
          </Fragment>
        })}
        <button type="button" className="d9-pin d9-value" aria-pressed={pick===result} onClick={()=>choose(result)}
          style={place([right,h/2],oWidth,compact?76:80)} title={details[result]} data-value={done?final==='NAC'?'unknown':'constant':undefined}>
          <span>{compact?'z':pathFirst?'交汇结果':'计算结果'}</span>
          <motion.code key={done?'ready':'wait'} initial={t&&done&&active?{y:5,opacity:0}:false} animate={{y:0,opacity:1}}
            transition={{delay:.48*t,duration:.25*t}}>{!compact&&'z = '}{done?final:'?'}</motion.code>
        </button>
      </Plot>
    </div>
  }
  const upper=branch(false), lower=branch(true)
  return <div className="d9-constants">
    {upper}{lower}
    <Info>{pick?details[pick]:k===4?<><code>{after} {after===before?'=':'≠'} {before}</code>
      <span>{after===before?'两种求法一致':'先合并变量会丢失配对关系'}</span></>:
      <><span>⊓ 表示交汇</span><span>NAC 表示无法确定唯一常量</span></>}</Info>
  </div>
}

function Placement({d,p,t,w}:Draw<'9.5'>) {
  const [pick,choose]=useChoice(p)
  const {a,b,c,phase,kills,both,split:critical,old,cost}=d
  const insert=critical&&phase>=2, replace=phase===3&&!kills
  const {chart:g,style}=split(w,579,252)
  const h=252, nw=clamp(g*.25,84,127), bh=56
  const left=43+nw/2,right=g-nw/2-6, mid=(left+right)/2
  const y=40, z=h-y
  const pos:Record<string,Pt>={S:[19,h/2],A:[left,y],B:[left,z],J:[right,y],K:[mid,h/2],X:[right,z]}
  const routes=[
    {id:'A',path:'A → J',nodes:['S','A','J','X'],n:a,then:2,now:replace?1:2},
    {id:'B',path:'B → J',nodes:insert?['S','B','K','J','X']:['S','B','J','X'],n:b,then:both?2:1,now:both&&!replace?2:1},
    {id:'X',path:'B → 出口',nodes:['S','B','X'],n:c,then:+both,now:+both}
  ]
  const route=routes.find(r=>r.id===pick)
  const links:{from:string;to:string;path:Curve;n?:number}[]=[
    {from:'S',to:'A',path:[[20,h/2-19],[21,y+28],[30,y],[left-nw/2-2,y]]},
    {from:'S',to:'B',path:[[20,h/2+19],[21,z-28],[30,z],[left-nw/2-2,z]]},
    {from:'A',to:'J',path:line([left+nw/2+2,y],[right-nw/2-3,y]),n:a},
    {from:'B',to:'X',path:line([left+nw/2+2,z],[right-nw/2-3,z]),n:c},
    {from:'J',to:'X',path:line([right,y+bh/2+3],[right,z-bh/2-3])}
  ]
  if(insert)links.push(
    {from:'B',to:'K',path:line([left,z-bh/2-2],[mid-nw*.29,h/2+bh/2+2]),n:b},
    {from:'K',to:'J',path:line([mid+nw*.29,h/2-bh/2-2],[right,y+bh/2+2])})
  else links.push({from:'B',to:'J',path:line([left+nw*.31,z-bh/2-2],[right-nw*.31,y+bh/2+2]),n:b})
  const names:Record<string,[string,string,string]>={
    A:['A · t = a+b',kills?'随后改写 a':'另有用途','A'],
    B:[both?'B · t = a+b':'B · 分支',both?'另有用途':'可绕过 J','B'],
    J:[replace?'J · z = t':'J · z = a+b',replace?'复用 t':'交汇点','A'],
    X:['出口',`${a+b+c} 次`,'X'],
    K:['K · t = a+b','新块','B']
  }
  const hot=phase===1||phase===2&&!insert?['A','B']:phase===2?['K']:['J']
  return <div className="d9-split" style={style}>
    <div className="d9-map">
      <Head aside={insert?'已拆分 B → J':both?'两支已算':kills?'旧值失效':'仅 A 已算'}>{caption(p)}</Head>
      <Plot w={g} h={h}>
        <Lines>
          {links.map(({from,to,path,n})=>{
            const active=route?route.nodes.some((x,i)=>x===from&&route.nodes[i+1]===to):
              phase===1?from==='S':phase===2&&insert?from==='K'||to==='K':to==='J'
            const order=route?.nodes.indexOf(from)??-1
            return <Wire key={from+to+phase+pick} path={path} active={active}
              weight={n==null?1.1:1+Math.sqrt(n/Math.max(a,b,c))*1.8} t={t}
              color={from==='A'&&kills?amber:blue}
              dashed={n===0} delay={order>0 ? .27*order : from==='K' ? .45 : 0}/>
          })}
        </Lines>
        {links.map(({from,to,path,n})=>n==null?null:<span className="d9-wire-label" key={from+to} style={place(onCurve(path,.5))}>{n}</span>)}
        <span className="d9-pin d9-start" style={place(pos.S,36,36)}>入口</span>
        {Object.entries(names).map(([key,[label,note,r]])=>key==='K'&&!insert?null:
          <motion.button key={key} type="button" className="d9-pin d9-op"
            initial={key==='K'&&t?{x:-18,y:14,opacity:0}:false} animate={{x:0,y:0,opacity:1}} transition={{duration:.38*t}}
            style={place(pos[key],nw,bh)} aria-pressed={route?route.nodes.includes(key):hot.includes(key)}
            title={`检查路径 ${routes.find(x=>x.id===r)?.path}`} onClick={()=>choose(r)}>
            <code>{nw<98?label.replace(' = ','='):label}</code><span>{note}</span>
          </motion.button>)}
      </Plot>
      <Hint>点选路径，核对加法次数</Hint>
    </div>
    <Inspector w={w} p={p} label="路径代价" result={phase===3?old+' → '+cost+' 次加法':old+' 次加法'}>
      <Head aside="每次计算 a+b 计 1 次">{phase===3?'路径代价':'原程序代价'}</Head>
      <div className="d9-costs">
        {routes.map(r=><button type="button" key={r.id} aria-pressed={pick===r.id} onClick={()=>choose(r.id)}
          title={`${r.path} 经过 ${r.n} 次`}><span>{r.path}</span><code>{r.n} × {r.then}{phase===3&&r.then!==r.now&&` → ${r.n} × ${r.now}`}</code>
          <b>{r.n*(phase===3?r.now:r.then)}</b></button>)}
      </div>
      {[old,cost].map((n,i)=><div className="d9-cost" key={i}>
        <span>{i?'优化后':'原程序'}</span>
        <div><motion.i initial={false} animate={{width:`${100*(!i||phase===3?n:0)/Math.max(old,1)}%`}} transition={{duration:.72*t}}/></div>
        <code>{i&&phase!==3?'—':n}</code>
      </div>)}
      <Info>{route?`${route.path} ${phase===3?'优化后':'原来'}每次做 ${phase===3?route.now:route.then} 次加法`:
        phase===3?`${footer(p)} · 节省 ${old-cost} 次`:footer(p)}</Info>
    </Inspector>
  </div>
}

function Dominance({d,p,t,w}:Draw<'9.6'>) {
  const [pick,choose]=useChoice(p)
  const {names,sets,phase,members,back,updates}=d
  const {chart:g,style}=split(w,562,253)
  const h=240, s=clamp(g*.132,35,48), y=85,z=h-41, r=s/2+3
  const pos:Record<string,Pt>={E:[r+2,y],H:[g*.33,y],I:[g*.60,y],B:[g-r-2,y],X:[g*.33,z],L:[g*.68,z]}
  const previous=readView(p.frames[p.previous]?.fig)
  const old=previous?.id==='9.6'?previous.sets:sets
  const selected=pick||back?.[0]||updates[0]||(phase==='irreducible'?'I':'E')
  const dom=sets[names.indexOf(selected)]
  const pred=(id:string)=>d.edges.filter(([,b])=>b===id).map(([a])=>a)
  const hood=members.includes('H')?['H','B','L']:['I','B']
  function edge(from:string,to:string):Curve {
    const a=pos[from],b=pos[to]
    const f=r/Math.hypot(b[0]-a[0],b[1]-a[1])
    if(from==='E'&&to==='B')return [[a[0],y-r],[a[0]+18,2],[b[0]-18,2],[b[0],y-r]]
    if((from==='I'&&to==='B'&&d.edges.some(([x,y])=>x==='B'&&y==='I'))||from==='B'&&to==='I'){
      const k=from==='I'?1:-1
      return [[a[0]+r*.72*k,y-r*.72*k],[a[0]+r*k,y-36*k],[b[0]-r*k,y-36*k],[b[0]-r*.72*k,y-r*.72*k]]
    }
    return line(at(a,b,f),at(b,a,f))
  }
  const inspected=!!pick||phase==='round'
  return <div className="d9-split" style={style}>
    <div className="d9-map">
      <Head aside={back?`回边 ${back.join(' → ')}`:phase==='irreducible'?'无回边':undefined}>{caption(p)}</Head>
      <Plot w={g} h={h}>
        <Lines>
          {!!back&&!pick&&<motion.path key={back.join()} d={`M${hood.map(x=>pos[x].join(',')).join(' L')}Z`} stroke="var(--d9-wash)" fill="var(--d9-wash)"
            strokeWidth={s+17} strokeLinejoin="round" initial={t?{pathLength:0,opacity:.18}:false}
            animate={{pathLength:1,opacity:1}} transition={{duration:.78*t}}/>}
          {d.edges.map(([a,b])=>{
            const active=inspected?b===selected:phase==='irreducible'?a==='E':back?.[0]===a&&back[1]===b
            return <Wire key={a+b+p.index+selected} active={active} path={edge(a,b)} t={t} color={phase==='irreducible'?amber:blue}
              dashed={a==='E'&&b==='B'} label={active&&back&&!pick?`${a}→${b}`:undefined}/>
          })}
        </Lines>
        {names.map(n=><button className="d9-pin d9-dom-node" key={n} type="button" aria-pressed={selected===n}
          onClick={()=>choose(n)} style={place(pos[n],s,s)} title={`Dom(${n}) = ${setOf(sets[names.indexOf(n)])}`}
          data-linked={(inspected?dom.includes(n):phase==='irreducible'?['H','B'].includes(n):members.includes(n))||undefined}
          data-head={!pick&&back?.[1]===n||undefined}>{n}</button>)}
      </Plot>
      <Info><code>{pick?`Dom(${selected}) = ${setOf(dom)}`:footer(p)}</code></Info>
    </div>
    <Inspector w={w} p={p} label="支配集合" result={'Dom('+selected+') = '+setOf(dom)}>
      <Head aside={`${selected} 的前驱 ${setOf(pred(selected))}`}>支配集合</Head>
      <div className="d9-dom-grid">
        {names.map((n,i)=><button key={n} type="button" aria-pressed={selected===n} title={`${n} 的直接前驱为 ${setOf(pred(n))}`}
          aria-label={`检查 ${n}，支配集合 ${setOf(sets[i])}`} onClick={()=>choose(n)} data-updated={updates.includes(n)||undefined}>
          <b>{n}</b>
          {names.map(v=>{
            const yes=sets[i].includes(v), gone=!yes&&old[i]?.includes(v)
            return <span key={v} className="d9-dom-bit" data-bit={yes||undefined}>
              {yes?v:'·'}{gone&&!!t&&<motion.i key={p.index} initial={{y:0,opacity:1}} animate={{y:11,opacity:0}}
                transition={{delay:i*.08*t,duration:.48*t}}>{v}</motion.i>}
            </span>
          })}
        </button>)}
      </div>
      <Info>{!pick&&back?`自然循环 ${setOf(names.filter(n=>members.includes(n)))}`:
        phase==='irreducible'&&!pick?'两条入口都可绕过对方':`${dom.join('、')} 支配 ${selected}`}</Info>
    </Inspector>
  </div>
}

function Region({d,p,w,t}:Draw<'9.7'>){
  const {chart:g,style}=split(w,586,260)
  const {ids,incoming,gen,kill,count,exit}=d
  const h=226, pad=23, gap=(g-2*pad)/(ids.length+1), size=clamp(gap-5,24,41)
  const x=(j:number)=>pad+gap*j
  const y=(i:number)=>57+i*63
  const latest=incoming.map(v=>gen.find(q=>q[0]===v[0])||v)
  const col=(value:string)=>1+ids.indexOf(value)
  const summary=exit?[
    ['起始 B',exit.start],['当前 X',exit.x],['F(X)',exit.after],['出口',exit.next]
  ] as const:[['GEN',gen],['KILL',kill],['F(入口)',latest]] as const
  return <div className="d9-split" style={style}>
    <div className="d9-map">
      <Head aside={exit?d.mode:`已合成 ${count} / ${ids.length}`}>循环体内的写入顺序</Head>
      <Plot w={g} h={h}>
        <Lines>
          {!exit&&<motion.rect initial={false} animate={{x:x(count)-size/2-3}} transition={{duration:.42*t}}
            y="3" height={h-14} width={size+6} rx="2" fill="var(--d9-wash)"/>}
          {incoming.map((s,i)=>{
            const end:Pt=[x(ids.length+1)-size/2-3,y(i)]
            const v=latest[i]
            const trail=line([x(col(v))+size/2,y(i)],end)
            return <Fragment key={s}>
              <path d={`M${x(0)} ${y(i)}H${x(ids.length+1)}`} stroke="var(--d9-wire)" strokeWidth="1" strokeDasharray="3 4"/>
              {ids.map((v,j)=>v[0]!==s[0]&&<path key={j} d={`M${x(j+1)},${y(i)-3}v6`} stroke="var(--d9-wire)"/>)}
              <Wire key={v+'/'+p.index} path={trail} arrow={end[0]-trail[0][0]>10} active color={col(v)?blue:ink} weight={1.1}
                t={exit||col(v)===count?t:0} label={v} delay={exit ? .1 : .32}/>
            </Fragment>
          })}
        </Lines>
        {['入口',...ids.map((_,j)=>String(j+1)),'传出'].map((name,j)=>
          <span className="d9-lane-title" key={j} style={place([x(j),17])}>{name}</span>)}
        {incoming.map((v,i)=><Fragment key={v}>
          <span className="d9-token d9-pin" style={place([x(0),y(i)],size,size)} data-phase={kill.includes(v)?'dead':'in'}>{v}</span>
          <span className="d9-token d9-pin" style={place([x(ids.length+1),y(i)],size,size)}
            data-phase={latest[i]===v?'in':'out'}>{latest[i]}</span>
        </Fragment>)}
        {ids.map((v,j)=>{
          const lane=incoming.findIndex(x=>x[0]===v[0])
          const state=j>=count?'next':gen.includes(v)?'out':'dead'
          return <button key={v} type="button" className="d9-token d9-pin" aria-current={!exit&&j===count-1?'step':undefined}
            style={place([x(j+1),y(lane)],size,size)} data-phase={state}
            title={`跳到写入 ${v}，检查合成后的 GEN 和 KILL`} onClick={()=>p.jump(j+1)}>
            <motion.span key={state} initial={t&&state!=='next'?{y:state==='out'?-18:7,opacity:.35}:false}
              animate={{y:0,opacity:1}} transition={{duration:.36*t}}>{v}</motion.span>
          </button>
        })}
      </Plot>
      <Hint>点选写操作，查看此前的区域摘要</Hint>
    </div>
    <Inspector w={w} p={p} label="区域摘要" result={(exit?'出口 ':'F(入口) ')+setOf(exit?exit.next:latest)}>
      <Head aside={exit?.stop?'已稳定':undefined}>{exit?caption(p):count?'F(S) = GEN ∪ (S − KILL)':'F(S) = S'}</Head>
      <div className="d9-summary">
        {summary.map(([label,values])=><div key={label} data-row={label}>
          <code title={label==='KILL'?'包括所有同名的其他静态定义，即使写入位置在后面。':undefined}>{label}</code><span>
            {values.length?values.map((value,i)=><motion.b key={value} initial={t?{opacity:0,y:-10}:false}
              animate={{opacity:1,y:0}} transition={{duration:.35*t,delay:i*.05*t}}>{value}</motion.b>):'∅'}
          </span>
        </div>)}
      </div>
      <Info>{footer(p)||caption(p)}</Info>
    </Inspector>
  </div>
}

function Affine({d,p,t,w}:Draw<'9.8'>){
  const {chart:g,style}=split(w,557,244)
  const {a,b,d:stride,first,init,delta,k,n,formula}=d
  const h=240, top=24,bottom=h-47
  const last=first+delta*(n-1)
  const hi=delta?Math.max(first,last):first+1
  const lo=delta?Math.min(first,last):first-1
  const ys=(v:number)=>bottom-(v-lo)/(hi-lo)*(bottom-top)
  const start=clamp(String(lo).length*7.8+9,33,56),end=g-18
  const point=(j:number):Pt=>[start+(end-start)*j/(n-1),ys(first+j*delta)]
  const active=Math.max(k,0), show=k===-1?1:active
  const i=init+active*stride, current=a*i+b
  const signed=(v:number)=>(v<0?'− ':'+ ')+Math.abs(v)
  const arg=(v:number)=>v<0?'('+v+')':String(v)
  const mid=Math.round((hi+lo)/2)
  const crosses=hi>0&&lo<0
  const ticks=[hi,...(mid>lo&&mid<hi&&(!crosses||Math.abs(ys(mid)-ys(0))>19)?[mid]:[]),
    ...(crosses&&Math.min(bottom-ys(0),ys(0)-top)>16?[0]:[]),lo]
  const [drag,setDrag]=useState<number>()
  const duration=drag===undefined?t:0
  const currentX=point(active)[0],currentY=point(active)[1]
  const leftLabel=currentX>(start+end)*.5
  function scrub(e:PointerEvent<HTMLDivElement>){
    const x=e.clientX-e.currentTarget.getBoundingClientRect().left
    const step=clamp(Math.round((x-start)*(n-1)/(end-start)),0,n-1)
    if(k!==step)p.jump(step+2)
  }
  return <div className="d9-split" style={style}>
    <div className="d9-map">
      <Head aside={<code>Δt = {k===-2?'?':delta}</code>}>跟踪 t 随迭代号 k 的变化</Head>
      <div className="d9-scrub" data-pan="" onPointerDown={e=>{
        if(e.button!==0||!e.isPrimary)return
        e.currentTarget.setPointerCapture(e.pointerId)
        p.pause();setDrag(e.pointerId);scrub(e)
      }} onPointerMove={e=>{if(drag===e.pointerId)scrub(e)}} onLostPointerCapture={()=>setDrag(undefined)}>
      <Plot w={g} h={h}>
        <Lines>
          {ticks.map(v=><g key={v}>
            <path d={`M${start-1},${ys(v)} H${end}`} stroke={v===0?'var(--edge)':'var(--d9-wire)'} strokeDasharray={v===lo||v===0?undefined:'4 4'}/>
            <text x={start-8} y={ys(v)+4} textAnchor="end" className="d9-tick">{v}</text>
          </g>)}
          <motion.path initial={false} animate={{d:`M${point(active)[0]},${top}V${bottom}`}} stroke={blue}
            strokeDasharray="2 3" transition={{duration:.4*duration}}/>
          {series(show).map(j=>{
            const [x,y]=point(j),[next,z]=point(j+1)
            return <Fragment key={j}>
              <motion.path d={`M${x},${y}H${next}V${z}`} fill="none" stroke={ink} strokeWidth="1.05"
                initial={duration?{pathLength:0}:false} animate={{pathLength:1}} transition={{duration:.67*duration,delay:.14*duration}}/>
              <motion.path d={`M${x},${y}L${next},${z}`} fill="none" stroke={blue} strokeWidth="1.8" strokeLinecap="round"
                strokeDasharray={k<0?'5 4':undefined} initial={duration?{pathLength:0}:false} animate={{pathLength:1}} transition={{duration:.6*duration}}/>
            </Fragment>
          })}
          {series(n).map(j=><g key={j}>
            <path d={`M${point(j)[0]},${bottom}v5`} stroke="var(--d9-wire)"/>
            {j<=show&&<circle cx={point(j)[0]} cy={point(j)[1]} r="3.5" stroke={blue} strokeWidth="1.5" fill="var(--scene)"/>}
          </g>)}
          <motion.circle initial={false} animate={{cx:currentX,cy:currentY}} r="6" fill={blue} stroke="var(--scene)"
            strokeWidth="1.8" transition={{duration:.6*duration}}/>
          <motion.text key={k} x={currentX+(leftLabel?-10:10)} y={currentY+(delta<0?17:-10)}
            initial={duration?{opacity:0}:false} animate={{opacity:1}} transition={{delay:.41*duration,duration:.2*duration}}
            textAnchor={leftLabel?'end':'start'} className="d9-reading">{current}</motion.text>
        </Lines>
        {series(n).map(j=><button type="button" key={j} className="d9-pin d9-index" style={place([point(j)[0],h/2],24,h)}
          aria-current={k===j?'step':undefined} title={`跳到 k = ${j}，i = ${init+j*stride}，t = ${first+j*delta}`}
          onClick={e=>{if(e.detail===0)p.jump(j+2)}}><span>{j}</span></button>)}
      </Plot>
      </div>
      <div className="d9-legend"><span>直接代入</span><span>递推累加</span><span>沿横轴拖动查看迭代</span></div>
    </div>
    <Inspector w={w} p={p} className="d9-formulas" label="递推推导" result={'i = '+i+' · t = '+current}>
      <Head aside={k>=0?`k = ${k}`:'推导'}><code>{formula}</code></Head>
      <div>
        <span>参考变量</span>
        <code>i = {init} {signed(stride)} × {active} = {i}</code>
      </div>
      <div>
        <span>直接代入</span>
        <code>t = {a} × {arg(i)} {signed(b)} = {current}</code>
      </div>
      <div>
        <span>递推{active?'':'初值'}</span>
        <code>{active?`t = ${current-delta} ${signed(delta)} = ${current}`:`t(0) = ${first}`}</code>
        {k!==-2&&<code>Δt = {a} × {arg(stride)} = {delta}</code>}
      </div>
      <Info><code>{k===-2?'i(k) = '+init+' '+signed(stride)+' × k':
        k===-1?`t′ = ${a} × (i ${signed(stride)}) ${signed(b)} = t ${signed(delta)}`:footer(p)}</code></Info>
    </Inspector>
  </div>
}

function Numbering({d,p,w,t}:Draw<'9.1'>){
  const [hover,setHover]=useState<number>()
  const {input,numbered,output,needs,keep}=d.block
  const {focus,back,seen,final}=d
  const n=input.length, rev=back<n
  const tight=w<420
  const width=clamp(w*.195,47,86), flag=clamp(w*.143,36,76), index=tight?18:32
  const rh=clamp(Math.floor(227/n),34,49)
  const valueX=(w+index-flag)/2
  const pretty=(a:typeof input[number])=>a.dest+(tight?'=':' = ')+a.args.join(tight?a.op:' '+a.op+' ')
  const source=focus==null?null:numbered[focus]
  const selected=hover!==undefined&&hover<seen?numbered[hover].value:source?.value
  return <div className="d9-numbering" style={{'--d9-cols':`${index}px minmax(0,1fr) ${width}px minmax(0,1fr) ${flag}px`} as CSSProperties}>
    <Head aside={`出口变量 ${output}`}>{rev?'反向追踪活跃变量':'按操作数查找值编号'}</Head>
    <div className="d9-number-key"><span>#</span><span>原语句</span><span>编号</span><span>改写后</span><span>去留</span></div>
    <Plot w={w} h={n*rh}>
      {focus!=null&&<motion.div className="d9-row-light" aria-hidden="true" initial={false} animate={{y:focus*rh}}
        transition={{duration:.36*t,ease:'easeInOut'}} style={{height:rh}}/>}
      <Lines>
        {numbered.slice(0,seen).map(({value},i)=>{
          const j=numbered.findIndex(x=>x.value===value)
          if(j===i)return null
          const a:Pt=[valueX,(j+.5)*rh],b:Pt=[valueX,(i+.5)*rh],bend=valueX-width*.6
          return <Wire key={i} path={[a,[bend,a[1]],[bend,b[1]],b]} active={selected===value}
            arrow={false} t={t} pulse={focus===i}/>
        })}
      </Lines>
      {input.map((src,i)=>{
        const active=i===focus, ready=i<seen, checked=i>=back, lost=checked&&!keep[i]
        const {changed,value}=numbered[i]
        const reused=numbered.findIndex(row=>row.value===value)!==i
        return <button type="button" key={i} className="d9-num-row" style={{height:rh}} aria-current={active?'step':undefined}
          data-linked={ready&&value===selected||undefined} data-lost={lost||undefined} onClick={()=>p.jump(rev?2*n-i:i+1)}
          onMouseEnter={()=>setHover(i)} onMouseLeave={()=>setHover(undefined)}
          onFocus={()=>setHover(i)} onBlur={()=>setHover(undefined)}
          title={rev?`检查第 ${i+1} 行入口的活跃变量`:`观察第 ${i+1} 行的值编号`}>
          <small>{i+1}</small><code>{pretty(src)}</code>
          <span>{ready?<motion.b data-reused={reused||undefined}
            initial={t&&active&&!rev?{opacity:0,x:-width}:false} animate={{opacity:1,x:0}} transition={{duration:.43*t}}>v{value}</motion.b>:'·'}</span>
          <motion.code key={ready?'ready':'unknown'} initial={t&&ready&&active&&!rev?{x:-width,opacity:0}:false}
            animate={{x:0,opacity:1}} transition={{duration:.39*t,delay:.41*t}}>{ready?pretty(changed):'—'}</motion.code>
          <motion.span key={checked?'done':'wait'} initial={active&&checked&&t?{x:-16,opacity:0}:false}
            animate={{x:0,opacity:1}} transition={{duration:.37*t,delay:.22*t}}>
            {checked?keep[i]?'保留':'删除':'待查'}
          </motion.span>
        </button>
      })}
    </Plot>
    <Info>{source&&!rev&&<code>{source.key} → v{source.value}</code>}
      {final?footer(p):rev?<code>{`本行入口仍需 ${setOf(needs[back])}`}</code>:
        source?.old?`可直接读取 ${source.old}`:source?'登记计算结果':'点选语句，跟踪值编号和变量的去留'}</Info>
  </div>
}
