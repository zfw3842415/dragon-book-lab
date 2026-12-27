import {useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject} from 'react'
import {ArrowRight, ChevronLeft, ChevronRight, X} from 'lucide-react'
import type {Frame, Row, Tone} from '@/lab/model'
import type {VisualProps} from './types'
import './Trace.css'

type Props = VisualProps<'trace'>
type Role = 'source' | 'stack' | 'output' | 'op' | 'data'
type Chip = {id:number; text:string; marked:boolean; col:number}
type Lane = {
  key:string; label:string; role:Role; tone:Tone; chips:Chip[]
  note?:string; aligned:boolean; signature:string
}
type Route = {
  from:Chip; to:Chip; payload:string
  side?:'读取'|'复制'|'共用'; stay?:boolean
}
type Moment = {
  lanes:Lane[]; index:number; columns:number; routes:Route[]
  form?:'scope'|'dispatch'|'calls'|'simd'|'work'
}
type Selection = {lane:string; id?:number}

const vacant = (s:string) => !s || s==='∅' || s==='—'
const symbol = (s:string) => !vacant(s) && s!=='…' && s!=='·' && s!=='?'
const wordWidth = (s:string) => Array.from(s).reduce((n,c) => n+(c.charCodeAt(0)>255 ? 1.7 : 1),0)
const temporary=(s:string)=>s.match(/^(?:param\s+)?(%\d+)(?=\s*=|$)/)?.[1]
const cost=(c:Chip)=>parseInt(c.text.split('·').at(-1)!,10) || 0

// Keep the original spelling and whitespace, including operators and temporaries.
function Listing({text,focus}:{text:string; focus?:string}) {
  return <>{text.split(/(%\d+|\b(?:return|param|call|if|goto|let|true|false)\b|\b(?:R\d+|tmp\d+)\b|\b\d+(?:\.\d+)?\b|→|←|=)/g).map((s,i)=>{
    if (i%2===0) return s
    const type=/^(%|R\d|tmp\d)/.test(s)?'ref':/^\d/.test(s)?'num':/^[=→←]$/.test(s)?'op':'keyword'
    return <span key={i} data-lex={type} data-traced={!!focus && s===focus}>{s}</span>
  })}</>
}

function roleOf(label:string):Role {
  if (/^(未读(输入)?|待处理|输入(窗口)?|正在试读|半区 [AB]|当前单元|维度|右部)$/.test(label)) return 'source'
  if (/(栈|文法符号|语义值|对应的值|待构造|调用路径)$/.test(label)) return 'stack'
  if (/输出|已返回|最近返回|已交出|已通过|^保留$|符号表|全局表|^块 |新增对象/.test(label)) return 'output'
  if (/动作|指令|规则|^声明$|^发出$|^\d+$/.test(label)) return 'op'
  return 'data'
}

// These labels represent columns of one relation, a jump table or a SIMD vector.
// Aligning unrelated rows by accident could suggest a nonexistent dependency.
const columnGroups = [
  ['键值','目标'], ['case','入口','候选'], ['下标','有效位','输入 A','输出 B'],
  ['传入对象','接收变量','返回候选'], ['语句编号','输出'],
]

function describe(fig:Props['fig']):Lane[] {
  const labels = new Map<string,number>()
  const group = columnGroups.find(g => g.every(name => fig.rows.some(r => r.label===name)))
  const make = (row:Row, source=false):Lane => {
    const {label, cells, mark=[], note, tone='blue'} = row
    const nth=labels.get(label) ?? 0
    if (!source) labels.set(label,nth+1)
    const chips=(cells.length ? cells : ['∅']).map((text,col) => ({id:0,text,marked:mark.includes(col),col}))
    return {
      key:source?'source':nth+'-'+label, label, note, tone, chips,
      role:source?'source':roleOf(label), aligned:!!group?.includes(label),
      signature:JSON.stringify([cells,mark,note,tone]),
    }
  }
  const lanes=fig.rows.map(row => make(row))
  if (fig.source) lanes.unshift(make({label:'输入',cells:fig.source,mark:fig.cursor},true))
  return lanes
}

