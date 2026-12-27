import type { Edge, Figure, Frame, Node } from '@/lab/model'

export type GraphFigure = Extract<Figure, { kind: 'graph' }>
export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
type Tag = Box & { font: number }
type Curve = [Point, Point, Point, Point]
export type PlacedNode = Node & Box & {
  shape: NonNullable<Node['shape']>
  font: number
  noteBox?: Tag
  compactNote?: boolean
  inlineNote?: boolean
  card?: 'record' | 'block'
}
export type PlacedEdge = Edge & {
  key: string
  curve: Curve
  length: number
  labelBox?: Tag
  anchor?: Point
}
export type Drawing = {
  width: number
  height: number
  scale: number
  nodes: PlacedNode[]
  edges: PlacedEdge[]
}

const pt = (x: number, y: number): Point => ({x, y})
const plus = (a: Point, v: Point, s: number) => pt(a.x + s*v.x, a.y + s*v.y)
const diff = (a: Point, b: Point) => pt(a.x-b.x, a.y-b.y)
const norm = (v: Point) => Math.hypot(v.x, v.y)
const dist = (a: Point, b: Point) => norm(diff(a,b))
const unit = (v: Point) => plus(pt(0,0), v, 1/(norm(v) || 1))
const normal = (v: Point) => pt(-v.y, v.x)
const lerp = (a: Point, b: Point, t: number) => plus(a, diff(b,a), t)
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x,max))
const span = (values: number[]) => Math.max(...values) - Math.min(...values)
const units = (s = '') => Array.from(s).reduce((n, c) => n + (/^[\u0000-\u00ff]$/.test(c) ? .615 : 1.02), 0)
const overlap = (a: Box, b: Box, gap=2) =>
  Math.abs(a.x-b.x) < (a.w+b.w)/2+gap && Math.abs(a.y-b.y) < (a.h+b.h)/2+gap
const hits = (p: Point, b: Box, gap=2) =>
  Math.abs(p.x-b.x) < b.w/2+gap && Math.abs(p.y-b.y) < b.h/2+gap

// Include the intervals between samples. A long back edge can otherwise
// graze a block corner between two samples on a wide screen.
function crosses(points: Point[], b: Box, gap: number) {
  const rx=b.w/2+gap,ry=b.h/2+gap
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],c=points[i]
    if(Math.max(a.x,c.x)<b.x-rx || Math.min(a.x,c.x)>b.x+rx ||
      Math.max(a.y,c.y)<b.y-ry || Math.min(a.y,c.y)>b.y+ry) continue
    const dx=c.x-a.x,dy=c.y-a.y
    if(Math.abs((a.x-b.x)*dy-(a.y-b.y)*dx)<=rx*Math.abs(dy)+ry*Math.abs(dx)) return true
  }
  return false
}

export function curvePoint([a,b,c,d]: Curve, t: number): Point {
  const u=1-t
  return pt(
    u*u*u*a.x + 3*u*u*t*b.x + 3*u*t*t*c.x + t*t*t*d.x,
    u*u*u*a.y + 3*u*u*t*b.y + 3*u*t*t*c.y + t*t*t*d.y
  )
}

// De Casteljau subdivision keeps the tip and its tangent attached to the
// visible end of a growing edge. This also preserves the dash pattern.
export function route([a,b,c,d]: Curve, t=1): string {
  const u=lerp(a,b,t), v=lerp(b,c,t), w=lerp(c,d,t)
  const p=lerp(u,v,t), q=lerp(v,w,t), tip=lerp(p,q,t)
  return 'M'+a.x+' '+a.y+' C'+u.x+' '+u.y+' '+p.x+' '+p.y+' '+tip.x+' '+tip.y
}

export function nodeBoundary(n: PlacedNode, vector: Point, gap=0): Point {
  const u=unit(vector), rx=n.w/2, ry=n.h/2
  const x=Math.abs(u.x)/rx, y=Math.abs(u.y)/ry
  const d=n.shape==='circle' ? rx : n.shape==='diamond' ? 1/(x+y) : 1/Math.max(x,y)
  return plus(n,u,d+gap)
}

