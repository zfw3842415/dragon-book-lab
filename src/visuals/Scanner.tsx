import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { animate, AnimatePresence, motion, useMotionValue } from 'motion/react'
import { ArrowDown, ArrowRight, Check, CornerUpLeft, Undo2 } from 'lucide-react'
import type { Frame } from '@/lab/model'
import { scannerState, type ScannerState } from '@/lab/front/scanner'
import { symbol } from '@/lab/front/shared'
import type { VisualProps } from './types'
import './Scanner.css'

type Snap<K extends ScannerState['view']> = Extract<ScannerState, {view:K}>
type Unit = {step:number; value:string; raw:string; pos:number}
const pct = (n:number, size:number) => (100*n/size)+'%'
const visible = (text:string) => Array.from(text,symbol).join('')
const ease = [.28,.72,.24,1] as const
const transition = (duration:number) => ({duration,ease})
const vars = (values:Record<string,string|number>) => values as CSSProperties

// Token positions are UTF-16 offsets, even when a comment contains emoji.
function glyphs(text:string,start=0) {
  let offset=start
  return Array.from(text,c=>{const pos=offset;offset+=c.length;return {pos,c:symbol(c)}})
}

// Build links from actual visits, never from the cropped display strings. A peek
// does not claim the next character, which belongs to the following token.
function plan(frames:Frame[], source:string) {
  const states = frames.map(f=>scannerState(f.fig))
  const links = Array<number|undefined>(source.length+1)
  const units:Unit[] = []
  states.forEach((s,i)=>{
    if (!s) return
    if (s.view==='buffers') {
      if (['skip','read','punct'].includes(s.action)) links[s.forward-1]=i
      if (s.action==='eof') links[s.forward]=i
      if (s.emitted) units.push({step:i,value:s.emitted,raw:s.emitted,pos:s.forward-s.emitted.length})
    } else if (s.view==='tokens'||s.view==='lookahead') {
      const t=s.token
      if (t) {
        links.fill(i,t.pos,t.pos+t.raw.length)
        if (!t.skip) units.push({step:i,value:t.kind,raw:t.raw,pos:t.pos})
      } else if (s.view==='lookahead') links[source.length]=i
    } else if (s.view==='number') {
      if (s.action==='read') links[s.probe-1]=i
      if (s.action==='reject') links[s.probe]=i
      if (s.action==='return') links.fill(i,s.probe+Number(links[s.probe]!==undefined))
    } else if (s.view==='lex') {
      links.fill(i,s.begin,s.begin+(s.consumed.length||1))
      if (s.result && s.result!=='跳过') units.push({step:i,value:s.result,raw:s.consumed,pos:s.begin})
    }
  })
  return {states,links,units}
}

type Playback = VisualProps & ReturnType<typeof plan> & {source:string; duration:number}
type Session = Playback & {scrubbing:boolean;setScrubbing:(active:boolean)=>void}
const Context = createContext<Session>(null!)
const useScan = () => useContext(Context)

// Centre a search hit inside this strip only. Never scroll the book itself.
function useReveal(key:number, vertical=false, center=false) {
  const {duration,scrubbing}=useScan()
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=ref.current
    if (!box||scrubbing) return
    const axis=vertical?'scrollTop':'scrollLeft'
    let tween:ReturnType<typeof animate<number>>|undefined
    const stop=()=>tween?.stop()
    const align=(instant:boolean)=>{
      const el=box.querySelector<HTMLElement>('[data-scn-focus="true"]')
      if (!el) return
      const parent=box.getBoundingClientRect(), rect=el.getBoundingClientRect()
      const diff=vertical?(center?rect.top-parent.top+(rect.height-parent.height)/2:rect.bottom-parent.bottom):
        rect.left-parent.left+(rect.width-parent.width)/2
      const max=vertical?box.scrollHeight-box.clientHeight:box.scrollWidth-box.clientWidth
      const dest=Math.min(max,Math.max(0,box[axis]+diff))
      if (!vertical) box.dataset.scnDestination=String(dest)
      stop()
      if (!duration||instant||Math.abs(dest-box[axis])<2) box[axis]=dest
      else tween=animate(box[axis],dest,{...transition(duration*.72),onUpdate:v=>{box[axis]=v}})
    }
    align(false)
    let width=box.clientWidth
    const observer=new ResizeObserver(()=>{
      if(width!==box.clientWidth) {width=box.clientWidth;align(true)}
    })
    observer.observe(box)
    box.addEventListener('pointerdown',stop)
    box.addEventListener('wheel',stop)
    return ()=>{stop();observer.disconnect();box.removeEventListener('pointerdown',stop);box.removeEventListener('wheel',stop)}
  },[key,duration,vertical,center,scrubbing])
  return ref
}

function Flight({from,to,children,delay=0}:{from:string;to:string;children:ReactNode;delay?:number}) {
  return <span aria-hidden="true" className="scn-flight" data-scn-pickup={from} data-scn-landing={to}
    data-scn-delay={delay}>{children}</span>
}

