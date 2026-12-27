import { createContext, useContext, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { VisualProps } from './types'
import './Flow.css'

type Props = VisualProps<'flow'>
type Story = 'arithmetic' | 'call' | 'reuse' | 'invalidate' | 'port' | 'check' | 'other'
type Color = 'focus' | 'ink' | 'muted' | 'caution'
type Point = [number, number]
type Curve = [Point, Point, Point, Point]
type Probe = { name: string; options: string[]; notes: string[] }
type Diagram = { step: number; option: number; select: (value:number) => void }
const colors: Record<Color,string> = {
  focus:'var(--blue)', ink:'var(--ink)', muted:'var(--sub)', caution:'var(--orange)'
}

// Keep story-specific illustrations separate from arbitrary flow figures.
function identify({id, fig}: Props): Story {
  const commands = fig.blocks.map(([,value])=>value).join('|')
  switch (id + '/' + commands) {
    case '1.3/0001 0010|ADD R1, R2|sum = x + y|C = A + B': return 'arithmetic'
    case '1.3/R0 ← 7|CALL f|z = f(7)|obj.f(7)': return 'call'
    case '1.4/p = a + b|c = 9|q = a + b|q = p': return 'reuse'
    case '1.4/p = a + b|a = a + 1|q = a + b|q ≠ p': return 'invalidate'
    case '1.5/x + y|add i32 x, y|ADD w0,w1,w2|MOV r0,r1': return 'port'
    case '1.5/if (p) x=1|真支 ∪ 假支|{x} ∩ ∅ = ∅|use(x)': return 'check'
    default: return 'other'
  }
}

type Trace = {
  uid:string; cue:string; reverse:boolean; speed:number; reduced:boolean
  origin:string; pinned?:string; preview:(origin?:string)=>void; pin:(origin:string)=>void
}

const TraceContext=createContext<Trace>({
  uid:'',cue:'',reverse:false,speed:1,reduced:false,origin:'',preview:()=>{},pin:()=>{}
})

function useTrace() {
  const t=useContext(TraceContext)
  const time=(duration=.4,delay=0)=>({
    duration:t.reduced?0:duration/t.speed,delay:t.reduced?0:delay/t.speed,
    ease:[.22,.76,.24,1] as const
  })
  return {...t,time}
}

// Tags denote *values*, not spellings. For example the two reads of a in
// "a = a + 1; q = a + b" belong to different definitions.
function provenance(story:Story,row:number,word:string,count:number) {
  if (story==='arithmetic'||story==='port') {
    if (story==='arithmetic'&&!row) return word==='0001'?'high':word==='0010'?'low':''
    if (['A','R1','x','w1','r1'].includes(word)) return 'left'
    if (['B','R2','y','w2','r2'].includes(word)) return 'right'
    if (word==='r0'&&count===0) return 'temporary'
    if (['C','sum','w0','r0'].includes(word)) return 'result'
    if (word==='i32') return 'type'
    if (['+','ADD','add'].includes(word)) return 'add'
    if (word==='MOV') return 'copy'
  } else if(story==='reuse'||story==='invalidate') {
    if (word==='a') return story==='invalidate'&&(row===2||row===1&&count===0)?'a1':'a0'
    if (word==='b') return 'b0'
    if (word==='p'||word==='q'||word==='c') return word
    if (word==='9') return 'c'
    if (word==='+'||word==='1') return row===1?'increment':row===0?'add0':'add1'
  } else if (story==='call') {
    if (word==='7') return 'argument'
    if (word==='R0') return 'register'
    if (word==='obj') return 'receiver'
    if (word==='z') return 'return'
    if (word==='CALL'||word==='f') return 'method'
  } else if (story==='check') {
    if (word==='p'||word==='if') return 'condition'
    if (word==='真支'||word==='1') return 'yes'
    if (word==='假支'||word==='0'||word==='else') return 'no'
    if (word==='∩'||word==='∪') return 'merge'
    if (word==='x') return row===3?'read':count?'no':'yes'
    if (word==='use') return 'read'
    if (word==='{x}'||word==='∅') return count===0?'yes':count===1?'no':'read'
  }
  return ''
}

function preferred(story:Story,step:number,option:number) {
  switch(story) {
    case 'arithmetic':return !step?(option?'low':'high'):step===1?'left':'result'
    case 'port':return option?'right':'left'
    case 'call':return !step?'argument':step===3?'receiver':option?'return':'method'
    case 'check':return step<2?(option?'no':'yes'):step===2?'merge':'read'
    case 'invalidate':return step===0?'p':step===3?'q':'a1'
    case 'reuse':return ['p','c','a0','p'][step]
    default:return ''
  }
}

function hit(label?:string,run?:()=>void,pressed?:boolean) {
  if(!run) return {}
  return {
    className:'df-probe',role:'button',tabIndex:0,'aria-label':label,'aria-pressed':pressed,
    onClick:run,onKeyDown:(event:React.KeyboardEvent<SVGGElement>)=>{
      if(event.key==='Enter'||event.key===' '){event.preventDefault();run()}
    }
  }
}

function useOrigin(tag?:string,also?:string) {
  const {origin,preview,pin,pinned}=useTrace()
  const events=tag?{
    onPointerEnter:(e:React.PointerEvent)=>{if(e.pointerType!=='touch') preview(tag)},
    onPointerLeave:()=>preview(),onFocus:()=>preview(tag),onBlur:()=>preview()
  }:{}
  return {events,hot:!!tag&&(tag===origin||also===origin),pinned:!!tag&&tag===pinned,track:tag?()=>pin(tag):undefined}
}

function Caption({x,y,children,hue='muted',size=17,mono=false}:{
  x:number;y:number;children:ReactNode;hue?:Color;size?:number;mono?:boolean
}) {
  const {time,reduced,reverse}=useTrace()
  return <motion.g initial={false} animate={{x,y}} transition={time()}>
    <motion.text key={String(children)} fill={colors[hue]} fontSize={size} fontFamily={mono?'var(--mono)':'var(--ui)'}
      initial={reduced?false:{opacity:.35,y:reverse?-4:4}} animate={{opacity:1,y:0}} transition={time(.26)}
      textAnchor="middle" fontWeight={mono?570:490}><tspan y={size*.34}>{children}</tspan></motion.text>
  </motion.g>
}

// The same word is addressable from a source line or a diagram. The hairline
// below the text locates all occurrences without covering other annotations.
function Datum({x,y,text,tag,also,w=82,h=42,size=22,hue='ink',delay=0,receive,action,label,pressed}:{
  x:number;y:number;text:string;tag?:string;also?:string;w?:number;h?:number;size?:number;hue?:Color
  delay?:number;receive?:number;action?:()=>void;label?:string;pressed?:boolean
}) {
  const {time,reduced,reverse,cue}=useTrace()
  const {events,hot,pinned,track}=useOrigin(tag,also)
  const tint=colors[hot&&hue!=='caution'?'focus':hue]
  const title=label??('在代码中追踪 '+text)
  const measure=Math.min(w-4,[...text].reduce((n,ch)=>n+size*(/[\u3400-\u9fff]/.test(ch)?1:.6),0)+3)
  return <motion.g {...hit(title,action??track,action?pressed:pinned)} {...events}
    initial={reduced?false:{x,y:y+(reverse?-7:7),opacity:0}} animate={{x,y,opacity:1}} transition={time(.38,delay)}>
    {(action||track)&&<title>{title}</title>}
    <motion.text key={text} textAnchor="middle" fontSize={size} fontWeight={hot?655:550}
      fontFamily="var(--mono)" fill={tint}
      initial={reduced?false:{opacity:.2,y:reverse?-7:7}} animate={{opacity:1,y:0}}
      transition={time(.27,delay+.05)}>
      <tspan y={size*.33}>{text}</tspan>
    </motion.text>
    <motion.path d={'M'+(-measure/2)+' '+(size*.62)+'h'+measure} fill="none" stroke={tint} strokeWidth="1.5"
      initial={false} animate={{pathLength:hot?1:0,opacity:hot?1:0}} transition={time(.19)}/>
    {receive!==undefined&&!reduced&&<motion.path key={cue} d={'M'+(-measure/2)+' '+(size*.62)+'h'+measure}
      fill="none" stroke={hue==='caution'?colors.caution:colors.focus} strokeWidth="1.9"
      initial={{pathLength:0,opacity:0}} animate={{pathLength:1,opacity:[0,1,1,0]}} transition={time(.38,receive-.12)}/>}
    {(action||track)&&<rect className="df-focus" x={-w/2} y={-h/2} width={w} height={h} rx="4"/>}
  </motion.g>
}

function route(x1:number,y1:number,x2:number,y2:number, via1?:Point,via2?:Point):Curve {
  return [[x1,y1],via1??[(x1+x2)/2,y1],via2??[(x1+x2)/2,y2],[x2,y2]]
}
// Sample the very same cubic used by the trace, including bends and return paths.
function coordinates([a,b,c,d]:Curve,axis:number) {
  return Array.from({length:23},(_,i)=>{
    const t=i/22, u=1-t
    return u**3*a[axis]+3*u*u*t*b[axis]+3*u*t*t*c[axis]+t**3*d[axis]
  })
}
function Wire({path,tag,hue='ink',delay=0,draw=.48,cargo,quiet=false,arrow=true,still=false}:{
  path:Curve;tag?:string;hue?:Color;delay?:number;draw?:number;cargo?:string;quiet?:boolean;arrow?:boolean;still?:boolean
}) {
  const {time,reduced,cue,origin}=useTrace()
  const [a,b,c,d]=path, curve='M'+a+'C'+b+' '+c+' '+d
  const active=!quiet&&(tag===origin||hue==='focus'||hue==='caution')
  const tint=quiet?'var(--df-muted)':active?colors[hue==='caution'?'caution':'focus']:'var(--df-wire)'
  const angle=Math.atan2(d[1]-c[1],d[0]-c[0])*180/Math.PI
  return <g pointerEvents="none" fill="none" strokeLinecap="round">
    <motion.path stroke={tint} strokeWidth={active?1.75:1.25}
      initial={false} animate={{d:curve}} transition={time(.36)} strokeDasharray={quiet?'3 5':undefined}/>
    {arrow&&<motion.g initial={false} animate={{x:d[0],y:d[1]}} transition={time(.36)}>
      <path transform={'rotate('+angle+')'} d="M-6 -3.6L0 0L-6 3.6" stroke={tint} strokeWidth={active?1.8:1.35} strokeLinejoin="round"/>
    </motion.g>}
    {!quiet&&!still&&!reduced&&<motion.path key={'edge'+cue+curve} d={curve} stroke={hue==='caution'?colors.caution:colors.focus} strokeWidth="2.1"
      initial={{pathLength:0,opacity:0}} animate={{pathLength:1,opacity:[0,1,1,0]}}
      transition={{...time(draw,delay),ease:'linear'}}/>}
    {cargo&&!quiet&&!still&&!reduced&&<motion.g key={cue+curve} initial={{x:a[0],y:a[1],opacity:0}}
      animate={{x:coordinates(path,0),y:coordinates(path,1),opacity:[0,1,1,0]}}
      transition={{...time(draw,delay),ease:'linear',opacity:{...time(draw,delay),times:[0,.16,.78,1],ease:'linear'}}}>
      <text y="5.5" textAnchor="middle" fontFamily="var(--mono)" fontSize="17" fontWeight="610"
        paintOrder="stroke" stroke="var(--df-ground)" strokeWidth="5" fill={hue==='caution'?colors.caution:colors.focus}>{cargo}</text>
    </motion.g>}
  </g>
}

const tuples = [[2,3],[6,1],[4,5]]
function probe(story:Story,step:number):Probe|undefined {
  if(story==='arithmetic') {
    if (!step) return {
      name:'查看位组',options:['高四位','低四位'],
      notes:['第 7 至 4 位是 0001，写成十六进制为 1。这串位仅作示意。','第 3 至 0 位是 0010，写成十六进制为 2。合起来就是 0x12。']
    }
    if (step===3) return {
      name:'选择向量元素',options:['第 1 列','第 2 列','第 3 列'],
      notes:tuples.map(([a,b],i)=>`第 ${i+1} 列算出 ${a} + ${b} = ${a+b}。三列互不依赖，可以并行相加。`)
    }
    return {
      name:'代入示例',options:['2 + 3','6 + 1'],
      notes:tuples.slice(0,2).map(([x,y])=>step===1
        ?`从 R1 读出 ${x}，再把和 ${x+y} 写回 R1。R2 的值仍是 ${y}。`
        :`令 x = ${x}，y = ${y}，就得到 sum = ${x+y}。表达式没有指定寄存器。`)
    }
  }
  if (story==='call') {
    if (!step) return {
      name:'查看寄存器',options:['传入后','传入前'],
      notes:['实参 7 已写进 R0。函数入口按同一个约定读 R0。','调用者已经算出实参 7，R0 里还没有这个实参。']
    }
    if (step===3) return {
      name:'更换对象类型',options:['A 类对象','B 类对象'],
      notes:['实际类型为 A，查询 A 的方法表，找到 A.f。','调用点没变。若 B 重写了 f，接收者换成 B 就会进入 B.f。']
    }
    return {
      name:'跟踪调用过程',options:['调用','返回'],
      notes:step===1
        ?['实参随 R0 进入 f，调用指令还会保存下一条指令的位置。','f 根据保存的位置，回到调用者的下一条指令。']
        :['编译器准备实参 7，再发出 CALL f。','示例约定用 R0 带回函数的结果，调用者把它交给 z。']
    }
  }
  if (story==='reuse'||story==='invalidate') {
    const safe=story==='reuse'
    return {
      name:'查看表达式',options:['代入数值','值编号'],
      notes:[
        ['把运算符和两个输入的值编号记在一起，结果保存在 p 中。','a₀ 和 b₀ 分别代表 2 和 3。按这组输入查表，能找到结果 p。'],
        safe?['c 改成 9。再看下一行，两个加数仍是 2 和 3。','只有 c 被改写。加法依赖的仍是 a₀ 和 b₀。']
          :['a 从 2 变成 3。第二次相加时会读到这个新值。','新定义产生 a₁。即使变量名相同，它也不再是 a₀。'],
        safe?['两次都算 2 + 3。结果相等，还要核对它们的来源。','两次加法都使用 a₀、b₀，运算相同，p 也没有被改写。']
          :['第二次相加得到 6，复用 p 却只能得到 5。','第一次读 a₀，第二次读 a₁。两次加法的输入已经不同。'],
        safe?['把 p 中的 5 送给 q，省去下方的一次加法。','输入的值编号都相同，q 可以直接使用 p 保存的结果。']
          :['保留第二次加法。这个例子里 p = 5，q = 6。','a₁ 和 a₀ 来源不同，不能把 p 当作第二次加法的结果。']
      ][step]
    }
  }
  if (story==='port') return {
    name:'跟踪源操作数',options:['追踪 x','追踪 y'],
    notes:[
      ['假设 x、y 是 32 位整数。左操作数 x 取 2。','右操作数 y 取 3。相加得到 5。'],
      ['x 仍是左操作数。i32 标记整数位宽，尚未选定寄存器。','y 仍是右操作数。add 保留了源程序中的加法。'],
      ['x 放在 w1。ADD 将和写到独立的目的寄存器 w0。','y 放在 w2。ADD 读取 w1 和 w2，把 5 写入 w0。'],
      ['先把 r1 中的 x 复制到 r0，给下一条加法准备左操作数。','第二条指令读取 r2 中的 y，与 r0 相加，再写回 r0。']
    ][step]
  }
  if (story==='check') return step<2 ? {
    name:'沿一条路径执行',options:['p 为真','p 为假'],
    notes:step===0
      ?['条件成立，执行赋值。离开 if 时，x 已经是 1。','条件不成立，跳过赋值。此时 x 还没有初始值。']
      :['真分支带来已赋值集合 {x}。另一条路径也能到达汇合点。','假分支带来的集合是 ∅，它没有为 x 提供定义。']
  } : {
    name:'比较修改前后',options:['原程序','补上 x = 0'],
    notes:step===2
      ?['只有真分支定义了 x。取交集后，没有一个变量能保证已赋值。','试加 else x = 0。两条路径都定义 x，交集现在是 {x}。']
      :['假分支能把未初始化的 x 带到读取点，因此需要提示。','试加 else x = 0 后，这两条路径上的 x 都可以安全读取。']
  }
}

function Nibble({digits,k,chosen,select}:{digits:string;k:number;chosen:boolean;select:Diagram['select']}) {
  const {time,reduced,cue}=useTrace()
  const {events,hot}=useOrigin(k?'low':'high')
  const tint=chosen||hot?'focus':'ink'
  const label=k?'查看低四位':'查看高四位'
  return <g transform={'translate('+(97+186*k)+' 0)'} {...events} {...hit(label,()=>select(k),chosen)}>
    <title>{label}</title>
    <path d="M-84 36H84" stroke="var(--df-muted)"/>
    {[...digits].map((digit,j)=>{
      const x=(j-1.5)*42
      return <g key={j}>
        <path d={'M'+(x-21)+' 32v9M'+(x+21)+' 32v9'} stroke="var(--df-muted)"/>
        <Caption x={x} y={18} size={17} mono>{7-k*4-j}</Caption>
        <Datum x={x} y={69} w={39} size={33} text={digit} hue={tint} delay={j*.055}/>
      </g>
    })}
    <path d="M-81 100v2q0 7 7 7h64q10 0 10 11q0-11 10-11h64q7 0 7-7v-2" stroke={hot?colors.focus:'var(--df-wire)'} fill="none" strokeWidth="1.35"/>
    {chosen&&!reduced&&[-1,1].map(side=><motion.path key={side+cue} transform={'scale('+side+' 1)'}
      fill="none" strokeWidth="1.9" stroke={colors.focus} d="M-81 100v2q0 7 7 7h64q10 0 10 11"
      initial={{pathLength:0}} animate={{pathLength:1}} transition={time(.48,.18)}/>)}
    <Datum x={0} y={151} text={'0x'+parseInt(digits,2).toString(16).toUpperCase()} hue={tint} size={25} receive={chosen?.64:undefined}/>
    <rect x="-88" y="2" width="176" height="183" className="df-focus" rx="4"/>
  </g>
}

function Bits({instruction,option,select}:Diagram&{instruction:string}) {
  return <>{instruction.trim().split(/\s+/).map((digits,k)=>
    <Nibble key={k} digits={digits} k={k} chosen={option===k} select={select}/>
  )}</>
}

function Arithmetic({step,option,select}:Diagram) {
  const array=step===3
  const {time}=useTrace()
  const [a,b]=tuples[option]
  const names=step===1?['R1','R2','R1']:array?['A','B','C']:['x','y','sum']
  const scalarY=[51,143,97], vectorY=[38,93,158]
  return <>
    {array?<g>
      <path d="M7 122H366" stroke="var(--df-wire)" strokeWidth="1.25"/>
      <motion.path d="M-24 13h-8v169h8M24 13h8v169h-8" stroke={colors.focus} strokeWidth="1.4" fill="none"
        initial={false} animate={{x:119+104*option}} transition={time(.34)}/>
    </g>:<>
      <Wire path={route(73,51,150,86)} tag="left" cargo={String(a)} delay={.12}/>
      <Wire path={route(73,143,150,108)} tag="right" cargo={String(b)} delay={.12}/>
      <Wire path={route(226,97,300,97)} tag="result" hue="focus" cargo={String(a+b)} delay={.61}/>
    </>}
    <Datum x={array?14:188} y={array?93:97} w={array?27:62} text={step===1?'ADD':'+'} tag="add" size={step===1?23:29}/>
    {names.map((name,i)=>{
      const x=i===2?328:46, y=scalarY[i], tag=['left','right','result'][i]
      return <g key={i}>
        <Caption x={array?51:x} y={array?vectorY[i]:[13,180,54][i]} size={20} mono>{name}</Caption>
        {(array?tuples:[[a,b]]).map(([u,v],j)=>{
          const active=!array||option===j
          return <Datum key={j} x={array?119+104*j:x} y={array?vectorY[i]:y} w={61} size={array?26:32}
            text={String([u,v,u+v][i])} tag={active?tag:undefined} hue={active&&(i===2||array)?'focus':'ink'}
            delay={array?j*.045:0} receive={active&&i===2?(array?.42:1.06):undefined}
            action={array?()=>select(j):undefined} label={array?'查看第 '+(j+1)+' 列':'追踪 '+name} pressed={active}/>
        })}
      </g>
    })}
    {step===1&&<Caption x={328} y={141}>写回</Caption>}
  </>
}

function Dispatch({option,select}:Diagram) {
  const {time}=useTrace()
  const type=option?'B':'A'
  return <>
    <Caption x={50} y={47} mono size={19}>obj</Caption>
    <Datum x={50} y={97} text={type} size={30} tag="receiver"/>
    <Wire path={route(73,97,129,97)} tag="receiver" cargo={type} delay={.1}/>
    <Caption x={179} y={47}>方法表</Caption>
    <Datum x={179} y={97} tag="method" text={type+'[f]'} w={89}/>
    <path d="M286 97H370" stroke="var(--df-muted)" strokeWidth="1"/>
    {[0,1].map(i=><g key={i}>
      <Wire path={route(220,97,278,56+82*i)} quiet={i!==option} delay={.58} hue="focus"/>
      <Datum x={327} y={56+82*i} w={89} h={51} text={(i?'B':'A')+'.f'} size={24}
        hue={i===option?'focus':'muted'} receive={i===option?1.02:undefined}
        action={()=>select(i)} label={i?'把接收者换成 B':'把接收者换成 A'} pressed={option===i}/>
    </g>)}
    <motion.path d="M-38 0h76" initial={false} animate={{x:327,y:75+82*option}}
      stroke={colors.focus} strokeWidth="1.4" transition={time(.36,.05)}/>
    <Caption x={113} y={154} mono size={18}>obj.f(7)</Caption>
  </>
}

function Calls({step,option,select}:Diagram) {
  if(step===3) return <Dispatch {...{step,option,select}}/>
  const first=step===0, returning=!first&&option===1, y=first?97:58
  const outbound=returning?'muted':'ink', inbound=returning?'focus':'muted'
  return <>
    <Caption x={51} y={y-40}>调用者</Caption>
    <Caption x={190} y={y-40} mono size={19}>R0</Caption>
    <Caption x={323} y={y-40}>被调函数</Caption>
    <Wire path={route(first?79:98,y,160,y)} quiet={option===1} tag="argument" cargo="7" delay={.09}/>
    <Wire path={route(222,y,292,y)} quiet={first||returning} tag="method" cargo="7" delay={.57}/>
    <Datum x={51} y={y} w={94} tag={first?'argument':'method'} text={first?'7':step===1?'CALL f':'f(7)'} size={first?27:21} hue={outbound}/>
    <Datum x={190} y={y} w={64} tag="register" also={first&&option?undefined:'argument'} text={first&&option?'—':'7'} receive={option===0?.56:undefined}
      action={first?()=>select(option===0?1:0):undefined} label={first?(option?'传入实参':'查看传参前'):undefined} size={27} hue={option===0?'focus':'muted'}/>
    <Datum x={323} y={y} w={70} text="f" size={26} tag="method" hue={first||returning?'muted':'ink'} receive={first||returning?undefined:1}/>
    {first?<Caption x={190} y={154}>实参寄存器</Caption>:<>
      <Wire path={route(323,83,323,113,[323,93],[323,103])} hue="focus" quiet={!returning} delay={.09} draw={.33}/>
      {step===1
        ?<Wire path={route(273,139,96,139)} quiet={!returning} hue="focus" delay={.42}/>
        :<>
          <Wire path={route(279,139,223,139)} quiet={!returning} hue="focus" delay={.42} draw={.38}/>
          <Wire path={route(158,139,79,139)} quiet={!returning} hue="focus" delay={.81} draw={.38}/>
          <Datum x={190} y={139} w={68} text="R0" tag="register" hue={inbound}/>
        </>}
      <Datum x={323} y={139} w={99} text={step===1?'返回地址':'返回值'} size={19} tag="return" hue={returning?'ink':'muted'}/>
      <Datum x={51} y={139} w={90} text={step===1?'下一条':'z'} tag="return" size={step===1?19:26}
        hue={inbound} receive={returning?(step===1?.89:1.14):undefined}/>
      <Caption x={190} y={181}>{step===1?'控制返回':'传回结果'}</Caption>
    </>}
  </>
}

// This exercise has only two intervening assignments. Record identities before
// and after that definition to decide whether the second addition can share p.
function numberAdditions(definition:string) {
  const [a,b]=tuples[0]
  const before={name:'a₀',value:a}, other={name:'b₀',value:b}
  const after=definition==='a = a + 1'?{name:'a₁',value:a+1}:before
  const add=(left:typeof before)=>({key:left.name+'+'+other.name,sum:left.value+other.value})
  const p=add(before), q=add(after)
  return {before,after,other,p,q,safe:p.key===q.key}
}

function Expressions({step,option,definition}:Diagram&{definition:string}) {
  const {time,reduced}=useTrace()
  const {before,after,other,p,q,safe}=numberAdditions(definition)
  const numbered=option===1,merged=safe&&step===3
  const firstY=step?39:50
  const operand=({name,value}:typeof before)=>numbered?name:name[0]+'='+value
  const result=(name:string,value:number)=>numbered?name:name+' = '+value
  return <>
    <Wire path={route(190,firstY,265,firstY)} tag="p" cargo={numbered?'p':String(p.sum)} delay={.28} still={merged}/>
    {step>0&&!merged&&<>
      <Wire path={route(40,63,40,129,[40,83],[40,108])} tag={safe?'a0':'a1'} delay={.15}
        hue={safe?'ink':'caution'} cargo={safe?(numbered?'a':String(before.value)):undefined}/>
      <Wire path={route(157,63,157,129,[157,83],[157,108])} tag="b0" delay={.15} cargo={numbered?'b':String(other.value)}/>
    </>}
    {step>1&&!merged&&<Wire path={route(190,154,265,154)} tag="q" hue="focus" cargo={numbered?'q':String(q.sum)} delay={.61}/>}
    {merged&&<Wire path={route(320,63,320,129,[320,85],[320,114])} hue="focus" cargo={numbered?'p':String(p.sum)} delay={.27}/>}
    <Datum x={40} y={firstY} w={71} text={operand(before)} tag="a0"/>
    <Datum x={99} y={firstY} w={44} text="+" size={23} tag="add0"/>
    <Datum x={157} y={firstY} w={71} text={operand(other)} tag="b0"/>
    <Datum x={320} y={firstY} w={106} text={result('p',p.sum)} tag="p" hue={merged||!step?'focus':'ink'}
      delay={.07} receive={merged?undefined:.74}/>
    {!step&&<g>
      <path d="M8 96H372" stroke="var(--df-rule)"/>
      <Caption x={43} y={143}>{numbered?'代入':'记录'}</Caption>
      <Caption x={87} y={143} mono size={21}>(</Caption>
      <Datum x={108} y={143} w={36} text="+" tag="add0" size={20} delay={.3}/>
      <Caption x={126} y={143} mono size={20}>,</Caption>
      <Datum x={153} y={143} w={42} tag="a0" text={numbered?String(before.value):before.name} size={20} delay={.36}/>
      <Caption x={177} y={143} mono size={20}>,</Caption>
      <Datum x={204} y={143} w={42} tag="b0" text={numbered?String(other.value):other.name} size={20} delay={.42}/>
      <Caption x={227} y={143} mono size={21}>)</Caption>
      <Wire path={route(248,143,288,143)} tag="p" delay={.59} draw={.4}/>
      <Datum x={320} y={143} w={62} tag="p" text={numbered?String(p.sum):'p'} size={23} receive={.96}/>
    </g>}
    {step>0&&<>
      {!safe&&<Datum x={76} y={96} w={47} h={32} text="+1" hue="caution" tag="increment" size={18}/>}
      <motion.g initial={false} animate={{opacity:merged?.47:1}} transition={time(.28)}>
        <Datum x={40} y={154} w={71} text={operand(after)} tag={merged?undefined:safe?'a0':'a1'}
          hue={safe?'ink':'caution'} delay={.11}/>
        <Datum x={157} y={154} w={71} text={operand(other)} tag={merged?undefined:'b0'} delay={.11}/>
        {step>1&&<Datum x={99} y={154} w={44} text="+" tag={merged?undefined:'add1'} size={23} delay={.15}/>}
      </motion.g>
    </>}
    {safe&&step>0&&!merged&&<Datum x={269} y={96} w={98} h={33} text={definition} size={19} tag="c" hue="muted" delay={.1}/>}
    {step===1&&<Caption x={320} y={154}>新输入</Caption>}
    {step>1&&<Datum x={320} y={154} w={106} tag="q" hue="focus" text={result('q',q.sum)}
      delay={.19} receive={merged?.7:1.06}/>}
    {merged&&<>
      <motion.path d="M11 154H184" stroke="var(--sub)" strokeWidth="1.2" fill="none"
        initial={reduced?false:{pathLength:0}} animate={{pathLength:1}} transition={time(.33)}/>
      <Caption x={99} y={111}>省一次加法</Caption>
      <Caption x={257} y={96} hue="focus">复用</Caption>
    </>}
  </>
}

function Portability({step,option,select}:Diagram) {
  const two=step===3
  const [x,y]=tuples[0], sum=x+y
  const names=[[String(x),String(y)],[String(x),String(y)],['w1','w2'],['r1','r2']][step]
  const firstOutput=two?48:97
  return <>
    <Wire path={route(86,48,151,two?48:85)} tag="left" quiet={option===1} hue="focus" cargo={String(x)} delay={.08}/>
    <Wire path={route(86,146,151,two?146:109)} tag="right" quiet={option===0} hue="focus" cargo={String(y)} delay={two?.52:.08}/>
    <Wire path={route(225,firstOutput,287,firstOutput)} hue="focus" quiet={two&&option===1}
      cargo={String(two?x:sum)} delay={.51} draw={.36}/>
    {two&&<>
      <Wire path={route(323,73,196,122,[310,107],[219,83])} tag="temporary" hue={option===0?'focus':'ink'}
        cargo={option===0?String(x):undefined} delay={.8} draw={.28}/>
      <Wire path={route(225,146,287,146)} hue="focus" cargo={String(sum)} delay={1.04} draw={.31}/>
    </>}
    {names.map((name,i)=><g key={i}>
      <Datum x={53} y={i?146:48} w={88} text={name} size={25} tag={i?'right':'left'}
        hue={i===option?'focus':'ink'} action={()=>select(i)} pressed={option===i} label={i?'追踪右操作数 y':'追踪左操作数 x'}/>
      <Caption x={53} y={i?182:12} mono size={18}>
        {step<2?(i?'y':'x'):i?'y = '+y:'x = '+x}
      </Caption>
    </g>)}
    <Datum x={188} y={firstOutput} w={75} text={['+','add','ADD','MOV'][step]} size={24} tag={two?'copy':'add'}/>
    <Datum x={325} y={firstOutput} w={85} hue={two&&option?'ink':'focus'} text={[String(sum),String(sum),'w0','r0'][step]}
      tag={two?'temporary':'result'} size={25} receive={two&&option?undefined:.84}/>
    {step===1&&<Datum x={188} y={55} tag="type" text="i32" hue="muted" size={18} h={32}/>}
    {step===2&&<Caption x={325} y={141} mono size={21}>{sum}</Caption>}
    {two&&<>
      <Caption x={325} y={12}>先存 {x}</Caption>
      <Datum x={188} y={146} w={75} text="ADD" tag="add" size={24} delay={.12}/>
      <Datum x={325} y={146} w={85} text="r0" tag="result" size={25} hue="focus" delay={.19} receive={1.28}/>
      <Caption x={325} y={182}>再存 {sum}</Caption>
    </>}
  </>
}

function assignmentFacts(repaired:boolean) {
  const branches=[['x'],repaired?['x']:[]]
  const common=branches[0].filter(name=>branches[1].includes(name))
  const show=(facts:string[])=>facts.length?'{'+facts.join(', ')+'}':'∅'
  const inputs=branches.map(show), result=show(common)
  return {inputs,result,equation:inputs.join(' ∩ ')+' = '+result,canRead:common.includes('x')}
}

function Branches({step,option,select}:Diagram) {
  const {origin}=useTrace()
  const analyze=step>=2,repaired=analyze&&option===1
  const facts=assignmentFacts(repaired)
  const risk=analyze?!facts.canRead:option===1
  const resultColor=risk?'caution':'focus'
  return <>
    {[0,1].map(i=>{
      const y=i?153:41,quiet=!analyze&&option!==i,tag=i?'no':'yes'
      const hue:Color=quiet?'muted':i&&!repaired?'caution':!analyze||origin===tag?'focus':'ink'
      const start=route(42,i?122:72,98,y,[55,y],[77,y])
      const end=route(190,y,analyze?229:262,i?108:86)
      return <g key={i}>
        <Wire path={start} tag={tag} quiet={quiet} hue={hue} cargo={i?'F':'T'} delay={.06}/>
        <Wire path={end} tag={tag} quiet={quiet} hue={hue} delay={.54} draw={.38}/>
        <Caption x={47} y={i?172:22} hue={hue}>{i?'假':'真'}</Caption>
        <Datum x={145} y={y} w={92} text={i?(repaired?'x = 0':'未赋值'):'x = 1'} size={i&&!repaired?19:21}
          tag={tag} hue={hue} action={!analyze?()=>select(i):undefined} pressed={option===i}
          label={analyze?(i?'追踪假分支':'追踪真分支'):i?'走假分支':'走真分支'}/>
        {step>=1&&<Caption x={145} y={i?111:82} mono hue={hue} size={19}>{facts.inputs[i]}</Caption>}
      </g>
    })}
    <path d="M39 68L69 97L39 126L9 97Z" fill="none" stroke={origin==='condition'?colors.focus:'var(--df-wire)'} strokeWidth="1.25"/>
    <Datum x={39} y={97} w={49} h={40} text="p" tag="condition" size={22}/>
    {analyze?<>
      <Wire path={route(267,97,305,97)} delay={.9} draw={.31} hue={resultColor}/>
      <Datum x={248} y={97} text="∩" tag="merge" w={37} size={27}/>
      <Datum x={341} y={97} w={65} text={facts.result} tag="read" hue={resultColor} size={23} receive={1.18}/>
      <Caption x={318} y={49} mono={step===3}>{step===2?'一定已赋值':'use(x)'}</Caption>
      {step===3&&<Caption x={315} y={150} hue={resultColor}>{facts.canRead?'可以读取':'可能未赋值'}</Caption>}
    </>:<>
      <Datum x={317} y={97} w={110} text={step===1?'汇合':option?'x = ?':'x = 1'} tag={step===1?'merge':'read'} hue={resultColor} size={22} receive={.9}/>
      <Caption x={317} y={146} hue={resultColor}>{option?'未初始化':'已赋值'}</Caption>
    </>}
  </>
}

function Other({fig,step}:{fig:Props['fig'];step:number}) {
  const previous=fig.blocks[step-1]?.[1]
  const current=fig.blocks[step]?.[1]??fig.value??''
  const abbreviated=(s:string)=>{
    let result='',space=0
    for(const ch of s) {
      space+=(ch.codePointAt(0)??0)>127?1:.61
      if(space>6.2) return result+'…'
      result+=ch
    }
    return result
  }
  return <>
    <Wire path={route(149,97,230,97)} hue="focus" quiet={!previous}/>
    <Caption x={75} y={50}>{previous?'上一步':'起点'}</Caption>
    <Caption x={305} y={50}>当前值</Caption>
    <Datum x={75} y={97} w={142} text={previous?abbreviated(previous):'·'} hue="muted" size={18}/>
    <Datum x={305} y={97} w={142} text={abbreviated(current)} hue="focus" size={18} receive={.44}/>
  </>
}

function Plot({story,fig,step,option,select}:{story:Story;fig:Props['fig']}&Diagram) {
  const shared={step,option,select}
  switch (story) {
    case 'arithmetic': return step===0?<Bits {...shared} instruction={fig.blocks[step][1]}/>:<Arithmetic {...shared}/>
    case 'call': return <Calls {...shared}/>
    case 'reuse': case 'invalidate': return <Expressions {...shared} definition={fig.blocks[1][1]}/>
    case 'port': return <Portability {...shared}/>
    case 'check': return <Branches {...shared}/>
    default: return <Other fig={fig} step={step}/>
  }
}

function SourceWord({text,tag}:{text:string;tag:string}) {
  // On a two-address machine the destination is also a source operand.
  const also=text==='R1'?'result':text==='r0'&&tag==='result'?'temporary':undefined
  const {events,hot}=useOrigin(tag,also)
  return <span {...events} data-ref={tag||undefined} data-hot={hot||undefined}>{text}</span>
}

function CodeLine({story,row,code}:{story:Story;row:number;code:string}) {
  const seen=new Map<string,number>()
  const tokens=code.match(/\{x\}|真支|假支|[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_]/gu)??[]
  return <code className="df-instruction">{tokens.map((word,i)=>{
    if(!word.trim()) return word
    const group=word==='{x}'||word==='∅'?'set':word
    const count=seen.get(group)??0
    seen.set(group,count+1)
    const tag=provenance(story,row,word,count)
    return <SourceWord key={i} text={word} tag={tag}/>
  })}</code>
}

function Source({fig,story,go,step,option,sub}:{
  fig:Props['fig'];story:Story;go:(step:number)=>void;step:number;option:number;sub?:string
}) {
  const {uid,time,reduced,pin}=useTrace()
  const repaired=story==='check'&&step>=2&&option===1
  const extra=fig.value&&fig.value!==fig.blocks[fig.active]?.[1]?fig.value:undefined
  return <div className="df-source">
    <div className="df-lines" role="group" aria-label="点选一行，查看对应的操作">
      {fig.blocks.map(([title,original],i)=>{
        const current=step===i
        const caption=repaired&&i===3?'可以读取':title
        let code=original
        if(story==='port'&&i===3) code+='\nADD r0,r2'
        if(repaired&&i===0) code+='\nelse   x=0'
        if(repaired&&i===2) code=assignmentFacts(true).equation
        return <button key={i} type="button" className="df-stop" aria-pressed={current}
          aria-current={current?'step':undefined} aria-label={caption+'，'+code}
          aria-controls={uid+'-diagram'} title={title+' · '+code}
          onClick={event=>{
            const tag=(event.target as Element).closest<HTMLElement>('[data-ref]')?.dataset.ref
            if(current&&tag) pin(tag)
            else go(i)
          }}>
          {current&&<motion.i className="df-line-mark" layoutId={reduced?undefined:uid+'-mark'}
            initial={false} aria-hidden="true" transition={time(.37)}/>}
          <span className="df-line-no" aria-hidden="true">{String(i+1).padStart(2,'0')}</span>
          <CodeLine story={story} row={i} code={code}/>
          <span className="df-line-title">{caption}</span>
        </button>
      })}
    </div>
    {sub&&<p className="df-sub">{sub}</p>}
    {extra&&<code className="df-extra">{extra}</code>}
  </div>
}

function Inspector({story,step,option,select}:{story:Story}&Diagram) {
  const {uid,time,reduced,reverse}=useTrace()
  const info=probe(story,step)
  if(!info) return null
  const hint=info.notes[option]
  return <div className="df-inspect">
    <div className="df-choice" role="group" aria-label={info.name}>
      {info.options.map((item,j)=><button key={item} type="button" aria-pressed={option===j}
        aria-controls={uid+'-diagram'} title={info.name+' · '+item} onClick={()=>select(j)}>{item}</button>)}
    </div>
    <div className="df-detail" aria-live="polite" aria-atomic="true">
      <motion.p key={hint} initial={reduced?false:{y:reverse?-4:4,opacity:.33}} animate={{y:0,opacity:1}} transition={time(.24)}>{hint}</motion.p>
    </div>
  </div>
}

function Workbench({props,story}:{props:Props;story:Story}) {
  const {fig,values,index,previous,frames,jump,pause,speed,reduced}=props
  const uid='df'+useId().replace(/[^a-zA-Z0-9]/g,'')
  const [choices,setChoices]=useState<Record<string,number>>({})
  const [preview,setPreview]=useState<{index:number;step:number}>()
  const [hover,setHover]=useState<{step:number;tag:string}>()
  const [lock,setLock]=useState<{step:number;tag:string}>()
  const step=(!fig.jump&&preview?.index===index)?preview.step:Math.max(0,Math.min(fig.active,fig.blocks.length-1))
  const group=story==='arithmetic'&&step>0&&step<3?'sample':
    story==='invalidate'||story==='reuse'||story==='port'?'operands':
    story==='check'?(step<2?'path':'repair'):String(step)
  const option=choices[group]??(story==='call'&&step===2?1:0)
  const select=(n:number)=>{
    pause();setLock(undefined);setHover(undefined)
    setChoices(old=>({...old,[group]:n}))
  }
  const go=(target:number)=>{
    setLock(undefined);setHover(undefined)
    if(fig.jump) jump(target)
    else {pause();setPreview({index,step:target})}
  }
  const pinned=lock?.step===step?lock.tag:undefined
  const pin=(tag:string)=>{
    // Related source operands operate the very same control as their counterparts in the drawing.
    if(story==='port'&&['left','right'].includes(tag)) return select(tag==='left'?0:1)
    if(story==='arithmetic'&&!step&&['high','low'].includes(tag)) return select(tag==='high'?0:1)
    if(story==='check'&&step<2&&['yes','no'].includes(tag)) return select(tag==='yes'?0:1)
    pause();setHover(undefined);setLock(pinned===tag?undefined:{step,tag})
  }
  const sub=fig.sub===values.mode?undefined:fig.sub
  const old=frames[previous]?.fig
  const reverse=old?.kind==='flow'?old.active>step:previous>index
  const shared={story,fig,step,option,select}
  const label=[fig.sub,fig.blocks[step]?.[0],fig.blocks[step]?.[1]].filter(Boolean).join('，')
  const rate=speed>0?speed:1
  const focus=(tag?:string)=>setHover(tag?{step,tag}:undefined)
  const origin=hover?.step===step?hover.tag:pinned??preferred(story,step,option)
  return <TraceContext.Provider value={{uid,speed:rate,reduced,cue:[index,step,option].join('/'),reverse,origin,pinned,preview:focus,pin}}>
    <div className="df-workbench" data-still={reduced?'true':undefined} style={{'--df-ease':(reduced?0:.17/rate)+'s'} as CSSProperties}>
      <div className="df-focus-area">
        <Source {...shared} go={go} sub={sub}/>
        <svg className="df-circuit" id={uid+'-diagram'} viewBox="0 0 380 194" role="group" aria-label={label}>
          <Plot {...shared}/>
        </svg>
      </div>
      <Inspector {...shared}/>
    </div>
  </TraceContext.Provider>
}

export default function Flow(props:Props) {
  if(!props.fig.blocks.length) return <>{props.fallback}</>
  const session=JSON.stringify([props.id,props.values,props.fig.blocks])
  return <Workbench key={session} props={props} story={identify(props)}/>
}