// All routes use one cubic. Matching path commands allow interpolation, including
// transitions from a straight line to two branches of a reused expression.
function arc(a: PlacedNode, b: PlacedNode, bend: number, end: number, breadth=.5): Curve {
  const offset=normal(unit(diff(b,a)))
  const p=plus(lerp(a,b,breadth),offset,bend)
  const q=plus(lerp(b,a,breadth),offset,bend)
  const start=nodeBoundary(a,diff(p,a),2), finish=nodeBoundary(b,diff(q,b),end)
  return [start,lerp(start,p,2/3),lerp(finish,q,2/3),finish]
}

function loop(n: PlacedNode, outward: Point, end: number, reach: number): Curve {
  const side=normal(outward)
  const far=plus(nodeBoundary(n,outward),outward,reach)
  return [
    nodeBoundary(n,plus(outward,side,-.79),2),
    plus(far,side,-reach*.86), plus(far,side,reach*.86),
    nodeBoundary(n,plus(outward,side,.79),end)
  ]
}

const sample = (curve: Curve) => Array.from({length:29},(_,i)=>curvePoint(curve,i/28))
const pair = (e: Edge) => JSON.stringify([e.from,e.to].sort())

function identify(edges: Edge[]) {
  const counts=new Map<string,number>()
  return edges.map(e=>{
    const k=JSON.stringify([e.from,e.to]), ordinal=counts.get(k)??0
    counts.set(k,ordinal+1)
    return {...e,key:k+ordinal}
  })
}

type Track = PlacedEdge & { samples: Point[] }

function connect(nodes: PlacedNode[], edges: Edge[], plain: boolean, vertical: boolean, narrow: boolean) {
  const lookup=new Map(nodes.map(n=>[n.id,n]))
  const tracks: Track[]=[]
  const end=plain?2:5
  const links=identify(edges).flatMap(e=>{
    const a=lookup.get(e.from), b=lookup.get(e.to)
    if(!a || !b) return []
    return [{a,b,e,pair:pair(e),distance:dist(a,b)}]
  })
  // Route the short links first. A long jump or a return can then arch above
  // the local links without covering an intermediate state or retracing a line.
  links.sort((u,v)=>u.distance-v.distance)
  for(const link of links) {
    const {a,b,e}=link
    const group=links.filter(l=>l.pair===link.pair)
    const i=group.indexOf(link), parallel=group.length>1
    const obstacles=nodes.filter(n=>n!==a && n!==b)
    const curves: { curve:Curve; cost:number }[]=[]
    if(a===b) {
      const directions=vertical?[pt(1,0),pt(-1,0),pt(0,-1),pt(0,1)]:[pt(0,-1),pt(0,1),pt(1,0),pt(-1,0)]
      for(const [j,dir] of directions.entries()) {
        curves.push({curve:loop(a,dir,end,narrow?42:51),cost:j*.8})
        curves.push({curve:loop(a,dir,end,narrow?66:78),cost:6+j})
      }
    } else {
      const lane=group.some(l=>l.e.bend)?0:(i-(group.length-1)/2)*58*(e.from<e.to?1:-1)
      const requested=(e.bend||lane)*(vertical?-1:1)*(narrow?.78:1)
      const side=Math.sign(requested)||1
      const candidates=new Set([requested, ...[28,54,82,118,164,218,290].flatMap(q=>[side*q,-side*q])])
      for(const bend of candidates) {
        const cost=Math.abs(bend-requested)*.1+(bend*requested<0?7:0)
        curves.push({curve:arc(a,b,bend,end),cost})
        if(Math.abs(bend)>=54) curves.push({curve:arc(a,b,bend,end,.12),cost:cost+5})
      }
      // For connections across crowded layers, leave and enter the layer
      // perpendicularly. This avoids cutting through a sibling at either end.
      for(const axis of ['x','y'] as const) {
        const sign=Math.sign(b[axis]-a[axis])
        if(!sign) continue
        const v=axis==='x'?pt(sign,0):pt(0,sign)
        const start=nodeBoundary(a,v,2),finish=nodeBoundary(b,plus(pt(0,0),v,-1),end)
        const gap=sign*(finish[axis]-start[axis])
        if(gap<16) continue
        for(const factor of [.45,.8]) curves.push({
          curve:[start,plus(start,v,gap*factor),plus(finish,v,-gap*factor),finish],
          cost:7+factor*2+Math.abs(requested)*.1
        })
      }
    }
    let best: Track | undefined, score=Infinity
    for(const option of curves.sort((a,b)=>a.cost-b.cost)) {
      let cost=option.cost
      if(cost>=score) continue
      const samples=sample(option.curve)
      if(obstacles.some(n=>crosses(samples,n,5))) cost+=1000
      if(cost>=score) continue
      for(const prior of tracks) {
        let close=0
        for(let j=1;j<samples.length-1;j++) {
          const {x,y}=samples[j]
          if(prior.samples.some(p=>(x-p.x)**2+(y-p.y)**2<32)) close++
        }
        if(close>2) cost+=Math.min(40,(close-2)*2)
        if(parallel && pair(prior)===link.pair && dist(prior.samples[14],samples[14])<20) cost+=300
      }
      const length=samples.slice(1).reduce((d,p,j)=>d+dist(p,samples[j]),0)
      if(length<14) cost+=24
      if(cost<score) {
        best={...e,curve:option.curve,samples,length}
        score=cost
      }
    }
    if(best) tracks.push(best)
  }
  return tracks
}

