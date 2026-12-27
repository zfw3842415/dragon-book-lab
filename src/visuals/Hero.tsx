import {useCallback,useLayoutEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import {motion} from 'motion/react'
import {drawPanel,instruction,names,panelState,type Readout} from './engine/flip'
import type {VisualProps} from './types'
import './Hero.css'
type Props=VisualProps<'machine'>
function Scrubber({label,name,n,min,max,tint,onInput}:{label:string;name:string;n:number;min:number;max:number;tint:'orange'|'cyan';onInput:(n:number)=>void}){
  const ratio=(n-min)/(max-min)
  const marks=name==='factor'?8:41
  return <label className={'fp-dial fp-'+tint} data-pan="" style={{'--fraction':ratio} as CSSProperties}>
    <span className="fp-dial-name">{label}</span><output>{n}</output>
    <span className="fp-ruler" aria-hidden="true">
      {Array.from({length:marks},(_,j)=><i key={j} data-tall={j===0||j===marks-1||marks>8&&j%5===0?'y':''}/>)}
      <b/>
    </span>
    <input aria-label={'拖动'+label} type="range" name={name} value={n} min={min} max={max} step="1" onChange={e=>onInput(Number(e.target.value))}/>
  </label>
}
function Display({state,index,reduced,speed,previous,day,advance,last}:{state:Readout;index:number;previous:number;reduced:boolean;speed:number;day:boolean;advance:()=>void;last:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const old=useRef<{state:Readout;index:number;day:boolean}|null>(null)
  useLayoutEffect(()=>{
    const node=canvas.current!
    const prev=old.current
    const opts={day,speed,reduced,reverse:index<previous,quick:prev?.index===index}
    let clean=drawPanel(node,state,prev?.state,opts)
    old.current={state,index,day}
    let lastW=node.clientWidth
    const observer=new ResizeObserver(()=>{
      if(node.clientWidth===lastW)return
      lastW=node.clientWidth
      clean?.()
      clean=drawPanel(node,state,undefined,{...opts,reduced:true})
    })
    observer.observe(node)
    return ()=>{clean?.();observer.disconnect()}
  },[state,day,reduced,index,previous,speed])
  return <button type="button" className="fp-display" onClick={advance} aria-label={'点阵显示 '+state.alt+'，'+(last?'回到第一步':'进入下一步')}>
    <canvas ref={canvas} style={{aspectRatio:state.cols+' / '+state.rows}} aria-hidden="true"/>
  </button>
}
const byteDetails=['','6B　带 8 位立即数的有符号乘法','C0　读写同一个 EAX 寄存器','']
export default function Hero({fig,index,previous,speed,reduced,jump,tune,pause,values}:Props){
  const box=useRef<HTMLDivElement>(null)
  const [compact,small]=useState(false)
  const [day,light]=useState(false)
  const [byte,inspect]=useState(0)
  const {mode}=fig,n=Number(values.n),k=Number(values.factor??3)
  const phases=names[mode],last=index===phases.length-1
  const source=phases[index]
  const showCode=index===2&&mode===0
  useLayoutEffect(()=>{
    const node=box.current!
    const stage=node.closest('.stage')
    const read=()=>{
      small(node.clientWidth<=580)
      light(!stage?.classList.contains('studio-stage'))
    }
    read()
    const obs=new ResizeObserver(read)
    const change=new MutationObserver(read)
    obs.observe(node)
    if(stage)change.observe(stage,{attributes:true,attributeFilter:['class']})
    return ()=>{obs.disconnect();change.disconnect()}
  },[])
  useLayoutEffect(()=>{inspect(0)},[mode,index])
  const state=useMemo(()=>panelState(mode,index,k,n,compact,byte),[mode,index,k,n,compact,byte])
  const update=useCallback((key:string,value:number)=>{pause();tune?.({[key]:String(value)})},[pause,tune])
  const keys=instruction(k).split(' ')
  return <div ref={box} className="fp-instrument" data-paper={day?'day':'night'}>
    <div className="fp-top">
      <div className="fp-read-label"><span>{source}</span><code>{state.register}</code></div>
      <code className="fp-expression">{byte===3?keys[2]+'　立即数 '+k:byteDetails[byte]||state.legend}</code>
    </div>
    <Display state={state} index={index} previous={previous} speed={speed} reduced={reduced} day={day} last={last} advance={()=>jump(last?0:index+1)}/>
    {showCode?<div className="fp-bytes" data-pan="" role="group" aria-label="查看指令的每个字节">{keys.map((hex,i)=>
      <button type="button" key={i} onMouseEnter={()=>inspect(i+1)} onMouseLeave={()=>inspect(0)} onFocus={()=>inspect(i+1)} onBlur={()=>inspect(0)} onClick={()=>{pause();inspect(i+1)}} aria-pressed={byte===i+1}>
        <span>{['操作码','寄存器','立即数'][i]}</span><code>{parseInt(hex,16).toString(2).padStart(8,'0')}</code>
      </button>)}</div>:<div className="fp-phases" role="group" aria-label="选择处理阶段">
      {phases.map((title,j)=><button type="button" key={title} onClick={()=>jump(j)} aria-pressed={index===j} className={j<index?'was':''}>
        {index===j&&<motion.i layoutId={'fp-pick-'+mode} transition={reduced?{duration:0}:{type:'spring',stiffness:440,damping:37}}/>}
        {title}</button>)}
    </div>}
    {tune&&<div className="fp-knobs">
      <Scrubber name="factor" label="乘数" n={k} min={2} max={9} tint="orange" onInput={v=>update('factor',v)}/>
      <span className="fp-slit"/>
      <Scrubber name="n" label="输入 n" n={n} min={-99} max={99} tint="cyan" onInput={v=>update('n',v)}/>
    </div>}
  </div>
}