// Some traces name both ends of an operation. Use those explicit roles for
// copies, lookups and dispatches where the original token must remain in place.
function operations(fig:Props['fig'], lanes:Lane[], previous:Lane[]):Pick<Moment,'form'|'routes'> {
  const routes:Route[]=[]
  const [first,second,third]=lanes
  if (first?.label==='全局环境' && second?.label==='内层环境' && third) {
    const global=first.chips[0], local=second.chips[0], result=third.chips[0]
    if (third.label==='f()' && !vacant(result.text)) {
      const from=global.marked ? global : local
      routes.push({from,to:result,payload:from.text.split('=').at(-1)!.trim(),side:'读取'})
    }
    if (third.label==='inc(a)' && !vacant(result.text)) {
      const reference=fig.footer==='引用传递'
      if (reference || !result.marked) {
        const [from,to]=result.marked?[result,local]:[local,result]
        routes.push({from,to,payload:from.text.split('=').at(-1)!.trim(),side:reference?'共用':'复制'})
      }
    }
    return {form:'scope',routes}
  }
  if (first?.label==='调用路径' && second?.label==='参数槽') {
    const line=lanes.at(-1)?.chips[0]
    const slots=second.chips.filter(c=>c.marked)
    if (!third || !line) return {form:'calls',routes}
    if (line.marked) {
      const call=/^%\d+ = call /.test(line.text)
      const sending=slots.filter(c=>line.text==='param '+c.text)
      // Repeated literal arguments can be indistinguishable in the visible
      // three-line excerpt. Do not assign one to the wrong formal parameter.
      for(const c of call ? slots : sending.length===1 ? sending : []) {
        routes.push({from:c,to:line,payload:c.text})
      }
    } else if (previous.at(-1)?.chips[0].marked) {
      const assigned=slots.find(c=>line.text.startsWith(c.text+' = '))
      if (assigned) routes.push({from:line,to:assigned,payload:assigned.text})
    }
    return {form:'calls',routes}
  }
  if (first?.label==='键值' && second?.label==='目标' && third?.label==='待查') {
    const key=first.chips.find(c=>c.marked), query=third.chips[0]
    if (key && key.text===query.text) {
      const dst=second.chips[key.col]
      if (fig.footer?.startsWith('目标入口') && dst) routes.push({from:key,to:dst,payload:dst.text,stay:true})
      else routes.push({from:query,to:key,payload:query.text})
    }
    return {form:'dispatch',routes}
  }
  if (first?.label==='case' && second?.label==='入口') return {form:'dispatch',routes}
  if (third?.label==='输入 A' && lanes[3]?.label==='输出 B') {
    for(const c of third.chips) {
      const b=lanes[3].chips[c.col]
      if (c.marked && b?.marked) routes.push({from:c,to:b,payload:b.text,stay:true})
    }
    return {form:'simd',routes}
  }
  if (lanes.length && lanes.every(l=>/^P\d+$/.test(l.label) && l.note?.endsWith(' 拍'))) return {form:'work',routes}
  return {routes}
}

function preserve(old:Lane, lane:Lane) {
  const a=old.chips, b=lane.chips
  // Slots hold values at fixed addresses. Equal values in other slots are not moves.
  if (lane.aligned || /^(寄存器|内存|参数槽|暂存槽|半区 [AB])$/.test(lane.label)) {
    b.forEach((c,i) => { if (a[i]?.text===c.text) c.id=a[i].id })
    return
  }
  const clipped=[...a,...b].some(c => c.text==='…')
  if ((lane.role==='source' || lane.role==='output') && (clipped || lane.label==='输入窗口')) {
    const x=a.filter(c=>c.text!=='…'), y=b.filter(c=>c.text!=='…')
    // A sliding window can keep the same length after consuming its first
    // token. Prefer the entire overlapping slice to matching a repeated prefix.
    for(let offset=0;offset<x.length;offset++) {
      const n=Math.min(x.length-offset,y.length)
      if (n<2 || !x.slice(offset,offset+n).every((c,j)=>c.text===y[j].text)) continue
      for(let j=0;j<n;j++) y[j].id=x[j+offset].id
      b.forEach((c,j)=>{if(c.text==='…' && a[j]?.text==='…') c.id=a[j].id})
      return
    }
  }
  if (lane.role==='stack' && !clipped) {
    let end=Math.min(a.length,b.length)
    // A marked suffix being reduced can produce its own leftmost symbol (E + T → E).
    const handle=a.findIndex(c => c.marked)
    if (handle>=0 && a.length>b.length && handle+1===b.length && a.slice(handle).every(c=>c.marked)) end=handle
    for(let i=0;i<end && a[i].text===b[i].text;i++) b[i].id=a[i].id
    return
  }
  // Resolve duplicates in unread input from the right. Consuming the FIRST a in
  // a a b must leave the SECOND a on screen. Outputs grow in the opposite direction.
  const reverse=lane.role==='source' && b.length<a.length
  const x=reverse?[...a].reverse():a, y=reverse?[...b].reverse():b
  const lengths=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1))
  for(let i=x.length-1;i>=0;i--) for(let j=y.length-1;j>=0;j--) {
    lengths[i][j]=x[i].text===y[j].text ? 1+lengths[i+1][j+1] : Math.max(lengths[i+1][j],lengths[i][j+1])
  }
  for(let i=0,j=0;i<x.length && j<y.length;) {
    if (x[i].text===y[j].text) y[j++].id=x[i++].id
    else if (lengths[i+1][j]>=lengths[i][j+1]) i++
    else j++
  }
}