function measure(figure: GraphFigure, width: number, id: string) {
  const columns=new Set(figure.nodes.map(n=>n.x)).size
  const rows=new Set(figure.nodes.map(n=>n.y)).size
  const tree=figure.nodes.some(n=>n.shape==='circle' && /^[+*/!&|\-]+$/.test(n.label))
    || (figure.plain && figure.edges.length<=figure.nodes.length-1 && rows>1)
  const narrow=width<520 || (!tree && width<columns*(id==='8.4'?101:78)), compact=width<380
  const font=compact?14:narrow?15:width>980?18:16.5
  const labels=figure.nodes.some(n=>units(n.label)>4.5)
  const vertical=narrow && !tree && (columns>=4 || (columns>=3 && labels) || (columns>1 && rows===1))
  const densest=Math.max(...figure.nodes.map(n=>figure.nodes.filter(m=>vertical?m.x===n.x:m.y===n.y).length))
  const tight=narrow && densest*52>width
  const nodes: PlacedNode[]=figure.nodes.map(n=>{
    const xy={x:vertical?n.y:n.x,y:vertical?n.x:n.y}
    if(id==='7.3' || id==='8.4' && n.note) {
      const record=id==='7.3'
      const w=Math.max(units(n.note)*(narrow?12.5:13.5)+19,record?(narrow?94:114):(narrow?74:82))
      const h=record?(narrow?66:76):(narrow?61:69)
      return {...n,...xy,w,h,font,shape:'rect',card:record?'record':'block'}
    }
    const size=font*units(n.label)
    const shape=n.shape??(units(n.label)<=2?'circle':'rect')
    const pad=n.final?23:tight?10:narrow?15:22
    const w=shape==='diamond'?Math.max(76,size*1.55+22)
      :Math.max(tight?30:narrow?41:shape==='circle'?50:58,size+pad)
    const h=shape==='circle'?w:shape==='diamond'?(narrow?58:66):tight?32:narrow?38:44
    return {...n,...xy,w,h,font,shape,compactNote:tight || id==='8.5'&&densest*80>width}
  })
  const xs=nodes.map(n=>n.x), ys=nodes.map(n=>n.y)
  const levels=new Set(ys).size
  const pad=narrow?11:16
  const room=(x:number)=>Math.max(...nodes.filter(n=>n.x===x).map(n=>Math.max(n.w,Math.min(90,noteWidth(n)*13+8))))/2
  const maxW=width-2*pad-room(Math.min(...xs))-room(Math.max(...xs))
  const sideNotes=vertical && nodes.some(n=>n.shape==='diamond' && n.note)
  const spreadX=Math.max(tight?(densest-1)*35:0,Math.min(maxW*(sideNotes?.77:1),
    vertical?Math.max(102,span(xs)*2.75):Math.min(870,Math.max(205,(nodes.length-1)*146))))
  const spreadY=vertical?Math.min(540,(levels-1)*(levels>6?64:id==='7.3'||id==='8.4'?103:83)):
    tree?Math.max(154,(levels-1)*(levels>4?72:84)):clamp(span(ys)*3.15,82,230)
  for(const n of nodes) {
    n.x=(n.x-Math.min(...xs))*spreadX/(span(xs)||1)
    n.y=(n.y-Math.min(...ys))*spreadY/(span(ys)||1)
  }
  // Resolve local conflicts while preserving the author's order and layers.
  // Directly connected states need room for an arrow even on the smallest view.
  const linked=new Map(figure.edges.map(e=>[pair(e),e]))
  for(let k=0;k<48;k++) {
    let settled=true
    for(let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++) {
      const a=nodes[i], b=nodes[j]
      const link=linked.get(pair({from:a.id,to:b.id}))
      const gap=link?(link.label?(narrow?25:30):narrow?22:26):tight?5:10
      const rx=(a.w+b.w)/2+gap, ry=(a.h+b.h)/2+gap
      if(Math.abs(b.x-a.x)>=rx-.02 || Math.abs(b.y-a.y)>=ry-.02) continue
      const axis=Math.abs(b.x-a.x)/rx >= Math.abs(b.y-a.y)/ry?'x':'y'
      const d=b[axis]-a[axis]
      const step=((axis==='x'?rx:ry)-Math.abs(d))*(Math.sign(d)||1)/2
      a[axis]-=step
      b[axis]+=step
      settled=false
    }
    if(settled) break
  }
  return {nodes,vertical,narrow,pad}
}

