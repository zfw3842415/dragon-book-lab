import type { CSSProperties } from 'react'
import './Print.css'

const cue = (delay: number, duration = 260) => ({
  '--xp-at': delay + 'ms',
  '--xp-for': duration + 'ms',
} as CSSProperties)

function Tip({x,y,angle=0}:{x:number;y:number;angle?:number}) {
  return <path className="xp-tip" d="M-5-3 0 0-5 3" transform={`translate(${x} ${y}) rotate(${angle})`}/>
}

function Trace({d,at,duration=290}:{d:string;at:number;duration?:number}) {
  return <path className="xp-trace xp-act" d={d} pathLength="1" style={cue(at,duration)}/>
}

function Sub({symbol,n}:{symbol:string;n:number}) {
  return <>{symbol}<tspan dy="3" fontSize="12">{n}</tspan></>
}

// The accepting run shown on approach reads a, one b, and c.
function Automaton() {
  const edges = ['M67 70H109', 'M116 57C87 16 169 16 140 57', 'M147 70H186']
  return <>
    <text x="17" y="27" fontSize="18" textAnchor="start">a<tspan className="xp-blue">b*</tspan>c</text>
    <path className="xp-line" d="M14 70H30"/><Tip x={30} y={70}/>
    {edges.map((d,i)=><g key={d} className={i===1?'xp-blue':''}>
      <path className="xp-line" d={d}/>
      <Trace d={d} at={[80,370,825][i]} duration={i===1?425:265}/>
      <Tip x={[109,140,186][i]} y={i===1?57:70} angle={i===1?125:0}/>
      <text x={[88,128,167][i]} y={i===1?19:61} className="xp-math">{'abc'[i]}</text>
    </g>)}
    {[49,128,207].map((x,i)=><g key={x} className={i===1?'xp-blue':''}>
      <circle cx={x} cy="70" r={i===2?20:17.5} className="xp-line"/>
      {i===2&&<circle cx={x} cy="70" r="16.5" className="xp-line"/>}
      <circle cx={x} cy="70" r="15" className="xp-act xp-state" style={cue([0,245,1020][i],i===1?650:295)}/>
      <text x={x} y="74"><Sub symbol="q" n={i}/></text>
    </g>)}
  </>
}

function Prediction() {
  // M[E′,+] uses the non-empty alternative. End of input uses E′ → ε.
  return <>
    <path className="xp-rule" d="M15 34H240M15 67H240M51 10V100"/>
    <rect className="xp-soft" x="112" y="68" width="82" height="32"/>
    <text x="31" y="25" className="xp-math xp-note">M</text>
    {['id','+','$'].map((label,i)=><text key={label} x={[82,153,218][i]} y="25"
      className={i===1?'xp-blue':''}>{label}</text>)}
    <text x="31" y="56">E</text><text x="31" y="90" className="xp-blue">E′</text>
    <text x="82" y="56">T E′</text>
    <text x="153" y="90" className="xp-blue xp-act xp-set" style={cue(485)}>+ T E′</text>
    <text x="218" y="90" className="xp-math">ε</text>
    <Trace d="M51 84H112" at={80} duration={410}/>
    <Trace d="M153 34V68" at={200} duration={290}/>
  </>
}

function ThreeAddress() {
  return <>
    <path className="xp-line" d="M46 28 30 43M58 28 73 43"/>
    <text x="52" y="25" fontSize="19">+</text>
    <text x="25" y="60" fontSize="17">a</text>
    <g className="xp-act xp-fold" style={cue(325,360)}>
      <path className="xp-line xp-blue" d="M74 63 62 78M86 63 98 78"/>
      <text x="80" y="63" className="xp-blue" fontSize="20">*</text>
      <text x="58" y="96" fontSize="17">b</text><text x="102" y="96" fontSize="17">c</text>
    </g>
    <g className="xp-blue xp-act xp-sub" style={cue(520,360)}>
      <text x="80" y="60" fontSize="15.5">t1</text>
    </g>
    <g className="xp-note">
      <path className="xp-line" d="M101 54H121"/><Tip x={121} y={54}/>
      <Trace d="M101 54H121" at={80} duration={225}/>
    </g>
    <g textAnchor="start" fontSize="15.5">
      <text x="135" y="42"><tspan className="xp-blue">t1</tspan> = b * c</text>
      <text x="135" y="76">t2 = a + <tspan className="xp-blue">t1</tspan></text>
      <Trace d="M135 48H153" at={280} duration={170}/>
      <Trace d="M219 82H237" at={760} duration={165}/>
    </g>
  </>
}