// Assign identities over the trajectory once, so manual seeks and reverse steps
// follow the same physical objects as forward playback.
function trajectory(frames:Frame[]) {
  let next=1, previous:Lane[]=[]
  return frames.map(({fig},index):Moment|undefined => {
    if (fig.kind!=='trace') {previous=[]; return}
    const lanes=describe(fig)
    for (const lane of lanes) {
      const old=previous.find(p=>p.key===lane.key)
      if (old) preserve(old,lane)
    }
    const remaining=new Set(lanes.flatMap(l=>l.chips.map(c=>c.id)))
    const outgoing=previous.flatMap(lane => lane.chips
      .filter(c=>!remaining.has(c.id) && symbol(c.text) && c.text!=='$')
      .map(chip=>({chip,lane})))
    for (const lane of lanes) for (const chip of lane.chips) {
      if (chip.id) continue
      const source=outgoing.findIndex(({lane:from,chip:old}) =>
        old.text===chip.text && from.key!==lane.key && lane.label!=='状态栈' &&
        ((from.role==='source' && (lane.role==='stack'||lane.role==='output')) ||
         (from.role==='stack' && lane.role==='output')))
      chip.id=source<0 ? next++ : outgoing.splice(source,1)[0].chip.id
    }
    const ops=operations(fig,lanes,previous)
    previous=lanes
    const columns=Math.max(0,...lanes.filter(l=>l.aligned).flatMap(l=>l.chips.map(c=>wordWidth(c.text))))
    return {lanes,index,columns,...ops}
  })
}

function dimensions(run:(Moment|undefined)[]) {
  let label=0, width=0, load=1
  for(const moment of run) for (const lane of moment?.lanes ?? []) {
    label=Math.max(label,wordWidth(lane.label))
    if (moment?.form==='work') load=Math.max(load,parseInt(lane.note!,10) || 0)
    const compact=lane.chips.length>=9
    const cells=lane.chips.reduce((w,c) => w+Math.max(compact?35:44,
      (lane.aligned ? moment!.columns : wordWidth(c.text))*10+(compact?15:23)),0)
    width=Math.max(width,cells+(lane.note?65:0))
  }
  const heading=Math.min(140,Math.max(64,Math.ceil(label*9+17)))
  const tick=[1,2,4,5,10,15,20,25,30,40,50,60].find(n=>n*6>=load) ?? Math.ceil(load/5)
  const ticks=Array.from({length:Math.max(2,Math.ceil(load/tick))+1},(_,i)=>i*tick)
  return {
    ticks,
    style:{
      '--trc-heading':heading+'px',
      '--trc-width':Math.max(470,Math.ceil(heading+width+48))+'px',
      '--trc-load':ticks.at(-1),
    } as CSSProperties,
  }
}

type Location = {
  left:number; top:number; w:number; h:number; textEnd:number
  lane:Lane; chip:Chip; face:HTMLElement; pointer:HTMLElement|null
}
type Geometry = {moment:Moment; cells:Map<number,Location>; x:number; y:number}
const cx=(r:Location) => r.left+r.w/2
const cy=(r:Location) => r.top+r.h/2
const shift=(x:number,y:number) => 'translate3d('+x+'px,'+y+'px,0)'

function positions(board:HTMLElement,moment:Moment):Geometry {
  const origin=board.getBoundingClientRect()
  const frame=board.closest('.stage-body')?.getBoundingClientRect() ?? origin
  const cells=new Map<number,Location>()
  const slots=board.querySelectorAll<HTMLElement>('[data-trc-slot]')
  let i=0
  for (const lane of moment.lanes) for (const chip of lane.chips) {
    const slot=slots[i++], face=slot?.querySelector<HTMLElement>('.trc-face')
    if (!face) continue
    const r=slot.getBoundingClientRect()
    const pointer=slot.querySelector<HTMLElement>('.trc-pointer')
    const text=face.querySelector<HTMLElement>('.trc-content')
    const textEnd=r.left-origin.left+(text ? face.offsetLeft+text.offsetLeft+text.offsetWidth : r.width)
    cells.set(chip.id,{left:r.left-origin.left,top:r.top-origin.top,w:r.width,h:r.height,textEnd,lane,chip,face,pointer})
  }
  return {moment,cells,x:origin.left-frame.left,y:origin.top-frame.top}
}

function related(a:{lane:Lane;chip:Chip},b:{lane:Lane;chip:Chip},moment:Moment) {
  if (a.chip.id===b.chip.id) return true
  if (a.lane.aligned && b.lane.aligned) return a.chip.col===b.chip.col
  if (moment.form==='scope') return moment.routes.some(r=>
    (r.from===a.chip && r.to===b.chip) || (r.to===a.chip && r.from===b.chip))
  const t=temporary(a.chip.text)
  if (t) return t===temporary(b.chip.text)
  return symbol(a.chip.text) && a.chip.text===b.chip.text
}