export const noteLines=(n:PlacedNode)=>n.compactNote?
  (n.note??'').replace(/\s*=\s*/g,'=').split(' · '):[n.note??'']
const noteWidth=(n:PlacedNode)=>Math.max(...noteLines(n).map(units))

// Place labels against actual route samples. Prefer a gap next to a short arc,
// or a label on a long arc. Notes can move to a free side of their own node.
function annotate(nodes: PlacedNode[], tracks: Track[], narrow: boolean, width: number) {
  const font=narrow?12.5:13.5
  const reserved: Box[]=[...nodes]
  const minX=Math.min(...nodes.map(n=>n.x-n.w/2)), maxX=Math.max(...nodes.map(n=>n.x+n.w/2))
  const cost=(b:Box,owner?:Track)=>{
    if(reserved.some(r=>overlap(b,r,3))) return Infinity
    const extension=Math.max(0,minX-b.x+b.w/2)+Math.max(0,b.x+b.w/2-maxX)
    let score=extension*.18+Math.max(0,extension+maxX-minX-width)*.85
    for(const t of tracks) {
      if(t===owner) continue
      if(crosses(t.samples,b,3)) score+=42
    }
    return score
  }
  for(const edge of tracks) {
    if(!edge.label) continue
    const w=units(edge.label)*font+11,h=font+7
    let best=Infinity
    for(const t of [.5,.35,.65,.23,.77]) {
      const p=curvePoint(edge.curve,t)
      const side=normal(unit(diff(curvePoint(edge.curve,t+.01),curvePoint(edge.curve,t-.01))))
      const offset=Math.abs(side.x)*w/2+Math.abs(side.y)*h/2+4
      for(const d of [0,offset,-offset,offset+10,-offset-10,offset+22,-offset-22,offset+32,-offset-32,offset+43,-offset-43]) {
        const b={...plus(p,side,d),w,h,font}
        const coversEnd=hits(edge.curve[0],b,7)||hits(edge.curve[3],b,12)
        const score=cost(b,edge)+Math.abs(d)*.21+Math.abs(.5-t)*17+(coversEnd?55:0)
        if(score<best) {
          edge.labelBox=b
          edge.anchor=Math.abs(d)>offset+2?p:undefined
          best=score
        }
      }
    }
    if(!edge.labelBox) {
      const p=edge.samples[14]
      for(let r=30;r<=165;r+=10) for(let i=0;i<16;i++) {
        const b={x:p.x+r*Math.cos(i*Math.PI/8),y:p.y+r*Math.sin(i*Math.PI/8),w,h,font}
        const score=cost(b,edge)+r
        if(score<best) { edge.labelBox=b; edge.anchor=p; best=score }
      }
    }
    if(edge.labelBox) reserved.push(edge.labelBox)
  }
  for(const n of nodes) {
    if(!n.note || n.card) continue
    const w=noteWidth(n)*font+(n.compactNote?7:10),h=font+7+(noteLines(n).length-1)*(font+2)
    const dx=(n.w+w)/2+5,dy=(n.h+h)/2+5
    let best=40
    for(const [x,y,extra] of [[0,dy,0],[0,-dy,1],[dx,0,3],[-dx,0,3],
      [dx*.45,dy,4],[-dx*.45,dy,4],[dx*.45,-dy,4],[-dx*.45,-dy,4],
      [dx*.7,dy,5],[-dx*.7,dy,5],[dx*.7,-dy,5],[-dx*.7,-dy,5],
      [dx,dy*.6,6],[-dx,dy*.6,6],[dx,-dy*.6,6],[-dx,-dy*.6,6]]) {
      const b={x:n.x+x,y:n.y+y,w,h,font}
      const score=cost(b)+extra
      if(score<best) { n.noteBox=b; best=score }
    }
    if(n.noteBox) reserved.push(n.noteBox)
    else if(n.h>=40 && w<=n.w-8 && !n.final && noteLines(n).length===1) n.inlineNote=true
  }
  return reserved
}