// Character transfer paths are measured from the real glyphs so that changing
// buffer sizes, stacking the banks, or panning the input never breaks alignment.
function useTransfers({index,previous,duration,scrubbing,reduced}:Session) {
  const root=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const box=root.current
    if (!box||!duration||scrubbing||index<=previous) return
    const jobs:Animation[]=[]
    box.querySelectorAll<HTMLElement>('[data-scn-from]').forEach(el=>{
      const source=box.querySelector<HTMLElement>('[data-scn-at="'+el.dataset.scnFrom+'"]')
      if (!source||!el.animate) return
      const a=source.getBoundingClientRect(), b=el.getBoundingClientRect()
      const clip=source.closest('[data-pan]')?.getBoundingClientRect()
      const within=!clip||(a.left>=clip.left-2&&a.right<=clip.right+2)
      const x=within?a.left-b.left+(a.width-b.width)/2:0
      const y=within?a.top-b.top+(a.height-b.height)/2:-18
      jobs.push(el.animate([
        {transform:'translate('+x+'px,'+y+'px)',opacity:.1},
        {transform:'translate('+x*.46+'px,'+(y*.5-5)+'px)',opacity:1,offset:.5},
        {transform:'translate(0,0)',opacity:1}
      ],{duration:duration*970,delay:duration*Number(el.dataset.scnDelay||0),
         easing:'cubic-bezier(.32,.12,.18,1)',fill:'backwards'}))
    })
    // A second pass follows transfers between scroll containers. Draw these
    // above the clips and account for the new scroll positions after auto-pan.
    const base=box.getBoundingClientRect()
    const center=(name?:string)=>{
      const anchor=box.querySelector<HTMLElement>('[data-scn-at="'+name+'"]')
      if (!anchor) return
      const r=anchor.getBoundingClientRect()
      const strip=anchor.closest<HTMLElement>('[data-scn-destination]')
      const pan=strip?Number(strip.dataset.scnDestination)-strip.scrollLeft:0
      return [r.left-base.left+r.width/2-pan,r.top-base.top+r.height/2]
    }
    box.querySelectorAll<HTMLElement>('[data-scn-pickup]').forEach(el=>{
      const a=center(el.dataset.scnPickup),b=center(el.dataset.scnLanding)
      if (!a||!b||!el.animate) return
      const coord=(x:number,y:number)=>'translate('+x+'px,'+y+'px) translate(-50%,-50%)'
      jobs.push(el.animate([
        {transform:coord(a[0],a[1]),opacity:0},
        {transform:coord(a[0],a[1]),opacity:1,offset:.16},
        {transform:coord((a[0]+b[0])/2,(a[1]+b[1])/2-19),opacity:1,offset:.55},
        {transform:coord(b[0],b[1]),opacity:0}
      ],{duration:duration*850,delay:duration*Number(el.dataset.scnDelay),easing:'ease-in-out'}))
    })
    return ()=>jobs.forEach(a=>a.cancel())
  },[index,previous,reduced])
  return root
}

// All references to the same piece of source light up together, including
// different spellings of an attribute such as 003 ↦ 3.
const provenance=(pos:number,length=1)=>({
  'data-scn-first':pos,
  'data-scn-limit':pos+length,
})
function inspect(root:HTMLElement, target:EventTarget|null) {
  const origin=target instanceof Element?target.closest<HTMLElement>('[data-scn-first]'):null
  const first=Number(origin?.dataset.scnFirst),limit=Number(origin?.dataset.scnLimit)
  for (const el of root.querySelectorAll<HTMLElement>('[data-scn-first]')) {
    const related=origin!==el && first<Number(el.dataset.scnLimit) && limit>Number(el.dataset.scnFirst)
    el.toggleAttribute('data-scn-related',related)
  }
}

function navigateStrip(e:KeyboardEvent<HTMLDivElement>) {
  const vertical=e.currentTarget.classList.contains('scn-source-lines')
  const prev=vertical?'ArrowUp':'ArrowLeft', next=vertical?'ArrowDown':'ArrowRight'
  if (![prev,next,'Home','End'].includes(e.key)) return
  const items=Array.from(e.currentTarget.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[]
  const i=items.indexOf(e.target as HTMLButtonElement)
  if (i<0) return
  e.preventDefault()
  const dest=e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key===prev?-1:1)
  items[Math.min(items.length-1,Math.max(0,dest))]?.focus()
}

// Dragging a pointer or sweeping the tape seeks the actual visit to each
// character. Scrolling a long tape on a touch screen remains a native gesture.
function useTapeDrag(chars:{pos:number}[]) {
  const {setScrubbing,links,jump,index}=useScan()
  const drag=useRef<{id:number;x:number;last:number;held:boolean}|null>(null)
  const afterDrag=useRef(false)
  const end=(e:ReactPointerEvent<HTMLDivElement>)=>{
    if (drag.current?.id!==e.pointerId) return
    afterDrag.current=drag.current.held
    drag.current=null
    setScrubbing(false)
  }
  return {
    onPointerDown(e:ReactPointerEvent<HTMLDivElement>) {
      const box=e.currentTarget
      afterDrag.current=false
      if (e.button!==0||!e.isPrimary||!(e.target instanceof Element)) return
      const handle=e.target.closest('.scn-pointer')
      if (!handle&&!e.target.closest('.scn-char')) return
      if (!handle&&e.pointerType==='touch'&&box.scrollWidth>box.clientWidth+2) return
      drag.current={id:e.pointerId,x:e.clientX,last:index,held:false}
    },
    onPointerMove(e:ReactPointerEvent<HTMLDivElement>) {
      const d=drag.current,box=e.currentTarget
      if (!d||d.id!==e.pointerId) return
      if (e.buttons===0) {end(e);return}
      if (!d.held) {
        if (Math.abs(e.clientX-d.x)<4) return
        box.setPointerCapture(e.pointerId)
        d.held=true
        setScrubbing(true)
      }
      const r=box.querySelector('.scn-band')!.getBoundingClientRect()
      const at=Math.floor(chars.length*(e.clientX-r.left)/r.width)
      const visit=links[chars[Math.min(chars.length-1,Math.max(0,at))].pos]
      if (visit!==undefined&&d.last!==visit) {d.last=visit;jump(visit)}
    },
    onPointerUp:end,onPointerCancel:end,onLostPointerCapture:end,
    onClickCapture(e:React.MouseEvent<HTMLDivElement>){
      if (afterDrag.current&&e.detail>0) {e.preventDefault();e.stopPropagation()}
      afterDrag.current=false
    }
  }
}

function Caption({children}: {children?:ReactNode}) {
  const {fig}=useScan()
  const caption='caption' in fig?fig.caption:''
  const footer='footer' in fig?fig.footer:''
  return <div className="scn-caption">{children??<><span>{caption}</span><span>{footer}</span></>}</div>
}

function Needle({flip=false}:{flip?:boolean}) {
  return <svg className="scn-needle" viewBox="0 0 12 15" width="12" height="15" data-flip={flip} aria-hidden="true">
    <path d="M6 0 11 7H6.8V15H5.2V7H1Z" fill="currentColor"/>
  </svg>
}