function Collection() {
  // A → C → E is live. B ↔ D is a cycle without a path from the root.
  const edges = ['M52 23H73','M97 23H142','M166 23H211']
  return <>
    <text x="12" y="28" textAnchor="start" fontSize="14" className="xp-note">root</text>
    {edges.map((d,i)=><g key={d}>
      <path className="xp-line xp-note" d={d}/><Tip x={[73,142,211][i]} y={23}/>
      <Trace d={d} at={180*i} duration={180}/>
      <text x={85+i*69} y="29" className="xp-blue" fontSize="17">{'ACE'[i]}</text>
    </g>)}
    <g className="xp-note xp-act xp-reclaim" style={cue(740,330)}>
      <text x="119" y="60">B</text><text x="188" y="60">D</text>
      <path className="xp-line" d="M130 51Q153 34 176 51M176 59Q153 76 130 59"/>
      <Tip x={176} y={51} angle={35}/><Tip x={130} y={59} angle={215}/>
    </g>
    <path className="xp-rule" d="M13 76H243M13 101H243M13 76V101M59 76V101M105 76V101M151 76V101M197 76V101M243 76V101"/>
    {[...'ABCDE'].map((letter,i)=><g key={letter}>
      {i%2===0&&<rect x={14+46*i} y="77" width="44" height="23" className="xp-soft"/>}
      <text x={36+46*i} y="94" fontSize="14" className={i%2?'xp-note xp-act xp-reclaim':'xp-blue'}
        style={cue(690+i*115,155)}>{letter}</text>
    </g>)}
    <path className="xp-act xp-sweep" d="M13 74V103" style={cue(610,595)}/>
  </>
}

function Dataflow() {
  return <>
    <path className="xp-line" d="M128 7V16M128 72V80"/>
    <circle cx="128" cy="16" r="2.3"/><circle cx="128" cy="72" r="2.3"/>
    <Tip x={128} y={80} angle={90}/>
    {[63,193].map((x,i)=>{
      const r=i===0?8:-8
      const incoming=`M128 16H${x+r}Q${x} 16 ${x} 24V31`
      const outgoing=`M${x} 56V64Q${x} 72 ${x+r} 72H128`
      return <g key={x}>
        <path className="xp-line" d={incoming+outgoing}/><Tip x={x} y={31} angle={90}/>
        <Trace d={incoming} at={i*145} duration={275}/>
        <Trace d={outgoing} at={350+i*145} duration={330}/>
        <text x={x-29} y="48" className="xp-blue"><Sub symbol="d" n={i+1}/></text>
        <text x={x+13} y="49">x = {2+i}</text>
      </g>
    })}
    <text x="105" y="99" textAnchor="end">{'IN = {'}</text>
    <text x="118" y="98" className="xp-act xp-set xp-blue" style={cue(660)}><Sub symbol="d" n={1}/></text>
    <text x="136" y="98">,</text>
    <text x="155" y="98" className="xp-act xp-set xp-blue" style={cue(805)}><Sub symbol="d" n={2}/></text>
    <text x="173" y="99">{'}'}</text>
  </>
}