function connections(board:HTMLElement, geometry:Geometry, selected?:number) {
  const lines=board.querySelector<SVGSVGElement>('.trc-links')!
  lines.replaceChildren()
  const svg='http://www.w3.org/2000/svg'
  const all=Array.from(geometry.cells.values())
  const focus=selected ? geometry.cells.get(selected) : undefined
  const moment=geometry.moment
  const points=focus ? all.filter(p=>related(p,focus,moment)) : all.filter(p=>p.chip.marked && p.lane.aligned)
  // Keep the typography clear. Short guides only cross the interline gap.
  for (const a of points) {
    if (moment.form==='scope' || moment.form==='calls') continue
    const b=points.find(p=>p.top>=a.top+a.h && p.lane!==a.lane && related(a,p,moment))
    if (!b || b.top-a.top-a.h>46 || (a.lane.aligned && b.lane.aligned && Math.abs(cx(a)-cx(b))>2)) continue
    if (moment.form==='dispatch' && !a.lane.aligned) continue
    const mid=(a.top+a.h+b.top)/2
    const path=document.createElementNS(svg,'path')
    path.setAttribute('d','M'+cx(a)+' '+(a.top+a.h-3)+' C'+cx(a)+' '+mid+' '+cx(b)+' '+mid+' '+cx(b)+' '+(b.top+3))
    if (focus) path.setAttribute('class','trc-link-focus')
    lines.append(path)
  }
  moment.routes.forEach(({from,to,side,stay},i)=>{
    const a=geometry.cells.get(from.id), b=geometry.cells.get(to.id)
    if (!a || !b) return
    const path=document.createElementNS(svg,'path')
    path.dataset.route=String(i)
    path.classList.add('trc-route')
    if (side) {
      const x=Math.max(a.left+a.w,b.left+b.w)+21
      const y=cy(a), z=cy(b), bend=10*Math.sign(z-y)
      path.setAttribute('d','M'+(a.left+a.w+3)+' '+y+' H'+(x-10)+' Q'+x+' '+y+' '+x+' '+(y+bend)+
        ' V'+(z-bend)+' Q'+x+' '+z+' '+(x-10)+' '+z+' H'+(b.left+b.w+4))
      path.classList.toggle('trc-alias',side==='共用')
      const label=document.createElementNS(svg,'text')
      label.setAttribute('x',String(x+6))
      label.setAttribute('y',String((y+z)/2+5))
      label.textContent=side
      const end=document.createElementNS(svg,'path')
      const ex=b.left+b.w+5
      end.setAttribute('d','M'+(ex+5)+' '+(z-4)+' L'+ex+' '+z+' l5 4')
      lines.append(end,label)
    } else if (moment.form==='calls') {
      // Route arguments along the right margin so the moving value never
      // obscures an intervening line of instructions.
      const sending=a.lane.label==='参数槽'
      const [slot,line]=sending?[a,b]:[b,a]
      const x=board.clientWidth-8, y=slot.top+slot.h+3, z=cy(line)
      const ex=Math.min(x-9,line.textEnd+8), sx=cx(slot)
      const out='M'+sx+' '+(y-5)+' Q'+sx+' '+y+' '+(sx+5)+' '+y+
        ' H'+(x-7)+' Q'+x+' '+y+' '+x+' '+(y+7)+' V'+(z-7)+' Q'+x+' '+z+' '+(x-7)+' '+z+' H'+ex
      const back='M'+ex+' '+z+' H'+(x-7)+' Q'+x+' '+z+' '+x+' '+(z-7)+
        ' V'+(y+7)+' Q'+x+' '+y+' '+(x-7)+' '+y+' H'+(sx+5)+' Q'+sx+' '+y+' '+sx+' '+(y-5)
      path.setAttribute('d',sending?out:back)
      path.classList.add('trc-call-guide')
    } else {
      const down=cy(b)>cy(a)?1:-1
      const start=cy(a)+down*Math.min(a.h/2-2,13), end=cy(b)-down*Math.min(b.h/2-2,13)
      const mid=(start+end)/2
      path.setAttribute('d','M'+cx(a)+' '+start+' C'+cx(a)+' '+mid+' '+cx(b)+' '+mid+' '+cx(b)+' '+end)
      if (stay) path.classList.add('trc-internal')
    }
    lines.append(path)
  })
}