type TapeProps = {
  start:number; end:number; focus:number; terminal?:string; pointer?:string; begin?:boolean
  next?:number; reject?:boolean; trial?:number; read?:number; loaded?:{starts:number[]; size:number}
  label?:ReactNode; good?:boolean
}
function Tape({start,end,focus,terminal='$',pointer='读',begin=false,next,reject,trial,read,loaded,label,good}:TapeProps) {
  const {source,links,jump,frames,duration}=useScan()
  const chars=glyphs(source)
  if (terminal) chars.push({pos:source.length,c:terminal})
  const count=chars.length
  const ordinal=(pos:number)=>{const p=chars.findIndex(c=>c.pos>=pos);return p===-1?count:p}
  const from=ordinal(start),to=ordinal(end)
  const finger=Math.min(count-1,ordinal(focus))
  const tab=links[focus]!==undefined?focus:chars.find(c=>links[c.pos]!==undefined)?.pos
  const rail=useReveal(focus)
  const drag=useTapeDrag(chars)
  const cursor=(at:number,text:string,role:string)=>
    <motion.span className={'scn-pointer scn-'+role} initial={false}
      animate={{left:pct(at+.5,count)}} transition={transition(duration)}
      aria-hidden="true"><Needle flip={role==='origin'}/><b>{text}</b></motion.span>
  return <div className="scn-input">
    <div className="scn-topline">
      <span>{label??'输入串'}</span>
      <span className="scn-hint">点按或拖动字符定位</span>
    </div>
    <div className="scn-pan scn-tape" ref={rail} data-pan="" onKeyDown={navigateStrip} {...drag}
      role="group" aria-label="输入字符，左右键移动，回车定位到识别步骤">
      <div className="scn-band" style={vars({'--scn-count':count})}>
        {loaded?.starts.map((st,i)=>st>=0&&st<source.length&&
          <motion.i key={i} initial={false} className={'scn-loaded scn-bank'+i} aria-hidden="true"
            animate={{left:pct(st,count),width:pct(Math.min(source.length-st,loaded.size),count)}}
            transition={transition(duration)}/>)}
        <motion.i aria-hidden="true" initial={false} className={'scn-span'+(good?' scn-good':'')}
          animate={{left:pct(from,count),width:pct(to-from,count),opacity:from===to?0:1}}
          transition={transition(duration)}/>
        {chars.map(({c,pos},j)=>{
          const target=links[pos],active=j>=from&&j<to
          const tip=(pos===source.length?'输入末尾':'第 '+(pos+1)+' 位 · '+c)+' · '+
            (target===undefined?'此处不返回词法单元':'定位到第 '+(target+1)+' 步，'+frames[target].title)
          const possible=trial!==undefined&&pos>=end&&pos<trial
          return <button key={pos} type="button" className="scn-char" aria-label={tip} title={tip} {...provenance(pos)}
            data-scn-focus={j===finger} data-current={active} data-good={good} data-next={next===pos}
            data-trial={possible} data-fail={reject&&j===finger} data-end={pos===source.length} data-read={read===pos}
            disabled={target===undefined} tabIndex={tab===pos?0:-1} onClick={()=>target!==undefined&&jump(target)}>
            <small data-major={pos===0||(pos+1)%5===0}>{pos===source.length?'尾':pos+1}</small>
            <span data-scn-at={'src'+pos}>{c}</span>
          </button>
        })}
        {begin&&cursor(from,'B','origin')}
        {pointer&&cursor(finger,pointer,reject?'blocked':next===focus?'peek':'reader')}
      </div>
    </div>
  </div>
}

function Output({label='已返回',from='release',delay=840}:{label?:string;from?:string;delay?:number}) {
  const {index,previous,units,duration,jump,scrubbing}=useScan()
  const emitted=units.filter(u=>u.step<=index)
  const out=useReveal(emitted.length)
  const moving=duration&&!scrubbing&&index>previous?emitted.find(u=>u.step===index):undefined
  return <div className="scn-output">
    <span className="scn-out-title">{label}<b>{emitted.length}</b></span>
    {moving&&<Flight from={from} to={'out'+index} delay={delay}>{moving.value}</Flight>}
    <div ref={out} className="scn-pan" data-pan="" onKeyDown={navigateStrip} role="group" aria-label="选择词法单元返回对应步骤">
      <div className="scn-chain">
        {!emitted.length&&<span className="scn-empty">∅</span>}
        <AnimatePresence initial={false}>
          {emitted.map(u=>{
            const last=u===emitted.at(-1)
            const title=u.raw+' → '+u.value+'，定位到第 '+(u.step+1)+' 步'
            return <motion.button type="button" key={u.step} className="scn-unit" data-scn-at={'out'+u.step} data-scn-focus={last}
              {...provenance(u.pos,u.raw.length)} data-fresh={index===u.step} title={title} aria-label={title} tabIndex={last?0:-1} onClick={()=>jump(u.step)}
              initial={duration?{opacity:0,y:-4}:false} animate={{y:0,opacity:1}}
              exit={{y:4,opacity:0,transition:transition(.38*duration)}}
              transition={{...transition(.52*duration),delay:moving===u?duration*(delay+580)/1000:0}}>
              {u.value}
            </motion.button>
          })}
        </AnimatePresence>
      </div>
    </div>
  </div>
}

