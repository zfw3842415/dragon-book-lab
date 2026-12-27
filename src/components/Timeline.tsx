import {useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import {Check,ChevronDown} from 'lucide-react'
import {motion,AnimatePresence} from 'motion/react'
import {Pane} from './Common'
import {cn} from '@/lib/utils'
import type {Frame} from '@/lab/model'
type TimelineProps={frames:Frame[];index:number;move:(next:number)=>void;stop:()=>void;reduced:boolean}

export function Timeline({frames,index,move,stop,reduced}:TimelineProps){
  const [peek,preview]=useState<number|null>(null)
  const [list,show]=useState(false)
  const [dragging,drag]=useState(false)
  const ref=useRef<HTMLDivElement>(null)
  const count=frames.length
  const stepRatio=100/Math.max(1,count-1)
  const positional=(e:PointerEvent)=>{
    const r=ref.current?.getBoundingClientRect()
    if(r&&r.width)preview(Math.max(0,Math.min(count-1,Math.round((e.clientX-r.left)*(count-1)/r.width))))
  }
  const leave=()=>{preview(null);drag(false)}
  return <>
    <div className={cn('seek',dragging&&'dragging')} ref={ref} style={{'--done':(count===1?100:index*stepRatio)+'%','--hint':(peek??index)*stepRatio+'%'} as CSSProperties}>
      <div className="track" aria-hidden="true"><span/>{count<=22&&frames.map((_,j)=><i key={j} className={cn(j<=index&&'passed',j===index&&'current')} style={{left:(stepRatio*j)+'%'}}/>)}</div>
      <input type="range" aria-label="演示步骤" aria-valuetext={'第 '+(index+1)+' 步，'+frames[index].title} min={1} max={count} disabled={count<2} value={index+1}
        onPointerMove={positional} onPointerDown={e=>{drag(true);stop();positional(e)}} onPointerCancel={leave} onPointerLeave={()=>{if(!dragging)preview(null)}} onPointerUp={leave}
        onChange={e=>move(+e.target.value-1)}/>
      <AnimatePresence>{peek!=null&&frames[peek]&&<motion.div className="seek-tip" aria-hidden="true" initial={{opacity:0,y:reduced?0:5}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:reduced?0:.14}}>
        <b>{peek+1}</b><span>{frames[peek].title}</span>
      </motion.div>}</AnimatePresence>
    </div>
    <button type="button" className="step-count" aria-label={'查看全部步骤，当前第 '+(index+1)+' 步，共 '+count+' 步'} title="查看全部步骤" onClick={()=>{stop();show(true)}}>
      <b>{index+1}</b><span>/</span>{count}<ChevronDown size={13}/>
    </button>
    {list&&<Pane open title="演示步骤" description={'共 '+count+' 步，选择一步查看当时的状态。'} close={()=>show(false)} className="step-picker">
      <div className="step-links">{frames.map((f,j)=><button type="button" aria-current={index===j?'step':undefined} key={j}
        ref={el=>{if(el&&j===index)el.parentElement!.scrollTop=el.offsetTop-110}}
        onClick={()=>{move(j);show(false)}}>
        <span>{String(j+1).padStart(2,'0')}</span><div><b>{f.title}</b><p>{f.text}</p></div>{index===j&&<Check size={17}/>}
      </button>)}</div>
    </Pane>}
  </>
}