function Locality() {
  // In row-major memory, varying k advances A[1,k] by one and B[k,2] by four.
  const slots=Array.from({length:16},(_,i)=>i)
  return <>
    <text x="128" y="48" fontSize="18">×</text>
    {['A','B'].map((name,i)=><g key={name} transform={`translate(${i*128} 0)`}>
      <text x="21" y="48" className="xp-math">{name}</text>
      {slots.map(index=>{
        const row=Math.floor(index/4), col=index%4
        const read=i===0?row===1:col===2
        const k=i===0?col:row
        return <g key={index} className={read?'xp-read xp-act':'xp-idle'} style={cue(245*k,285)}>
          <rect x={39+15*col} y={13+15*row} width="13" height="13" rx=".65"/>
          <rect x={12+27*row+6*col} y="85" width="5" height="13" rx=".5"/>
        </g>
      })}
      <path className="xp-rule" d="M12 80H117"/>
    </g>)}
  </>
}

function FrontEnd() {
  const tokens:[string,string,number,number][]=[
    ['if','IF',62,35],['(','(',95,65],['n','ID',108,95],
    ['<=','LE',134,134],['10','NUM',173,177],[')',')',199,218],
  ]
  return <>
    {tokens.map(([lexeme,token,x,end],i)=>{
      const width=lexeme.length*6.5-1
      const d=`M${x-width} 45V49H${x+width}V45M${x} 49V53L${end} 67`
      return <g key={lexeme} className={i===3?'xp-blue':''}>
        <text x={x} y="38" fontSize="21" fontWeight="560">{lexeme}</text>
        <path d={d} className={i===3?'xp-line':'xp-rule'}/>
        <Trace d={d} at={105+i*135} duration={190}/>
        <text x={end} y="87" fontSize="14" className="xp-act xp-set" style={cue(240+i*135,215)}>{token}</text>
      </g>
    })}
    <path className="xp-scan xp-act" d="M48 19V42" style={cue(0,795)}/>
  </>
}

function Independence() {
  // det[(2,1),(1,2)] is the signed area of this parallelogram.
  return <>
    <path className="xp-rule" d="M49 15V93M73 15V93M97 15V93M25 69H109M25 45H109M25 21H109"/>
    <g className="xp-note">
      <path className="xp-line" d="M25 11V93H115"/>
      <Tip x={25} y={11} angle={-90}/><Tip x={115} y={93}/>
    </g>
    <path d="M25 93 73 69 97 21 49 45Z" className="xp-soft xp-act xp-area" style={cue(645,350)}/>
    <g className="xp-blue">
      <path className="xp-line" d="M25 93 73 69"/><Tip x={73} y={69} angle={-26.565}/>
      <path className="xp-line xp-move-u xp-act" strokeDasharray="3 3" d="M49 45 97 21" style={cue(80,545)}/>
      <text x="84" y="76" className="xp-math">u</text>
    </g>
    <path className="xp-line" d="M25 93 49 45"/><Tip x={49} y={45} angle={-63.435}/>
    <path className="xp-line xp-move-v xp-act" strokeDasharray="3 3" d="M73 69 97 21" style={cue(175,545)}/>
    <text x="41" y="40" className="xp-math">v</text>
    <circle cx="25" cy="93" r="2.2"/>
    <path className="xp-line" d="M137 26V85M196 26V85"/>
    <g fontSize="17">
      <text x="153" y="48" className="xp-blue">2</text><text x="153" y="74" className="xp-blue">1</text>
      <text x="180" y="48">1</text><text x="180" y="74">2</text>
      <text x="211" y="62">=</text><text x="232" y="62" className="xp-act xp-set" style={cue(760)}>3</text>
    </g>
  </>
}

const prints:Record<string,()=>React.JSX.Element>={
  '3.7':Automaton, '4.4':Prediction, '6.2':ThreeAddress, '7.6':Collection,
  '9.2':Dataflow, '11.2':Locality, 'A.9':FrontEnd, 'B.1':Independence,
}
export default function ExperimentPrint({id}:{id:string}) {
  const Plate=prints[id]
  if(!Plate)return null
  return <svg className="xp-plate" viewBox="0 0 256 112" aria-hidden="true" focusable="false"
    textAnchor="middle"><Plate/></svg>
}
