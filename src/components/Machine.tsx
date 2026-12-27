import { motion } from 'motion/react'
import type { Figure } from '@/lab/model'
import { useId } from 'react'

type Drawing = Extract<Figure,{kind:'machine'}>
type Defs = Record<string,string>
function Paint({id}:{id:string}) {
  const palettes:Record<string,string[]>={
    ice:['#fff','#eef5ff','#dceaff'],
    base:['#c2d5f0','#e6effc','#c4d7ee','#aac1e0','#ccdef7'],
    azure:['#62c7ff','#358cff','#055aff','#1b50e8'],
    facet:['#358bff','#1468f9','#0a48cc','#042880','#0b47dd'],
    die:['#87d7ff','#5baeff','#2171fe','#0d53ea'],
    rim:['#9ee6ff','#76baff','#217bfd','#0951e8'],
    edge:['#c4d7f1','#d2def0','#a6beda','#91acd4'],
    ink:['#3d5b82','#202f51','#11203f','#0b1530'],
    metal:['#fff','#d7eaff','#8cb2f1','#e8f5ff'],
    paper:['#fff','#fff','#eff6ff','#d9e9ff'],
    tab:['#439dff','#1463fa','#0450d9'],
    wire:['#98caff','#409bff','#196aff'],
    shine:['#fff','#e7f4ff','#fff','#accfff'],
    ghost:['#e9f4ff','#cddfff','#b9d5fa','#accdff']
  }
  return <defs>
    {Object.entries(palettes).map(([name,colors])=><linearGradient key={name} id={id+name} x1="0%" x2="100%" y1="0%" y2={['base','facet','wire','metal','edge'].includes(name)?'0%':'90%'}>
      {colors.map((col,i)=><stop key={i} offset={i/(colors.length-1)} stopColor={col}/>)}
    </linearGradient>)}
    <radialGradient id={id+'glow'}><stop stopColor="#528dff" stopOpacity=".32"/><stop offset=".65" stopColor="#347dfe" stopOpacity=".13"/><stop offset="1" stopColor="#3987fb" stopOpacity="0"/></radialGradient>
    <filter id={id+'shadow'} x="-70%" y="-160%" width="240%" height="460%"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id={id+'shineShadow'} x="-60%" y="-80%" width="220%" height="260%"><feGaussianBlur stdDeviation="2.3"/></filter>
    <filter id={id+'halo'} x="-180%" y="-220%" width="460%" height="540%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
}
// A rounded square projected onto the horizontal plane. All layers share the same perspective.
function Slab({y=0,w=95,h=47,d=10,side,top,line='#fff',lw=1.4}:{
  y?:number;w?:number;h?:number;d?:number;side:string;top:string;line?:string;lw?:number
}){
  const r=w*.15, a=h*.15
  const front='L '+(-r)+' '+(h-a)+' Q 0 '+(h+a*.3)+' '+r+' '+(h-a)+' L '+(w-r)+' '+a
  return <g transform={'translate(0 '+y+')'}>
    <path fill={side} strokeLinejoin="round" d={'M '+(-w+r/2)+' 0 v '+d+' Q '+(-w+r/2)+' '+(d+a*.43)+' '+(-w+r)+' '+(d+a)+' l '+(w-2*r)+' '+(h-2*a)+' q '+r+' '+(1.3*a)+' '+(2*r)+' 0 l '+(w-2*r)+' '+(-h+2*a)+' Q '+(w-r/2)+' '+(d+a*.43)+' '+(w-r/2)+' '+d+' v '+(-d)+'Z'}/>
    <path fill={top} stroke={line} strokeWidth={lw} strokeLinejoin="round" d={'M '+(-w+r)+' '+a+' Q '+(-w)+' 0 '+(-w+r)+' '+(-a)+' L '+(-r)+' '+(-h+a)+' Q 0 '+(-h-a*.3)+' '+r+' '+(-h+a)+' L '+(w-r)+' '+(-a)+' Q '+w+' 0 '+(w-r)+' '+a+' L '+r+' '+(h-a)+' Q 0 '+(h+a*.3)+' '+(-r)+' '+(h-a)+'Z'}/>
    <path d={'M '+(-w+r)+' '+a+' '+front} stroke="#fff" strokeWidth=".8" fill="none" opacity=".7"/>
  </g>
}