function transition(board:HTMLElement, before:Geometry, after:Geometry, speed:number) {
  // Adding a line of code can recenter the whole board within the stage.
  // Translate the old coordinates into the new local coordinate system.
  if (before!==after && (before.x!==after.x || before.y!==after.y)) {
    const dx=before.x-after.x, dy=before.y-after.y
    const cells=new Map<number,Location>()
    before.cells.forEach((p,id)=>cells.set(id,{...p,textEnd:p.textEnd+dx,left:p.left+dx,top:p.top+dy}))
    before={...before,cells}
  }
  const animations:Animation[]=[]
  const effects=board.querySelector<HTMLElement>('.trc-effects')!
  const play=(el:Element, frames:Keyframe[], duration:number, delay=0, easing='cubic-bezier(.2,.72,.24,1)') => {
    animations.push(el.animate(frames,{duration:duration/speed,delay:delay/speed,easing,fill:'backwards'}))
  }
  const adjacent=Math.abs(before.moment.index-after.moment.index)===1
  const sign=before.moment.index<after.moment.index ? 1 : -1
  const departed=Array.from(before.cells.values()).filter(a=>!after.cells.has(a.chip.id))
  const arrivals=Array.from(after.cells.values()).filter(b=>!before.cells.has(b.chip.id))
  const top=(geo:Geometry, lane:Lane) => Array.from(geo.cells.values()).find(p =>
    p.lane.key===lane.key && p.pointer)
  const destinations=new Set(after.moment.routes.map(r=>r.to.id))

  if (before!==after) {
    for (const b of after.cells.values()) {
      if (b.chip.col!==0) continue
      const heading=b.face.closest('.trc-lane')?.querySelector('.trc-heading')
      if (!heading) continue
      const a=Array.from(before.cells.values()).find(t=>t.lane.key===b.lane.key && !t.chip.col)
      if (!a) play(heading,[{opacity:0,transform:shift(0,5)},{opacity:1,transform:'none'}],280)
      else if (Math.abs(cy(a)-cy(b))>1) play(heading,[{transform:shift(0,cy(a)-cy(b))},{transform:'none'}],395)
    }
  }

  // A copied object travels along its measured wire without taking the source
  // out of the document. The path length follows wrapping and the current font.
  after.moment.routes.forEach(({payload},i)=>{
    const path=board.querySelector<SVGPathElement>('[data-route="'+i+'"]')
    if (!path || !path.getTotalLength) return
    const parcel=document.createElement('span')
    parcel.className='trc-parcel'
    parcel.textContent=payload
    effects.append(parcel)
    const length=path.getTotalLength()
    const flight=Array.from({length:25},(_,j)=>{
      const p=path.getPointAtLength(length*j/24)
      return {transform:shift(p.x,p.y)+' translate(-50%,-50%)',opacity:Math.min(1,j/3,(24-j)/4)}
    })
    const stagger=after.moment.form==='calls'?115:36
    play(parcel,flight,after.moment.form==='simd'?420:590,105+i*stagger,'cubic-bezier(.32,.08,.33,1)')
  })
  for (const part of board.querySelectorAll<HTMLElement>('.trc-meter [data-fill]')) {
    if (!before.cells.has(Number(part.dataset.fill)) || before===after) {
      play(part,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],660,95)
    }
  }

  function fly(a:Location,b:Location) {
    const dx=cx(a)-cx(b), dy=cy(a)-cy(b)
    const bend=Math.min(18,Math.abs(dy)*.18)
    const turnX=Math.abs(dx)<38 ? 13 : 0
    const easing='cubic-bezier(.28,.13,.25,1)'
    const flight=Array.from({length:21},(_,j)=>{
      const t=j/20, q=4*t*(1-t)
      return {transform:shift(dx*(1-t)+q*turnX,dy*(1-t)-q*bend),zIndex:6}
    })
    play(b.face,flight,630,0,easing)
    const wire=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const path=document.createElementNS(wire.namespaceURI!,'path')
    path.setAttribute('d','M'+cx(a)+' '+cy(a)+' Q'+(cx(b)+dx/2+2*turnX)+' '+(cy(b)+dy/2-2*bend)+' '+cx(b)+' '+cy(b))
    path.setAttribute('pathLength','1')
    wire.append(path)
    effects.append(wire)
    play(path,[{strokeDashoffset:'1',opacity:.55},{strokeDashoffset:'0',opacity:0}],670,0,easing)
  }

  for (const a of departed) {
    if (!symbol(a.chip.text)) continue
    const ghost=document.createElement('span')
    ghost.className=a.face.className+' trc-ghost'
    ghost.dataset.tone=a.lane.tone
    ghost.textContent=a.chip.text
    Object.assign(ghost.style,{left:a.left+'px',top:a.top+'px',width:a.w+'px',height:a.h+'px'})
    effects.append(ghost)
    const stack=a.lane.role==='stack'
    const merge=stack && adjacent ? arrivals.find(p=>p.lane.key===a.lane.key && symbol(p.chip.text)) : undefined
    const out=merge ? shift(cx(merge)-cx(a),cy(merge)-cy(a)-4)
      : stack ? shift(12,-10) : a.lane.role==='source' ? shift(-12*sign,0) : shift(0,-7*sign)
    play(ghost,[{opacity:.9,transform:'none'},{opacity:0,transform:out}],merge ? 320 : 210)
  }
  for (const b of after.cells.values()) {
    if (before===after) {
      if (destinations.has(b.chip.id)) play(b.face,[{opacity:0,transform:shift(0,-5)},{opacity:1,transform:'none'}],300,390)
      else if (b.chip.marked) play(b.face,[{opacity:.55},{opacity:1}],260)
      continue
    }
    const a=before.cells.get(b.chip.id)
    const pointer=b.pointer
    if (pointer) {
      const last=top(before,b.lane)
      if (last) {
        const dx=cx(last)-cx(b), dy=last.top-b.top
        if (Math.abs(dx)+Math.abs(dy)>1) play(pointer,[{transform:shift(dx,dy)},{transform:'none'}],410)
      } else play(pointer,[{transform:shift(0,-5),opacity:0},{transform:'none',opacity:1}],275)
    }
    if (a) {
      if (a.lane.key!==b.lane.key) {fly(a,b); continue}
      const dx=cx(a)-cx(b), dy=cy(a)-cy(b)
      if (Math.abs(dx)+Math.abs(dy)>1) {
        play(b.face,[{transform:shift(dx,dy)},{transform:'none'}],395)
      } else if (b.chip.marked && !a.chip.marked) {
        play(b.face,[{color:'var(--body)'},{color:'var(--blue)'}],345)
      }
      continue
    }
    const stack=b.lane.role==='stack'
    const popped=stack && adjacent ? departed.find(p=>p.lane.key===b.lane.key && symbol(p.chip.text)) : undefined
    const delay=Math.min(6,arrivals.filter(t=>t.lane===b.lane && t.chip.col<b.chip.col).length)*28
    const start=popped ? shift(cx(popped)-cx(b),cy(popped)-cy(b)-6)
      : stack ? shift(11,-8) : b.lane.role==='source' ? shift(12*sign,0)
      : b.lane.role==='output' ? shift(-8,-4) : shift(0,7*sign)
    play(b.face,[{opacity:0,transform:start},{opacity:1,transform:'none'}],
      stack?385:315,delay+(destinations.has(b.chip.id)?395:popped?160:75))
  }
  return () => {
    animations.forEach(a=>a.cancel())
    effects.replaceChildren()
  }
}

