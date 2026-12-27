import {useEffect, useId, useRef, type CSSProperties} from 'react'
import {motion} from 'motion/react'
import {Binary, Boxes, Braces, Check, ChevronRight, CircuitBoard, CodeXml, Combine, Cpu, FileCode2, FolderTree, Grid2X2, Layers, MemoryStick, Search, SquarePen, Workflow} from 'lucide-react'
import type {Figure, Node, Row} from '@/lab/model'
import {Machine} from './Machine'
import {cn} from '@/lib/utils'
type Fig<K extends Figure['kind']>=Extract<Figure,{kind:K}>
const icons:Record<string,typeof CodeXml>={binary:Binary,cpu:Cpu,code:CodeXml,stack:Layers,layers:Layers,tree:FolderTree,search:Search,check:Check,grid:Grid2X2,edit:SquarePen,file:FileCode2,box:Boxes,boxes:Boxes,flow:Workflow,chip:CircuitBoard,merge:Combine,braces:Braces,memory:MemoryStick}
function Flow({fig,jump}:{fig:Fig<'flow'>;jump:(n:number)=>void}){
  return <div className="scene flow-scene">
    {fig.sub&&<div className="scene-caption">{fig.sub}</div>}
    <div className="flow-items">
      {fig.blocks.map(([title,value,icon],i)=>{
        const Ico=icons[icon??'']??[FileCode2,Braces,Layers,Combine,Cpu,Check][i%6]
        const active=i===fig.active
        const content=<><span className="flow-symbol"><Ico strokeWidth="1.75"/></span><b>{title}</b><code>{value}</code></>
        return <div key={title+i} className={cn('flow-unit',active&&'active',i<fig.active&&'past')}>
          {i>0&&<span className="flow-link"><i/><ChevronRight size={16}/></span>}
          {fig.jump?<button type="button" onClick={()=>jump(i)} className="flow-box" aria-pressed={active}>{content}</button>:<div className="flow-box">{content}</div>}
        </div>
      })}
    </div>
    {fig.value&&fig.value!==fig.blocks[fig.active]?.[1]&&<div className="scene-footer">{fig.value}</div>}
  </div>
}
function Tokens({cells,mark=[],neutral=false}:{cells:string[];mark?:number[];neutral?:boolean}){
  const counts=new Map<string,number>()
  return <div className={cn('cell-list',neutral&&'neutral-tiles')}>{cells.map((v,i)=>{
    const index=counts.get(v)??0;counts.set(v,index+1)
    return <motion.span key={v+'-'+index} layout="position" initial={{opacity:.35,y:6}} animate={{opacity:1,y:0}} transition={{duration:.24}} className={cn('cell',mark.includes(i)&&'highlight',v.length>=16&&'wide-cell')}>{v||' '}</motion.span>
  })}{!cells.length&&<span className="no-cells">∅</span>}</div>
}
function DataRows({rows}:{rows:Row[]}){
  return <div className="data-rows">{rows.map(({label,cells,mark,tone,note},i)=><div className={'data-row tone-'+(tone??'blue')} key={label+i}>
    <span className="row-label">{label}</span><Tokens cells={cells} mark={mark}/>{note&&<span className="row-note">{note}</span>}
  </div>)}</div>
}
function Trace({fig}:{fig:Fig<'trace'>}){
  return <div className="scene">
    {fig.caption&&<div className="scene-caption">{fig.caption}</div>}
    {fig.source&&<Tokens cells={fig.source} mark={fig.cursor} neutral/>}
    <DataRows rows={fig.rows}/>
    {fig.footer&&<div className="scene-footer">{fig.footer}</div>}
  </div>
}
const len=(t:string)=>[...t].reduce((n,c)=>n+(c.charCodeAt(0)>255?1.72:1),0)
const limit=(x:number,min:number,max:number)=>Math.max(min,Math.min(x,max))
function Graph({fig,jump}:{fig:Fig<'graph'>;jump:(n:number)=>void}){
  const stem='net'+useId().replaceAll(/[^a-zA-Z0-9]/g,'')
  const width=800
  const height=fig.nodes.length>12?328:267
  const nodes=fig.nodes.map(n=>{
    const circle=n.shape==='circle'||n.shape==null&&len(n.label)<=3
    const w=circle?Math.max(48,Math.min(90,len(n.label)*9+17)):Math.min(Math.max(65,len(n.label)*9.3+24),210)
    const h=circle?w:n.shape==='diamond'?57:44
    return {...n,circle,w,h,
      x:limit(n.x*width/100,w/2+5,width-w/2-5),
      y:limit(n.y*height/100,h/2+7,height-h/2-(n.note?24:7))}
  })
  const map=new Map(nodes.map(n=>[n.id,n]))
  const hotColor='var(--blue)'
  function boundary(n:typeof nodes[number],dx:number,dy:number){
    if(n.circle)return n.w/2
    return Math.min(n.w/2/Math.abs(dx||.001),n.h/2/Math.abs(dy||.001))
  }
  const lines=fig.edges.map(({from,to,label,bend=0,active,dashed},i)=>{
    const a=map.get(from), b=map.get(to)
    if(!a||!b)return null
    const color=active?hotColor:'var(--edge)'
    let path='',cx=0,cy=0
    if(from===to){
      const dir=a.y>68?-1:1
      const x=a.x,y=a.y+dir*a.h*.36
      path='M'+(x-14)+' '+y+' C '+(x-49)+' '+(y+dir*60)+', '+(x+49)+' '+(y+dir*60)+', '+(x+16)+' '+(y+dir*3)
      cx=x;cy=y+dir*45
    }else{
      const dx=b.x-a.x,dy=b.y-a.y,dist=Math.hypot(dx,dy)||1
      const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2
      const qx=midX-dy/dist*bend,qy=midY+dx/dist*bend
      const d1=Math.hypot(qx-a.x,qy-a.y)||1,d2=Math.hypot(qx-b.x,qy-b.y)||1
      const ux=(qx-a.x)/d1,uy=(qy-a.y)/d1,vx=(qx-b.x)/d2,vy=(qy-b.y)/d2
      const da=boundary(a,ux,uy)+2,db=boundary(b,vx,vy)+(fig.plain?2:6)
      const sx=a.x+da*ux,sy=a.y+da*uy,ex=b.x+db*vx,ey=b.y+db*vy
      path='M'+sx+' '+sy+' Q'+qx+' '+qy+' '+ex+' '+ey
      cx=(sx+2*qx+ex)/4;cy=(sy+2*qy+ey)/4
    }
    const ww=(label?len(label):1)*8.7+13
    return <g key={from+'-'+to+i} className={cn(active&&'hot-edge')}>
      <path d={path} stroke={color} strokeWidth={active?2.7:1.9} strokeDasharray={dashed?'6 5':undefined} markerEnd={fig.plain?undefined:'url(#'+stem+(active?'on':'off')+')'} fill="none"/>
      {active&&<path d={path} className="path-light" strokeWidth="3" fill="none" pathLength="100" strokeDasharray="7 93" strokeLinecap="round"/>}
      {label&&<g transform={'translate('+limit(cx,ww/2+1,width-ww/2-1)+' '+limit(cy,13,height-13)+')'}>
        <rect x={-ww/2} y="-11" width={ww} height="22" rx="7" fill="var(--scene)" opacity=".96"/>
        <text fill={active?hotColor:'var(--sub)'} fontSize="14" y="5" textAnchor="middle" fontWeight={active?670:540}>{label}</text>
      </g>}
    </g>
  })
  const interaction=(n:Node)=>n.jump==null?{}:{'aria-label':'跳到 '+n.label,tabIndex:0,role:'button',onClick:()=>jump(n.jump!),onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();jump(n.jump!)}}}
  return <div className="scene graph-scene">
    {fig.caption&&<div className="scene-caption">{fig.caption}</div>}
    {fig.source&&<Tokens cells={fig.source} mark={fig.cursor} neutral/>}
    <div className="graph-scroll"><svg className="network" viewBox={'0 0 '+width+' '+height} style={{'--ratio':width/height} as CSSProperties}>
      <defs>{['on','off'].map((s,i)=><marker key={s} id={stem+s} viewBox="0 0 10 10" markerWidth="6" markerHeight="6" refX="8" refY="5" orient="auto-start-reverse">
        <path d="M1 1L9 5L1 9L3 5Z" fill={i===0?hotColor:'var(--edge)'}/>
      </marker>)}</defs>
      {lines}
      {nodes.map(n=><g className={cn('net-node','tone-'+(n.tone??(n.done?'teal':'blue')),n.active?'hot':(n.done||n.tone)&&'visited')} key={n.id} transform={'translate('+n.x+' '+n.y+')'} {...interaction(n)}>
        <title>{n.label}{n.note?' · '+n.note:''}</title>
        <motion.g initial={{opacity:.2,scale:.92}} animate={{opacity:1,scale:1}} transition={{duration:.25}}>
          {n.shape==='diamond'?<path d={'M0 '+(-n.h/2)+' L'+n.w/2+' 0 L0 '+n.h/2+' L'+(-n.w/2)+' 0Z'} className="net-bg"/>:
          <rect x={-n.w/2} y={-n.h/2} width={n.w} height={n.h} rx={n.circle?n.w/2:12} className="net-bg"/>}
          {n.final&&<rect x={-n.w/2+4} y={-n.h/2+4} width={n.w-8} height={n.h-8} rx={n.circle?n.w/2:9} stroke="currentColor" strokeWidth="1.5" fill="none"/>}
          <text textAnchor="middle" y="5.2" fill="currentColor" fontWeight="650" fontSize={limit((n.w-11)*1.64/Math.max(1,len(n.label)),10,17)}>{n.label}</text>
          {n.note&&<text textAnchor={n.x<len(n.note)*4?'start':width-n.x<len(n.note)*4?'end':'middle'} y={n.h/2+18} fontSize="14" fill="var(--sub)">{n.note}</text>}
        </motion.g>
      </g>)}
    </svg></div>
    {fig.footer&&<div className="scene-footer">{fig.footer}</div>}
  </div>
}
function Grid({fig}:{fig:Fig<'table'>}){
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const node=ref.current, cell=node?.querySelector<HTMLTableCellElement>('td.selected')??node?.querySelector<HTMLTableCellElement>('tr.selected td')
    if(!node||!cell)return
    const r=cell.getBoundingClientRect(), f=node.getBoundingClientRect()
    if(r.top<f.top+36||r.bottom>f.bottom)node.scrollTop+=r.top-f.top-f.height/2
    if(r.left<f.left||r.right>f.right)node.scrollLeft+=r.left-f.left-f.width/2
  },[fig])
  return <div className={'scene tone-'+(fig.tone??'blue')}>
    {fig.caption&&<div className="scene-caption">{fig.caption}</div>}
    <div className="scene-table" ref={ref}>
      <table><thead><tr>{fig.head.map((t,i)=><th scope="col" key={i}>{t}</th>)}</tr></thead>
      <tbody>{fig.data.map((line,i)=><tr key={i} className={cn(fig.row===i&&'selected')}>{line.map((v,j)=><td key={j} className={cn(fig.active?.some(([a,b])=>a===i&&b===j)&&'selected')}>{v}</td>)}</tr>)}</tbody></table>
    </div>
    {fig.footer&&<div className="scene-footer">{fig.footer}</div>}
  </div>
}
function Memory({fig}:{fig:Fig<'memory'>}){
  return <div className="scene memory-scene">
    <div className="scene-caption">{fig.title}</div>
    <div className={cn('memory-layout',fig.vertical&&'vertical')}>
      <div className="memory-slots">
      {fig.slots.map((s,i)=><motion.div key={s.label+i} layout="position" initial={{opacity:.3,y:-6}} animate={{opacity:1,y:0}} transition={{duration:.26}} className={cn('memory-slot tone-'+(s.tone??'blue'),s.hot&&'hot')} style={{flexGrow:s.length??1}}>
        {s.label}
      </motion.div>)}
      </div>
      {fig.side&&<DataRows rows={fig.side}/>}
    </div>
    {fig.footer&&<div className="scene-footer">{fig.footer}</div>}
  </div>
}
function MatrixDraw({matrix,sizes}:{matrix:Fig<'matrix'>|NonNullable<Fig<'matrix'>['second']>;sizes?:[string,string]}){
  const {w,h,active,visited,labels,title}=matrix
  return <div className="matrix-block">
    {title&&<b>{title}</b>}
    <div className="matrix-grid" style={{'--columns':w,'--rows':h} as CSSProperties}>
      {Array.from({length:w*h},(_,i)=><div key={i} className={cn('matrix-cell',visited?.includes(i)&&'was',active.includes(i)&&'now')}>
        {labels?.[i]??''}
      </div>)}
    </div>
    {sizes&&<small>{sizes[0]} × {sizes[1]}</small>}
  </div>
}
function Matrix({fig}:{fig:Fig<'matrix'>}){
  return <div className="scene">
    {fig.caption&&<div className="scene-caption">{fig.caption}</div>}
    <div className="matrix-layout">
      <MatrixDraw matrix={fig} sizes={fig.sizes}/>
      {fig.second&&<MatrixDraw matrix={fig.second}/>}
    </div>
    {fig.footer&&<div className="scene-footer">{fig.footer}</div>}
  </div>
}
export function Scene({fig,jump}:{fig:Figure;jump:(n:number)=>void}){
  switch(fig.kind){
    case 'machine':return <Machine fig={fig} jump={jump}/>
    case 'flow':return <Flow fig={fig} jump={jump}/>
    case 'graph':return <Graph fig={fig} jump={jump}/>
    case 'trace':return <Trace fig={fig}/>
    case 'table':return <Grid fig={fig}/>
    case 'memory':return <Memory fig={fig}/>
    case 'matrix':return <Matrix fig={fig}/>
  }
}