function Base({p,hot}:{p:Defs;hot:boolean}){
  return <>
    <ellipse cx="0" cy="182" rx="76" ry="25" fill="#244c92" opacity=".19" filter={p.shadow}/>
    <ellipse cx="0" cy="168" rx="127" ry="65" fill={p.glow} opacity={hot?1:.34}/>
    <Slab w={94} h={43} y={161} d={12} side={p.base} top={p.ice} line="#dae7f8"/>
    <Slab w={94} h={43} y={157} d={7} side={p.metal} top={p.ice} line="#fff"/>
    <Slab w={83} h={36} y={157} d={1} side="#edf4ff" top={hot?'#dfedff':'#e8f1fe'} line="#d2e1fa"/>
    <ellipse cx="0" cy="161" rx="49" ry="11" opacity=".21" fill="#3e6cbb" filter={p.halo}/>
    <g transform="translate(23 191) skewY(-25)">
      {Array.from({length:4},(_,i)=><rect key={i} x={i*6} width="3.5" height="2.8" rx="1.3" fill={hot?'#2773ff':'#97b0cf'}/>)}
    </g>
  </>
}
function Source({p,hot}:{p:Defs;hot:boolean}){
  const page='M-43 -68H19Q23 -68 26 -65L47 -44Q50 -41 50 -36V56Q50 65 41 65H-42Q-50 65 -50 56V-60Q-50 -68 -43 -68Z'
  return <>
    <Base p={p} hot={hot}/>
    <g className="hover-piece">
      <g transform="translate(2 87) skewY(13)">
        <path transform="translate(-9 6)" d={page} fill="#a1bdec" opacity=".48" filter={p.halo}/>
        <path transform="translate(-7 4)" d={page} fill={p.edge}/>
        <path transform="translate(-4 2)" d={page} fill={p.ice} stroke="#cadbf3"/>
        <path d={page} fill={p.paper} stroke="#bfd6f8" strokeWidth="1.1"/>
        <path d="M20 -66V-43Q20 -35 28 -35H49" fill="#afcaf9" filter={p.shineShadow}/>
        <path d="M20 -68 V-46Q20 -39 27 -39H50 Q50 -41 47 -44L26 -65Q23 -68 20 -68Z" fill={p.ghost} stroke="#eaf5ff"/>
        <g transform="translate(-32 -44)">
          <rect width={23} height={5} rx={2.5} fill="#1767fa"/>
          <rect x={28} width={13} height={5} rx={2.5} fill="#87b9fe"/>
          {[[0,16,11,'#9058f7'],[16,16,25,'#2682ff'],[46,16,16,'#0bbc9f'],[9,29,18,'#438bfb'],[32,29,26,'#abbeef'],[9,42,26,'#0cc5af'],[40,42,22,'#588ffc'],[0,55,13,'#9765f7'],[19,55,20,'#4d94ff'],[0,68,29,'#aac4ee'],[34,68,24,'#89b9fb'],[0,81,22,'#629ef6']].map(([x,y,w,fill],i)=><rect key={i} x={+x} y={+y} width={+w} height={5} rx="2.5" fill={String(fill)}/>)}
        </g>
        <g transform="translate(-60 17)">
          <rect x="0" y="4" width="57" height="37" rx="9" fill="#3a68b8" opacity=".38" filter={p.halo}/>
          <rect y="2" width="57" height="37" rx="9" fill="#0451ce"/>
          <rect width="57" height="37" rx="9" fill={p.tab} stroke="#69a9ff"/>
          <path d="M17 12l-7 6 7 6m23 -12 7 6-7 6M32 8l-7 20" stroke="white" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
        </g>
      </g>
    </g>
  </>
}
function Target({p,hot,mode,output}:{p:Defs;hot:boolean;mode:number;output?:number}){
  return <>
    <Base p={p} hot={hot}/>
    <g className="hover-piece">
      <g transform="translate(-3 93) skewY(-13)">
        <rect x="-59" y="-54" width="122" height="115" rx="13" fill="#517bb7" opacity=".4" transform="translate(5 7)" filter={p.halo}/>
        <rect x="-54" y="-54" width="121" height="115" rx="13" fill={p.edge}/>
        <rect x="-58" y="-55" width="121" height="115" rx="13" fill="#c0d6f7" stroke="#cbdffb"/>
        <rect x="-62" y="-57" width="121" height="115" rx="13" fill={p.paper} stroke="#bdd3ed" strokeWidth="1.5"/>
        <rect x="-56.5" y="-51.5" width="110" height="104" rx="9" fill={p.ink} stroke="#fff"/>
        {['#ff867f','#ffc04a','#52d8b1'].map((color,i)=><circle key={i} cx={-44+9*i} cy="-41" r="2.6" fill={color}/>)}
        <path d="M-56 -32H53" stroke="#a4c6f3" opacity=".18"/>
        {output!==undefined ? <g>
          <text x="-41" y="-10" fontSize="12" fill="#79ccff" fontFamily="var(--mono)">output</text>
          <text x="-42" y="23" fill="#7ffbd2" fontSize="25" fontWeight="650" fontFamily="var(--mono)">{'> '+output}</text>
        </g>:mode===2?<g fill="none" stroke="#97d9ff" strokeWidth={3} strokeLinejoin="round">
          <path d="M-30 1L-2 -14L26 1L-2 16Z" fill="#5392ff"/>
          <path d="M-30 1V26L-2 40L26 26V1M-2 16V40"/>
        </g>:<g fontFamily="var(--mono)" fontWeight="600" fontSize="13.5" letterSpacing="2.8">
          {['01001011','11010100','00100110','10110101','00100111'].map((bits,i)=><text key={i} x="-43" y={-15+i*14.2}>{[...bits].map((b,j)=><tspan key={j} fill={(i*4+j)%6<2?'#74fadb':b==='1'?'#85b4ff':'#d7ecff'}>{b}</tspan>)}</text>)}
        </g>}
      </g>
    </g>
  </>
}
function Chip({p,hot,mode}:{p:Defs;hot:boolean;mode:number}) {
  return <g>
    <ellipse cx="0" cy="178" rx="92" ry="30" opacity=".2" fill="#0644b7" filter={p.shadow}/>
    <ellipse cx="0" cy="138" rx="160" ry="109" fill={p.glow} opacity={hot?.95:.56}/>
    <Slab w={113} h={55} y={150} d={14} side={p.edge} top={p.ice} line="#e0ecfe"/>
    {[1,-1].map(s=><g key={s} transform={'scale('+s+' 1)'}>
      {Array.from({length:9},(_,i)=><g key={i} transform={'translate('+(18+i*9)+' '+(201-i*4.36)+') skewY(-26)'}>
        <rect width="5.5" height="13" rx="1.6" fill="#819cce"/>
        <rect y="1" x="1.1" width="4.3" height="10.4" rx="1.8" fill={p.metal}/>
      </g>)}
    </g>)}
    <Slab w={111} h={55} y={138} d={13} side={p.facet} top={p.azure} line="#98d4ff"/>
    <Slab w={111} h={55} y={135} d={4} side="#7deaff" top={p.ice} line="#eaffff"/>
    <Slab w={111} h={55} y={123} d={13} side={p.facet} top={p.rim} line="#61b2ff"/>
    {[1,-1].map(s=><g key={s} transform={'scale('+s+' 1)'}>
      {Array.from({length:3},(_,i)=><circle key={i} cx={17+i*7} cy={174-i*3.4} r="1.9" fill="#93e9ff"/>)}
      <path d="M46 160L81 142" stroke="#8ce1ff" strokeWidth="2" strokeLinecap="round" opacity=".65"/>
    </g>)}
    <g className="hover-piece chip-top">
      <Slab w={111} h={55} y={112} d={9} side={p.metal} top={p.ice} line="#ecfaff"/>
      <Slab w={110} h={55} y={94} d={18} side={p.facet} top={p.azure} line="#98daff"/>
      <Slab w={110} h={55} y={90} d={5} side={p.rim} top={p.die} line="#9bd3ff"/>
      <path d="M-82 88 L-7 51 Q0 48 7 51 L82 88 Q86 90 82 92 L7 129 Q0 132 -7 129 L-82 92 Q-86 90 -82 88Z" stroke="#bde4ff" opacity=".67" fill="none"/>
      <g transform="translate(0 90) scale(1 .71) rotate(-27)">
        {mode===0?<>{[4,0].map(d=><g key={d} transform={'translate(0 '+d+')'} stroke={d?'#1255de':'#fff'} strokeWidth="6" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <path d="M-15 -14L-33 0L-15 14M15 -14L33 0L15 14M8 -21L-8 21"/>
        </g>)}</>: mode===1?<path d="M-15 -22L24 0L-15 22Z" strokeLinejoin="round" fill="#fff" stroke="#fff" strokeWidth="6"/>:
        <text x="-26" y="13" fill="white" fontSize="36" fontWeight="750" fontFamily="var(--mono)">01</text>}
      </g>
    </g>
  </g>
}
function Circuit({p,index}:{p:Defs;index:number}){
  return <g transform={'translate('+(index?501:196)+' 119)'} fill="none">
    {[-1,1].map(dir=><g key={dir} transform={'scale(1 '+dir+')'}>
      <path d="M0 31h30l16 -16h64l16 16h26" stroke="#a5c6f8" strokeWidth="1.4"/>
      <path d="M46 15h64" stroke="#4e91ff" strokeWidth="3" strokeDasharray="6 56" className="dash-rail" strokeLinecap="round"/>
      <circle cx={30} cy="31" r="3" fill="#fff" stroke="#92b6fa" strokeWidth="1.6"/>
      <circle cx={126} cy="31" r="3" fill="#fff" stroke="#92b6fa" strokeWidth="1.6"/>
    </g>)}
    <path d="M-10 0H157" stroke="#8eb7ff" strokeWidth="2" strokeDasharray="4 5"/>
    <path d="M-10 0H144" stroke={p.wire} strokeWidth="3.5" strokeDasharray="15 138" strokeLinecap="round" className="dash-main"/>
    <path d="M69 -6l7 6-7 6M79 -6l7 6-7 6" stroke="#226ff5" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"/>
  </g>
}