const bankName = (i:number) => i?'B':'A'
function Bank({bank,s,cells}:{bank:number;s:Snap<'buffers'>;cells:string[]}) {
  const {source,states,links,frames,jump}=useScan()
  const size=cells.length-1
  const start=s.starts[bank],active=bank===s.half,loaded=start!==-1
  const load=states.findIndex(f=>f?.view==='buffers'&&f.action==='load'&&f.half===bank&&f.forward===start)
  const sentinel=states.findIndex(f=>f?.view==='buffers'&&f.action==='sentinel'&&f.half===bank&&f.starts[bank]===start)
  const range=!loaded?'待装入':start===source.length?'空读':'源 '+(start+1)+'–'+Math.min(start+size,source.length)
  const title='半区 '+bankName(bank)+' · '+range+'，源位置从 1 计，半区下标从 0 计'+(load>=0?'。查看装入步骤':'')
  const status={load:'装入',read:'读入',punct:'返回',skip:'跳过',sentinel:'换区',emit:'保留',eof:'结束'}[s.action]
  return <div className={'scn-bank scn-bank'+bank} data-on={active}>
    <div className="scn-bank-head">
      <button type="button" onClick={()=>jump(load)} disabled={load<0} title={title} aria-label={title}>
        半区 <b>{bankName(bank)}</b><span>{range}</span>
      </button>
      {active&&<span className="scn-bank-status">{status}<b>
        {s.action==='load'?Math.max(0,Math.min(size,source.length-start))+' 字符':s.action==='sentinel'?'→ '+bankName(1-bank):cells[s.slot]}
      </b></span>}
    </div>
    <div className="scn-slots" style={vars({'--scn-slots':cells.length})}>
      {cells.map((c,i)=>{
        const pos=start+i, sentinelCell=i===size, blank=c==='·', activeCell=active&&s.slot===i
        const target=sentinelCell?sentinel:!loaded||blank?-1:(links[pos]??-1)
        const note=sentinelCell?'固定哨兵':blank?'空槽':c==='⊣'?'真正结束':'第 '+(pos+1)+' 个字符 '+c
        const tip=bankName(bank)+'['+i+'] · 半区第 '+(i+1)+' 格，'+note+(target>=0?'，定位到'+frames[target].title:'')
        const incoming=s.action==='load'&&active&&!sentinelCell&&!blank
        return <button type="button" key={i} className="scn-slot" disabled={target<0}
          aria-label={tip} title={tip} data-scn-at={'slot'+bank+'-'+i}
          data-hot={activeCell} data-sentinel={sentinelCell} data-eof={c==='⊣'} data-blank={blank}
          {...loaded&&!sentinelCell&&!blank?provenance(pos):{}}
          data-part={loaded&&!sentinelCell&&pos>=s.begin&&pos<s.forward}
          onClick={()=>jump(target)}>
          <span key={sentinelCell?'sentinel':start} data-scn-from={incoming?'src'+pos:undefined}
            data-scn-delay={i*65+(s.saved?670:0)}>{c}</span>
        </button>
      })}
    </div>
  </div>
}

// Unlike forward on the source ruler, this needle points to the physical
// cell accessed by the current instruction. The two can straddle a refill.
function ReadHead({bank,slot}:{bank:number;slot:number}) {
  const {duration}=useScan()
  const head=useRef<HTMLDivElement>(null)
  const x=useMotionValue(0),y=useMotionValue(0)
  const ready=useRef(false)
  useLayoutEffect(()=>{
    const rack=head.current?.parentElement
    const cell=rack?.querySelector<HTMLElement>('.scn-slot[data-hot="true"]')
    if (!rack||!cell) return
    const measure=(resize=false)=>{
      const rect=cell.getBoundingClientRect(),frame=rack.getBoundingClientRect()
      const dx=rect.left+rect.width/2-frame.left,dy=rect.bottom-frame.top+2
      if (!ready.current||!duration||resize) {x.jump(dx);y.jump(dy);ready.current=true;return}
      const across=Math.abs(dx-x.get())>frame.width*.55
      const timing=transition(duration*(across?1:.8))
      animate(x,dx,timing)
      if (across&&Math.abs(dy-y.get())<1) animate(y,[dy,dy+8,dy],{duration:timing.duration,ease:'easeInOut'})
      else animate(y,dy,timing)
    }
    measure()
    let width=rack.clientWidth,height=rack.clientHeight
    const ro=new ResizeObserver(()=>{
      if (width===rack.clientWidth&&height===rack.clientHeight) return
      width=rack.clientWidth;height=rack.clientHeight
      measure(true)
    })
    ro.observe(rack)
    return ()=>{ro.disconnect();x.stop();y.stop()}
  },[bank,slot,x,y,duration])
  return <motion.div className="scn-read-head" ref={head} style={{x,y}}>
    <span><Needle/><code aria-label={'本步访问半区 '+bankName(bank)+' 的第 '+(slot+1)+' 格'}>{bankName(bank)}[{slot}]</code></span>
  </motion.div>
}

function Buffers({s}:{s:Snap<'buffers'>}) {
  const {fig,states,previous,source}=useScan()
  if (fig.kind!=='trace') return null
  const size=fig.rows[0].cells.length-1
  const before=states[previous]
  const text=source.slice(s.begin,s.forward)
  const saved=text.slice(0,s.saved), rest=text.slice(s.saved)
  const old=before?.view==='buffers'?before:undefined
  const preserving=s.action==='load'&&s.saved>(old?.saved??0)&&old
  return <>
    <Tape start={s.begin} end={s.forward} focus={s.forward} pointer="F" begin
      terminal={s.starts[s.half]+size>source.length?'⊣':'·'}
      loaded={{starts:s.starts,size}} label={<>
        <b title="lexemeBegin">B</b>词素起点<code>lexemeBegin =</code>
        <b>{s.begin<source.length?s.begin+1:'尾'}</b>
        <b className="scn-forward" title="forward">F</b>下次读取<code>forward =</code>
        <b className="scn-value">{s.forward<source.length?s.forward+1:'尾'}</b>
      </>}/>
    <div className="scn-banks" data-wide={size>5}>
      <Bank bank={0} s={s} cells={fig.rows[0].cells}/>
      <Bank bank={1} s={s} cells={fig.rows[1].cells}/>
      <ReadHead bank={s.half} slot={s.slot}/>
    </div>
    <div className="scn-registers">
      <div className="scn-building">
        <span className="scn-out-title">当前词素</span>
        <code className="scn-word" data-scn-at="release">
          {saved&&<span className="scn-saved" title="覆盖前已另存的前缀"><small>另存</small>
            {Array.from(saved,(c,i)=>{
              const slot=preserving?s.begin+i-preserving.starts[s.half]:-1
              return <span key={s.begin+i} {...provenance(s.begin+i)} data-scn-from={slot>=0&&slot<size?'slot'+s.half+'-'+slot:undefined}>{c}</span>
            })}</span>}
          {Array.from(rest,(c,i)=><span key={s.begin+s.saved+i} {...provenance(s.begin+s.saved+i)} data-scn-from={
            i===rest.length-1&&s.action==='read'?'slot'+s.half+'-'+s.slot:undefined}>{c}</span>)}
          {!text&&<span className="scn-empty">∅</span>}
        </code>
      </div>
      <ArrowRight size={17} className="scn-pass"/>
      <Output label="已交出" from={s.action==='punct'?'slot'+s.half+'-'+s.slot:'release'} delay={0}/>
    </div>
    <Caption/>
  </>
}