function useTransfer(root:RefObject<HTMLDivElement|null>, moment:Moment, previous:number, speed:number, reduced:boolean, selected?:number) {
  const snapshot=useRef<Geometry|undefined>(undefined)
  const selection=useRef(selected)
  useLayoutEffect(()=>{
    selection.current=selected
    if (root.current && snapshot.current) connections(root.current,snapshot.current,selected)
  },[root,selected])

  useLayoutEffect(()=>{
    const board=root.current
    if (!board) return
    const before=snapshot.current
    const after=positions(board,moment)
    snapshot.current=after
    connections(board,after,selection.current)
    const animate=!reduced && !board.closest('.reduced') && typeof board.animate==='function'
    const origin=before?.moment.index===previous ? before : after
    const stop=animate && before?.moment!==moment ? transition(board,origin,after,Math.max(.5,speed)) : undefined
    if (typeof ResizeObserver==='undefined') return stop
    const observer=new ResizeObserver(()=>{
      snapshot.current=positions(board,moment)
      connections(board,snapshot.current,selection.current)
    })
    observer.observe(board)
    if (board.parentElement) observer.observe(board.parentElement)
    return ()=>{observer.disconnect();stop?.()}
  },[root,moment,previous,reduced,speed])
}

function Inspector({lane,chip,run,index,jump,locate,close}:{
  lane:Lane; chip?:Chip; run:(Moment|undefined)[]; index:number; jump:Props['jump']
  locate:(index:number,lane:Lane,chip:Chip)=>void; close:()=>void
}) {
  const rowAt=(i:number)=>run[i]?.lanes.find(l=>l.key===lane.key)
  let start=index, end=index
  while(start>0 && rowAt(start-1)?.signature===lane.signature) start--
  while(end<run.length-1 && rowAt(end+1)?.signature===lane.signature) end++
  const previous=rowAt(start-1), next=rowAt(end+1)
  const origin=chip && run[start-1]?.lanes.find(l=>l.key!==lane.key && l.chips.some(c=>c.id===chip.id))
  const temp=chip && run[index]?.form==='calls' && temporary(chip.text)
  // The three-line instruction window may no longer show the assignment.
  // A temporary's definition stays addressable from each later use.
  const definition=temp && run.find(m=>m?.form==='calls' && m.index<index && m.lanes.some(l=>l.chips[0]?.text.startsWith(temp+' = ')))
  const declaration=definition && definition.lanes.find(l=>l.chips[0]?.text.startsWith(temp+' = '))
  const from=chip && run[index]?.form==='work' ? lane.chips.slice(0,chip.col).reduce((t,c)=>t+cost(c),0) : 0
  const display=(row:Lane,old=false) => <code className="trc-history-line">
    {row.chips.map(c=><span key={c.id} data-marked={c.marked} data-changed={!!previous && !(old?lane:previous).chips.some(x=>x.id===c.id)}>{c.text||' '}</span>)}
    {row.note && <small>{row.note}</small>}
  </code>
  return <div className="trc-history" data-tone={lane.tone}>
    <div className="trc-history-title">
      <b>{lane.label}</b>
      {chip && <code>{chip.text || '空格'}</code>}
      {origin && <span>来自{origin.label}</span>}
      {!!definition && !!declaration && declaration.key!==lane.key && <button type="button" title={'定位 '+temp+' 的定义'}
        onClick={()=>locate(definition.index,declaration,declaration.chips[0])}>第 {definition.index+1} 步定义</button>}
      {chip && run[index]?.form==='work' && cost(chip)>0 && <span>执行时段 [{from}, {from+cost(chip)})</span>}
      <button type="button" className="trc-close" onClick={close} aria-label="关闭变化记录" title="关闭变化记录"><X size={16}/></button>
    </div>
    <div className="trc-history-main">
      {previous && <>{display(previous,true)}<ArrowRight size={16}/></>}
      {display(lane)}
    </div>
    <div className="trc-history-actions">
      {previous && <button type="button" onClick={()=>jump(start-1)} title="查看变化前的状态"><ChevronLeft size={14}/>第 {start} 步</button>}
      {start===index ? <span>第 {start+1} 步{previous?'变化':'出现'}</span>
        : <button type="button" onClick={()=>jump(start)} title="定位本次变化">第 {start+1} 步{previous?'变化':'出现'}</button>}
      {next && <button type="button" onClick={()=>jump(end+1)} title="查看下一次变化">第 {end+2} 步<ChevronRight size={14}/></button>}
    </div>
  </div>
}