export function Machine({fig,jump}:{fig:Drawing;jump:(n:number)=>void}){
  const id='m'+useId().replaceAll(/[^a-zA-Z0-9]/g,'')+'-'
  const p:Defs = Object.fromEntries('ice base azure facet die rim edge ink metal paper tab wire shine ghost glow shadow shineShadow halo'.split(' ').map(name=>[name,'url(#'+id+name+')']))
  const active=Math.min(2,fig.highlight)
  const english=[['Source program','Compiler','Target program'],['Source program','Interpreter','Output'],['Source program','Bytecode','Virtual machine']][fig.mode]
  return <div className="machine">
    <svg viewBox="0 0 850 238" aria-hidden="true" className="machine-art">
      <Paint id={id}/>
      <Circuit index={0} p={p}/><Circuit index={1} p={p}/>
      {[125,425,725].map((cx,i)=><g key={i} transform={'translate('+cx+' 0)'}>
        <motion.g animate={{y:active===i?-3:2}} transition={{type:'spring',stiffness:170,damping:22}}>
         {i===0?<Source p={p} hot={active===0}/>:i===1?<Chip p={p} hot={active===1} mode={fig.mode}/>:<Target p={p} hot={active===2} mode={fig.mode} output={fig.highlight===3?fig.output:undefined}/>}
        </motion.g>
      </g>)}
    </svg>
    {fig.labels.map((t,i)=><button key={i} type="button" className={'machine-hit '+(i===active?'current':'')} style={{left:[14.706,50,85.294][i]+'%'}} aria-label={'查看'+t} aria-pressed={i===active} onClick={()=>jump(fig.links?.[i]??i)}>
      <span>{fig.highlight===3&&i===2?'运行结果':t}</span>
      <small>{fig.highlight===3&&i===2?'Output':english[i]}</small>
    </button>)}
  </div>
}