function Scopes({s}:{s:Snap<'scope'>}) {
  const {states,jump,duration,index,frames,reduced}=useScan()
  const ribbon=useReveal(s.place,true,true)
  const beacon=useId()
  const declaration=new Map<string,number>()
  const opening=new Map<number,number>([[0,0]])
  const seen=new Set<number>()
  const steps:{state:Snap<'scope'>; i:number}[]=[]
  states.forEach((state,i)=>{
    if (state?.view!=='scope') return
    if (!seen.has(state.place)) {steps.push({state,i});seen.add(state.place)}
    if (state.action==='enter') opening.set(state.focus,i)
    if (state.action==='declare') {
      const id=state.levels[0].entries.find(([name])=>name===state.name)?.[1]
      if (id) declaration.set(id,i)
    }
  })
  const covered=new Set<string>()
  const key=s.action==='hit'||s.action==='declare'||s.action==='duplicate'
  const error=s.action==='duplicate'||s.action==='missing'
  const binding=s.levels.find(l=>l.id===s.focus)?.entries.find(([name])=>name===s.name)?.[1]
  const status={
    init:'建立全局表',enter:'压入块 '+s.focus,exit:'恢复外层',miss:'未命中，继续向外',
    hit:'绑定 '+binding,missing:'未声明',declare:'登记 '+binding,duplicate:'重复，保留 '+binding
  }[s.action]
  return <>
    <div className="scn-scope-view">
      <div className="scn-source-lines" ref={ribbon} data-pan="" onKeyDown={navigateStrip}
        role="group" aria-label="块程序，使用上下键切换语句，回车定位">
        <div className="scn-program">
          {steps.map(({state,i},line)=>{
            const selected=s.place===state.place
            const depth=Math.max(0,state.levels.length-(state.action==='enter'?2:1))
            const matched=binding&&declaration.get(binding)===i
            return <button type="button" key={state.place} data-scn-focus={selected}
              data-brace={state.command.length===1} data-decl={matched} data-init={i===0}
              onClick={()=>jump(i)} tabIndex={selected?0:-1} title={'第 '+(i+1)+' 步，'+frames[i].title}
              style={vars({'--scn-depth':depth})} {...provenance(state.place,state.place<0?1:state.command.length)}>
              <span>{line||'·'}</span><code>{state.command.replace(/\s+/g,' ')}</code>
              {selected&&<motion.i aria-hidden="true" layoutId={reduced?undefined:beacon+'-command'}
                transition={transition(duration)}/>}
            </button>
          })}
        </div>
      </div>
      <div className="scn-bindings">
        <div className="scn-action" data-error={error} {...provenance(s.place,s.place<0?1:s.command.length)}>
          <span>当前动作</span><code>{s.command.replace(/\s+/g,' ')}</code>
          <ArrowRight size={15}/><b>{status}</b>
        </div>
        <div className="scn-stack" aria-label="当前可见的符号表链">
          <AnimatePresence initial={false} mode="popLayout">
            {s.levels.map(({id,entries},depth)=>{
              const active=s.focus===id||(s.focus<0&&depth===0)
              const name=id?'块 '+id:'全局表'
              const origin=opening.get(id)??0
              const hidden=new Set(covered)
              entries.forEach(([n])=>covered.add(n))
              return <motion.div key={id} className="scn-level" data-on={active} data-error={active&&error}
                data-bottom={id===0} layout={reduced?false:'position'}
                initial={duration?{opacity:0,y:-18}:false} animate={{opacity:1,y:0}}
                exit={{opacity:0,y:-16}} transition={transition(duration*.8)}>
                <div className="scn-link" aria-hidden="true">
                  {id!==0&&<ArrowDown size={14}/>}
                  {active&&<motion.i layoutId={reduced?undefined:beacon+'-level'} transition={transition(duration)}/>}
                </div>
                <div className="scn-ledger">
                  <button className="scn-level-name" type="button" onClick={()=>jump(origin)}
                    title={'回到建立'+name+'的步骤'}>{name}</button>
                  <div className="scn-entries">
                    {entries.length===0&&<span className="scn-empty">∅</span>}
                    {entries.map(([n,d])=>{
                      const hot=key&&active&&n===s.name
                      const defined=declaration.get(d)??index
                      const origin=states[defined]
                      const title=(hidden.has(n)?'已被内层遮蔽，':'')+'查看 '+n+' 的声明 '+d
                      return <motion.button key={d} type="button" title={title} aria-label={title}
                        onClick={()=>jump(defined)} data-muted={hidden.has(n)} data-match={hot}
                        {...origin?.view==='scope'?provenance(origin.place,origin.command.length):{}}
                        initial={duration?{y:-16,opacity:0}:false} animate={{y:0,opacity:1}}
                        transition={transition(duration)}>
                        {n}<ArrowRight size={12}/><b>{d}</b>
                      </motion.button>
                    })}
                    {active&&(s.action==='miss'||s.action==='missing')&&<span className="scn-not-found">{s.name} ∉ {name}</span>}
                  </div>
                </div>
              </motion.div>
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
    <Caption/>
  </>
}

function Lookahead({s}:{s:Snap<'lookahead'>}) {
  const {source,index,links,jump,duration}=useScan()
  const t=s.token, start=t?.pos??source.length, end=start+(t?.raw.length??0)
  const look=symbol(source[end]??'$')
  const probe=t&&(t.kind==='ID'||t.kind==='NUM'||t.rule==='关键字'||
    (t.raw.length===1&&'<>!=+-/'.includes(t.raw)))
  const next=links[end]
  const take=t?visible(t.raw):'$'
  return <>
    <Tape start={start} end={end} focus={end} next={t?end:undefined} pointer={t?'留':'止'}
      label={t?'识别规则 · '+t.rule:'输入结束'}/>
    {probe&&end<source.length&&<Flight from="borrowed" to={'src'+end} delay={940}>{look}</Flight>}
    <div className="scn-look">
      <div className="scn-lexeme" data-skip={!!t?.skip} {...provenance(start,t?.raw.length)}>
        <small>{t?'当前词素':'结束标记'}</small>
        <code key={index} title={take}>
          {take.length<=14?glyphs(take,start).map(({c,pos},i)=>
            <span key={pos} data-scn-from={'src'+pos} data-scn-delay={i*35}>{c}</span>):take}
        </code>
      </div>
      <div className="scn-peek-box">
        <small>{!t?'扫描完成':probe?'预读并保留':'下一字符'}</small>
        <button type="button" data-scn-at="borrowed" {...provenance(end)} disabled={!t||next===undefined} onClick={()=>next!==undefined&&jump(next)}
          title={t?'定位到下一次扫描':'输入结束'} aria-label={t?'下一字符 '+look+'，定位到下一次扫描':'输入结束'}>
          <span data-scn-from={'src'+end}>{look}</span>{t&&<CornerUpLeft size={15}/>}
        </button>
      </div>
      <div className="scn-conversion" aria-hidden="true">
        <motion.i key={index} initial={duration?{scaleX:0}:false} animate={{scaleX:1}}
          transition={{...transition(duration*.65),delay:duration*.25}}/>
        <ArrowRight size={18}/>
      </div>
      <div className="scn-return" data-skip={!!t?.skip} data-scn-at="release" {...provenance(start,t?.raw.length)}>
        <small>{t?.skip?'不交给语法分析器':'返回类别'}</small>
        <motion.code key={index} initial={duration?{x:-10,opacity:.2}:false} animate={{x:0,opacity:1}}
          transition={{...transition(duration*.6),delay:duration*.48}}>
          {t?.skip?'跳过'+t.kind:t?.kind??'$'}
        </motion.code>
      </div>
    </div>
    <Output/>
    <Caption/>
  </>
}

function Tokens({s}:{s:Snap<'tokens'>}) {
  const {fig,index,states,units,jump,duration}=useScan()
  const t=s.token
  const first=states.find(v=>v?.view==='tokens'&&v.token)
  const start=t?.pos??(first?.view==='tokens'?first.token?.pos:0)??0
  const end=start+(t?.raw.length??0)
  const table=useReveal(index,true)
  const selected=provenance(start,t?.raw.length??units[0]?.raw.length)
  const data=fig.kind==='table'?fig.data:[]
  return <>
    <Tape start={start} end={end} focus={start} terminal="" pointer={t?'取':'起'}
      label={'原文 · '+s.count+' 个词素 · '+s.names+' 个不同名字'}/>
    <div className="scn-pipe">
      <div className="scn-lexeme" {...selected}>
        <small>{t?'词素':'第一个词素'}</small>
        <code data-scn-from={'src'+start} title={t?.raw??units[0]?.raw}>{t?.raw??units[0]?.raw}</code>
      </div>
      <ArrowRight size={18}/>
      <div className="scn-rule" {...selected}>
        <small>模式</small><b>{t?.rule??'等待识别'}</b>
      </div>
      <ArrowRight size={18}/>
      <div className="scn-return" {...selected}>
        <small>词法单元</small>
        <motion.code key={index} initial={duration?{x:-20,opacity:0}:false} animate={{x:0,opacity:1}}
          transition={{...transition(duration*.64),delay:duration*.32}} title={t?.attr}>
          <i>⟨</i>{t?.kind??'类别'}{t?.attr!=='—'&&<>, <b>{t?.attr??'属性'}</b></>}<i>⟩</i>
        </motion.code>
      </div>
    </div>
    {fig.kind==='table'?<div className="scn-table" ref={table} data-pan="">
      <table aria-label="词法单元序列">
        <thead><tr>{fig.head.map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {data.map((r,i)=>{
            const target=units[i].step
            const tip='第 '+r[0]+' 位的 '+r[1]+'，类别 '+r[3]+'，属性 '+r[4]+'，定位到第 '+(target+1)+' 步'
            return <motion.tr key={target} {...provenance(units[i].pos,units[i].raw.length)} data-scn-focus={target===index} data-shared={t?.kind==='ID'&&t.raw===r[1]}
              title={tip} onClick={()=>jump(target)} initial={duration&&target===index?{x:18,opacity:0}:false}
              animate={{x:0,opacity:1}} transition={transition(duration*.78)}>
              {r.map((v,j)=><td key={j}>{j===1?<button type="button" aria-label={tip}>{v}</button>:v}</td>)}
            </motion.tr>
          })}
        </tbody>
      </table>
    </div>:<div className="scn-pending">
      <span>点选词素查看类别和属性</span>
      <div ref={table} data-pan="">{units.map(u=><button type="button" key={u.step} {...provenance(u.pos,u.raw.length)}
        title={'查看第 '+u.step+' 个词素 '+u.raw} onClick={()=>jump(u.step)}>{u.raw}</button>)}</div>
    </div>}
    <Caption/>
  </>
}

function Lex({s}:{s:Snap<'lex'>}) {
  const {values,source,index,duration}=useScan()
  const end=s.begin+s.consumed.length
  const context=values.mode==='右上下文'
  const peek=s.result==='CALL'
  const lanes=[
    {id:'key',title:'目标规则',rule:values.key+(context?'/\\(':''),length:s.targetLength,
      selected:s.result==='KEY'||peek},
    {id:'name',title:'名字规则',rule:'[a-z][a-z0-9]*',length:s.nameLength,selected:s.result==='ID'}
  ]
  if (values.mode==='名字优先') lanes.reverse()
  const width=Math.max(4,s.targetLength,s.nameLength)
  const reason=!s.result?'输入已耗尽':!s.nameLength?s.result==='跳过'?'空白规则':'界符规则':
    s.targetLength===s.nameLength?'等长，先写的规则胜出':peek?'左括号计入长度，随后退回':s.targetLength?'取更长的匹配':'只有名字规则匹配'
  return <>
    <Tape start={s.begin} end={end} focus={peek?end:s.begin} pointer={peek?'留':s.result?'比':'止'}
      next={peek?end:undefined} label={<>{values.mode} · {reason}</>}/>
    {peek&&<Flight from="borrowed" to={'src'+end} delay={1130}>(</Flight>}
    <div className="scn-lanes">
      {lanes.map((lane,i)=>{
        const text=source.slice(s.begin,s.begin+lane.length)
        const hasContext=peek&&lane.id==='key'
        return <div key={lane.id} className="scn-lane" data-lane={lane.id} data-win={lane.selected}>
          <div className="scn-pattern">
            <span>{i+1}</span>
            <div><small>{lane.title}</small><code>{lane.rule}</code></div>
          </div>
          <div className="scn-ruler">
            {Array.from({length:width+1},(_,j)=>
              <i key={j} className="scn-tick" aria-hidden="true" style={{left:pct(j,width)}}>
                {!i&&(j===width||(j%Math.ceil(width/6)===0&&width-j>width/11))&&<b>{j}</b>}
              </i>)}
            {hasContext&&<i data-scn-at="borrowed" aria-hidden="true"
              style={{position:'absolute',left:pct(lane.length-.5,width),top:'50%'}}/>}
            <motion.i className="scn-measure-line" aria-hidden="true" initial={false}
              animate={{width:pct(lane.length,width),opacity:lane.length?1:0}} transition={transition(duration)}/>
            <div className="scn-measure" style={{width:pct(lane.length,width)}}>
              {lane.length>0&&<div key={index} title={text}>
                {Array.from(text,(c,j)=>
                  <span key={j} data-context={hasContext&&j===lane.length-1} {...provenance(s.begin+j)}
                    data-scn-from={width<=9?'src'+(s.begin+j):undefined} data-scn-delay={j*35}>
                    {width<=9?c:''}
                  </span>)}
              </div>}
            </div>
            {!lane.length&&<span className="scn-no-match">{s.result?'未匹配':'—'}</span>}
          </div>
          <div className="scn-length"><b>{lane.length||'—'}</b>
            {lane.selected&&<motion.span key={index} initial={duration?{scale:0}:false} animate={{scale:1}}
              transition={{...transition(duration*.4),delay:duration*.64}}><Check size={16}/></motion.span>}
          </div>
        </div>
      })}
    </div>
    <div className="scn-choice" {...provenance(s.begin,s.consumed.length||1)}>
      {s.result?<><span>本次消费</span><code>{visible(s.consumed)}</code><ArrowRight size={15}/><b data-scn-at="release">{s.result}</b>
        {peek&&<span className="scn-restore"><Undo2 size={15}/>退回 (</span>}</>:<><span>目标词</span><code>{values.key}</code><b>{values.mode}</b></>}
    </div>
    <Output/>
    <Caption/>
  </>
}

type Path = [d:string,x:number,y:number]
type Drawing = {width:number;height:number;points:[number,number][];edges:Record<string,Path>}
const wideDfa:Drawing={
  width:650,height:184,points:[34,130,226,322,418,514,610].map(x=>[x,94]),
  edges:{
    '01':['M55 94 H106',82,78],
    '11':['M118 111 C70 175 190 175 144 113',130,174],
    '12':['M151 94 H202',178,75],
    '23':['M247 94 H298',274,78],
    '33':['M310 111 C262 175 382 175 336 113',322,174],
    '14':['M143 77 C201 10 347 10 404 75',274,14],
    '34':['M343 94 H394',370,78],
    '45':['M439 94 H490',466,78],
    '56':['M535 94 H586',562,78],
    '46':['M431 77 C472 10 556 10 596 75',514,14],
    '66':['M598 111 C550 175 670 175 624 113',610,174],
  }
}
const narrowDfa:Drawing={
  width:320,height:298,points:[[34,85],[157,85],[280,85],[280,168],[157,168],[34,168],[157,258]],
  edges:{
    '01':['M55 85 H133',95,69],
    '11':['M145 68 C97 13 217 13 171 66',157,12],
    '12':['M178 85 H256',218,66],
    '23':['M280 106 V144',254,126],
    '33':['M268 185 C226 247 334 247 294 187',280,246],
    '14':['M157 106 V144',181,126],
    '34':['M259 168 H181',218,153],
    '45':['M136 168 H58',95,153],
    '56':['M34 189 Q34 258 133 258',57,274],
    '46':['M157 189 V234',181,213],
    '66':['M174 246 C239 202 239 314 176 272',244,274],
  }
}

// Recover the exact ordered edge path, including probes abandoned on return.
// A backwards step traverses that same path in the opposite direction.
function traversals({frames,states,previous,index}:Session) {
  const route:{edge:string;reverse:boolean}[]=[]
  const follow=(i:number,reverse:boolean)=>{
    const figure=frames[i].fig
    const edge=figure.kind==='graph'?figure.edges.find(e=>e.active):undefined
    if (edge) route.push({edge:edge.from+edge.to,reverse})
  }
  for(let i=Math.min(previous,index)+1;i<=Math.max(previous,index);i++) {
    const state=states[i]
    if (state?.view!=='number') continue
    if (state.action==='read') follow(i,false)
    if (state.action==='return') {
      for(let j=i-1;j>0;j--){
        const earlier=states[j]
        if (earlier?.view!=='number'||earlier.probe<=state.accepted) break
        if (earlier.action==='read') follow(j,true)
      }
    }
  }
  return index>=previous?route:route.reverse().map(t=>({...t,reverse:!t.reverse}))
}

function NumberDfa({s}:{s:Snap<'number'>}) {
  const session=useScan()
  const {source,fig,frames,states,index,duration,jump,scrubbing}=session
  const region=useRef<HTMLDivElement>(null)
  const prefix=useId().replace(/[^a-z0-9_-]/gi,'')
  const [narrow,setNarrow]=useState(false)
  useLayoutEffect(()=>{
    if (!region.current) return
    const el=region.current
    const measure=()=>setNarrow(el.clientWidth<510)
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  if (fig.kind!=='graph') return null
  const g=narrow?narrowDfa:wideDfa
  const reject=s.action==='reject',done=s.action==='return'
  const back=done?s.probe-s.accepted:0
  const focus=done?s.accepted:s.probe
  const visits=fig.nodes.map(()=>[] as number[])
  const rollback:string[]=[]
  states.forEach((state,i)=>{
    if (state?.view!=='number'||state.action==='return'||state.action==='reject') return
    visits[state.q]?.push(i)
    const plot=frames[i].fig
    if (back&&state.probe>s.accepted&&plot.kind==='graph') {
      const e=plot.edges.find(v=>v.active)
      if(e) rollback.unshift(e.from+e.to)
    }
  })
  const route=duration&&!scrubbing?traversals(session):[]
  const interval=duration*Math.min(1.7,1+.24*(route.length-1))/Math.max(1,route.length)
  const arrow=['base','walk','back']
  const status=back?'退回 '+visible(source.slice(s.accepted,s.probe)):done?'返回 NUM':reject?'无法读入 '+visible(source[s.probe]??'$'):
    s.action==='start'?'初态 q0':s.probe===s.accepted?'记下接受位置':'继续试读'
  return <>
    <Tape start={0} end={s.accepted} focus={focus} pointer={back?'退':reject?'停':done?'留':'F'}
      good trial={s.probe} read={s.action==='read'?s.probe-1:undefined} reject={reject}
      label="初态 q0 · 数字 0…9 · 双圈终态 · F 待读"/>
    <div className="scn-dfa" ref={region}>
      <svg viewBox={'0 0 '+g.width+' '+g.height} data-compact={narrow} role="group" aria-label="数字识别状态图，点击可到达的状态定位">
        <defs>
          {arrow.map(k=><marker id={prefix+k} key={k} markerWidth="8" markerHeight="8" refX="7" refY="4"
            markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0 L8 4 0 8 1.8 4Z" className={'scn-arrow-'+k}/>
          </marker>)}
        </defs>
        {fig.edges.map(edge=>{
          const key=edge.from+edge.to
          const shape=g.edges[key]
          if(!shape) return null
          const [d,x,y]=shape
          const undo=rollback.indexOf(key)
          const tone=undo>=0?'back':edge.active?'walk':'base'
          return <g key={key} className={'scn-curve scn-curve-'+tone}>
            <path d={d} markerEnd={'url(#'+prefix+tone+')'}/>
            <text x={x} y={y} dominantBaseline="central">{edge.label}</text>
          </g>
        })}
        {route.map(({edge,reverse},i)=><motion.path key={index+'-'+i} d={g.edges[edge][0]} className="scn-travel"
          data-return={reverse} initial={{pathOffset:reverse ? .99 : 0,pathLength:.01,opacity:0}}
          animate={{pathOffset:reverse?0:.99,pathLength:.01,opacity:[0,1,1,0]}}
          transition={{duration:interval,delay:interval*i,ease:'easeInOut'}}/>)}
        {fig.nodes.map((node,i)=>{
          const [x,y]=g.points[i], active=i===s.q
          const target=visits[i].find(f=>f>index)??visits[i][0]
          const visit=states[target]
          const tip=node.label+(node.final?'，终态':'，非终态')+
            (target===undefined?'，本次输入未经过':'，定位到第 '+(target+1)+' 步')
          return <g key={i} transform={'translate('+x+' '+y+')'} className="scn-node"
            role={target===undefined?'img':'button'} aria-label={tip} tabIndex={target===undefined?undefined:0}
            data-on={active} data-final={node.final} data-blocked={active&&reject}
            {...visit?.view==='number'&&visit.probe>0?provenance(visit.probe-1):{}}
            onClick={()=>target!==undefined&&jump(target)} onKeyDown={e=>{
              if(target!==undefined&&(e.key==='Enter'||e.key===' ')){e.preventDefault();jump(target)}
            }}>
            <title>{tip}</title>
            <circle className="scn-disc" r={21}/>
            {node.final&&<circle className="scn-ring" r={16.5}/>}
            <text dominantBaseline="central">{node.label}</text>
          </g>
        })}
      </svg>
    </div>
    <div className="scn-dfa-result">
      <span {...provenance(0,s.accepted)}>最近接受 <code>{source.slice(0,s.accepted)||'∅'}</code></span>
      <span className="scn-dfa-status" data-stop={reject} data-back={!!back}>
        {back>0&&<Undo2 size={15}/>}{status}
      </span>
      <span {...provenance(s.accepted,source.length-s.accepted)}>余下 <code>{visible(source.slice(s.accepted))||'∅'}</code></span>
    </div>
  </>
}

function Illustration({session:playback,s}:{session:Playback;s:ScannerState}) {
  const [scrubbing,setScrubbing]=useState(false)
  const session:Session={...playback,scrubbing,setScrubbing,
    duration:scrubbing?Math.min(playback.duration,.09):playback.duration}
  const root=useTransfers(session)
  useLayoutEffect(()=>{
    if (root.current) inspect(root.current,null)
  },[session.index,root])
  return <Context.Provider value={session}>
    <div className="scn" data-view={s.view} data-reduced={session.reduced}>
      <div ref={root} className="scn-instrument" data-scrubbing={scrubbing}
        onPointerOver={e=>!scrubbing&&e.pointerType!=='touch'&&inspect(e.currentTarget,e.target)}
        onPointerLeave={e=>inspect(e.currentTarget,null)}
        onFocus={e=>inspect(e.currentTarget,e.target)}
        onBlur={e=>inspect(e.currentTarget,null)}>
        {s.view==='buffers'?<Buffers s={s}/>:s.view==='scope'?<Scopes s={s}/>:
          s.view==='lookahead'?<Lookahead s={s}/>:s.view==='tokens'?<Tokens s={s}/>:
          s.view==='number'?<NumberDfa s={s}/>:<Lex s={s}/>}
      </div>
    </div>
  </Context.Provider>
}

export default function Scanner(props:VisualProps) {
  const {values,frames,fig,id,index,previous,reduced,speed,fallback}=props
  const source=values.source??''
  const model=useMemo(()=>plan(frames,source),[frames,source])
  const state=scannerState(fig)
  if (!state||!source||model.states.some(s=>!s||s.view!==state.view)) return fallback
  if ((state.view==='number'&&fig.kind!=='graph')||(state.view==='buffers'&&fig.kind!=='trace')) return fallback
  const duration=reduced||index===previous?0:.54/Math.max(.5,speed)
  return <Illustration key={id+JSON.stringify(values)} session={{...props,...model,source,duration}} s={state}/>
}