export function layoutGraph(figure: GraphFigure, width: number, id=''): Drawing {
  width=Math.max(1,width)
  if(!figure.nodes.length) return {width,height:160,scale:1,nodes:[],edges:[]}
  const {nodes,vertical,narrow,pad}=measure(figure,width,id)
  const tracks=connect(nodes,figure.edges,!!figure.plain,vertical,narrow)
  const items=annotate(nodes,tracks,narrow,width)
  const path=tracks.flatMap(t=>t.samples)
  const xs=[...items.flatMap(n=>[n.x-n.w/2,n.x+n.w/2]),...path.map(p=>p.x)]
  const ys=[...items.flatMap(n=>[n.y-n.h/2,n.y+n.h/2]),...path.map(p=>p.y)]
  const maxH=vertical?600:nodes.length>=10?403:346
  const scale=Math.min(1,width/(span(xs)+2*pad),maxH/(span(ys)+2*pad))
  const height=Math.ceil(Math.max(narrow?158:184,(span(ys)+2*pad)*scale))
  const dx=(width-scale*span(xs))/2-scale*Math.min(...xs)
  const dy=(height-scale*span(ys))/2-scale*Math.min(...ys)
  const move=(p: Point)=>pt(dx+p.x*scale,dy+p.y*scale)
  const resize=<T extends Tag>(n:T):T=>({...n,...move(n),w:n.w*scale,h:n.h*scale,font:n.font*scale})
  return {width,height,scale,
    nodes:nodes.map(n=>({...resize(n),noteBox:n.noteBox&&resize(n.noteBox)})),
    edges:tracks.map(({samples:_,curve,labelBox,anchor,...e})=>({
      ...e,curve:curve.map(move) as Curve,length:e.length*scale,
      labelBox:labelBox&&resize(labelBox),anchor:anchor&&move(anchor)
    }))
  }
}