function TraceBoard({fig,frames,index,previous,speed,reduced,jump,pause}:Props) {
  const board=useRef<HTMLDivElement>(null)
  const details=useId()
  const [pick,select]=useState<Selection>()
  const [peek,preview]=useState<number>()
  const run=useMemo(()=>trajectory(frames),[frames])
  const {style,ticks}=useMemo(()=>dimensions(run),[run])
  const moment=run[index]!
  const target=pick && (moment.lanes.find(l=>l.chips.some(c=>c.id===pick.id)) ?? moment.lanes.find(l=>l.key===pick.lane))
  const chosen=target?.chips.find(c=>c.id===pick?.id)
  const pinned=chosen?.id ?? peek
  const activeLane=moment.lanes.find(l=>l.chips.some(c=>c.id===pinned))
  const activeChip=activeLane?.chips.find(c=>c.id===pinned)
  const ref=activeChip && temporary(activeChip.text)
  useTransfer(board,moment,previous,speed,reduced,activeChip?.id)
  const close=()=>{
    const trigger=board.current?.querySelector<HTMLButtonElement>('.trc-slot[aria-pressed=true]')
      ?? board.current?.querySelector<HTMLButtonElement>('.trc-heading[aria-expanded=true]')
    select(undefined)
    trigger?.focus({preventScroll:true})
  }
  const inspect=(l:Lane,c?:Chip)=>{
    pause()
    select(target===l && c===chosen ? undefined : {lane:l.key,id:c?.id})
  }
  const locate=(time:number,lane:Lane,chip:Chip)=>{
    select({lane:lane.key,id:chip.id})
    jump(time)
  }
  const linked=(lane:Lane,chip:Chip)=>activeLane && activeChip && related({lane,chip},{lane:activeLane,chip:activeChip},moment)
  const dispatch=moment.form==='dispatch'
  const query=dispatch && moment.lanes[0].label==='case' ? fig.caption?.match(/^待查键\s+(-?\d+)/)?.[1] : undefined
  const probe=moment.lanes[0]?.chips.find(c=>c.marked)
  const relation=query && probe ? +query===+probe.text ? '=' : fig.caption?.includes('二分') ? (+query<+probe.text?'<':'>') : '≠' : ''
  const comparison=probe && relation ? query+' '+relation+' '+probe.text : ''
  const destination=dispatch && fig.footer?.startsWith('目标入口 ')
  return <div className="trc" data-reduced={reduced} data-layout={moment.form}
    style={{...style,'--trc-count':moment.lanes[0]?.chips.length||1} as CSSProperties}
    onKeyDown={e=>{
    if(e.key==='Escape' && target){e.preventDefault();e.stopPropagation();close()}
  }}>
    {fig.caption && <div className="trc-caption"><Listing text={fig.caption} focus={ref}/></div>}
    <div className="trc-board" ref={board} data-dense={moment.lanes.length>=5} data-form={moment.form}
      data-probing={!!query} data-miss={!!relation && relation!=='='}
      data-brief={!moment.form && moment.lanes.every(l=>!l.note && l.chips.length===1 && wordWidth(l.chips[0].text)<=10)}
      data-scalar={(!moment.form || moment.form==='scope') && moment.lanes.every(l=>l.chips.length===1 && l.role!=='source' && l.role!=='stack')}
      style={{'--trc-column':Math.max(2,moment.columns)+'ch'} as CSSProperties}>
      <svg className="trc-links" aria-hidden="true"/>
      {moment.lanes.map(lane=>{
        const {chips,role,label}=lane
        const scan=role==='source' || (moment.form==='dispatch' && lane===moment.lanes[0])
        const cursor=scan ? chips.reduce((p,c)=>c.marked?c.col:p,-1)
          : role==='stack' && !vacant(chips.at(-1)!.text) ? chips.length-1 : -1
        return <div key={lane.key} className="trc-lane" data-role={role} data-tone={lane.tone}
          data-mask={label==='有效位'||label==='候选'} data-params={label==='参数槽'}
          data-line={/^\d+$/.test(label)} data-current={chips.some(c=>c.marked)}
          data-picked={target===lane} data-compact={chips.length>=9} data-aligned={lane.aligned}>
          <button type="button" className="trc-heading" aria-expanded={target===lane} aria-controls={details}
            onClick={()=>inspect(lane)} title={'查看'+label+'的变化记录'}>
            {label}
          </button>
          <div className="trc-track">
            {chips.map(chip=>{
              const selected=chip===chosen
              const field=moment.form==='scope' && chip.text.match(/^(.*?)(\s+(?:=|→)\s+)(-?\d+)$/)
              const tag=role==='stack' && cursor===chip.col ? '栈顶' : scan && chip.marked ? '当前读取' : chip.marked ? '当前高亮' : ''
              const caption=label+' · 第 '+(chip.col+1)+' 项'+(tag?' · '+tag:'')+' · '+(chip===probe && comparison ? comparison : chip.text || '空格')
              return <button key={chip.id} type="button" data-trc-slot="" className="trc-slot"
                data-linked={!!linked(lane,chip)} data-active={chip.marked} data-vacant={vacant(chip.text)}
                data-wide={wordWidth(chip.text)>16} aria-pressed={selected} aria-controls={details} aria-label={caption}
                onPointerEnter={e=>{if(e.pointerType!=='touch') preview(chip.id)}}
                onPointerLeave={()=>preview(undefined)} onFocus={()=>preview(chip.id)} onBlur={()=>preview(undefined)}
                title={caption+'，点击查看变化'} onClick={()=>inspect(lane,chip)}>
                <span className={'trc-face'+(chip.marked?' trc-marked':'')}>
                  {field ? <span className="trc-content trc-field"><span><Listing text={field[1]}/></span>
                    <span data-lex="op">{field[2]}</span><span>{field[3]}</span></span>
                    : <span className="trc-content"><Listing text={chip.text || ' '} focus={ref}/></span>}
                </span>
                {label==='参数槽' && !vacant(chip.text) && <span className="trc-ordinal" aria-hidden="true">{chip.col+1}</span>}
                {chip.col===cursor && <span className="trc-pointer" aria-hidden="true">
                  {chip===probe && comparison && <span className="trc-probe">{comparison}</span>}
                </span>}
              </button>
            })}
            {moment.form==='work' && <div className="trc-meter" aria-hidden="true">
              {chips.map(c=>!vacant(c.text) && <i key={c.id} data-fill={c.id} data-live={c.marked}
                data-linked={!!linked(lane,c)}
                style={{width:'calc(100% * '+cost(c)+' / var(--trc-load))'}}/>)}
            </div>}
            {moment.form==='work' && lane===moment.lanes.at(-1) && <div className="trc-axis" aria-hidden="true">
              {ticks.map(t=><span key={t}>{t}</span>)}
            </div>}
          </div>
          {lane.note && <span className="trc-note">{lane.note}</span>}
        </div>
      })}
      <div className="trc-effects" aria-hidden="true"/>
    </div>
    {fig.footer && <div className="trc-footer" data-destination={destination}>{fig.footer}</div>}
    <div id={details} className="trc-details" hidden={!target} role="region" aria-label="变化记录">
      {target && <Inspector lane={target} chip={chosen} run={run} index={index} jump={jump} locate={locate} close={close}/>}
    </div>
  </div>
}

export default function Trace(props:Props) {
  if (props.frames[props.index]?.fig.kind!=='trace') return props.fallback
  return <TraceBoard key={props.id+JSON.stringify(props.values)} {...props}/>
}