// Reserve space across frames with the same authored coordinates. A changing
// value (or a CFG still under construction) should not move every other node.
export function graphLayouts(frames: Frame[], width: number, id='') {
  const groups=new Map<string,GraphFigure[]>()
  for(const {fig} of frames) if(fig.kind==='graph') {
    const k=JSON.stringify([fig.plain,fig.nodes.map(n=>[n.id,n.x,n.y,n.shape])])
    if(!groups.has(k)) groups.set(k,[])
    groups.get(k)!.push(fig)
  }
  const layouts=new Map<GraphFigure,Drawing>()
  for(const group of groups.values()) {
    const nodes=group[0].nodes.map((n,i)=>{
      const same=group.map(f=>f.nodes[i])
      const widest=(field:'label'|'note')=>same.reduce((p,q)=>units(p[field])>=units(q[field])?p:q)[field]
      return {...n,label:widest('label')!,note:widest('note'),final:same.some(s=>s.final)}
    })
    const cache: {drawing:Drawing; ids:Set<string>}[]=[]
    const signature=(e:Edge&{key:string})=>JSON.stringify([e.key,e.label,e.bend])
    for(const fig of group.sort((a,b)=>b.edges.length-a.edges.length)) {
      const edges=identify(fig.edges.map(e=>id==='7.3' && e.from==='R' && !e.label?
        {...e,label:e.to==='P'?'访问链':'控制链'}:e))
      let plan=cache.find(c=>edges.every(e=>c.ids.has(signature(e))))
      if(!plan) {
        plan={drawing:layoutGraph({...fig,nodes,edges},width,id),ids:new Set(edges.map(signature))}
        cache.push(plan)
      }
      const {drawing}=plan
      const current=new Map(edges.map(e=>[e.key,e]))
      layouts.set(fig,{...drawing,
        nodes:drawing.nodes.map((n,i)=>{
          const data=fig.nodes[i]
          return {...n, ...data, x:n.x,y:n.y,shape:n.shape,
            active:data.active,done:data.done,tone:data.tone,final:data.final,note:data.note,jump:data.jump,
            noteBox:data.note?n.noteBox:undefined,inlineNote:!!data.note&&n.inlineNote}
        }),
        edges:drawing.edges.flatMap(e=>{
          const data=current.get(e.key)
          return data?[{...e,...data,active:data.active,dashed:data.dashed}]:[]
        })
      })
    }
  }
  return layouts
}

export type Traversal = { delay: number; duration: number }

// Give each frontier its own interval. Cycles have no unique starting vertex,
// so start them together instead of inventing an order.
export function traversal(drawing: Drawing, before: Drawing | undefined, id: string, index: number, mode?: string) {
  const pruning=id==='8.5' && drawing.nodes.some(n=>n.tone==='teal'||n.tone==='gray')
  const staticLink=id==='7.3' && mode==='访问链' && index===2
  let links=drawing.edges.filter(e=>staticLink || (pruning?!e.dashed:e.active))
  if(!pruning && !links.length && before && id!=='7.3') {
    const old=before.nodes.filter(n=>n.active)
    const now=drawing.nodes.filter(n=>n.active)
    if(old.length===1 && now.length===1 && old[0].id!==now[0].id) {
      const direct=drawing.edges.filter(e=>e.from===old[0].id && e.to===now[0].id)
      if(direct.length===1) links=direct
    }
  }
  const level=new Map<string,number>()
  const pending=new Set(links)
  while(pending.size) {
    const sources=Array.from(pending).filter(e=>!Array.from(pending).some(p=>p.to===e.from))
    for(const e of sources.length?sources:pending) {
      const incoming=links.filter(p=>p.to===e.from && level.has(p.key))
      const step=Math.max(0,...incoming.map(p=>level.get(p.key)!+1))
      level.set(e.key,staticLink && e.from==='R'?2:sources.length?step:0)
      pending.delete(e)
    }
  }
  const count=Math.max(0,...level.values())+1
  const duration=Math.min(.78,1.1/count)
  const times=new Map<string,Traversal>()
  for(const [key,i] of level) times.set(key,{delay:.11+duration*i*.91,duration})
  return times
}
