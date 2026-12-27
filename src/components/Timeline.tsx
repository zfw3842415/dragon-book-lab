import {useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import {ChevronDown} from 'lucide-react'
import {motion,AnimatePresence} from 'motion/react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from './ui/dropdown-menu'
import {cn} from '@/lib/utils'
import type {Frame} from '@/lab/model'
type TimelineProps={frames:Frame[];index:number;move:(next:number)=>void;stop:()=>void;reduced:boolean}

export function Timeline({frames,index,move,stop,reduced}:TimelineProps){
  const [peek,preview]=useState<number|null>(null)
  const currentStep = useRef<HTMLDivElement>(null)
  const entering = useRef(false)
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
    <DropdownMenu onOpenChange={open => {
      entering.current = open
      if (open) stop()
    }}>
      <DropdownMenuTrigger className="step-count" title="查看全部步骤"
        aria-label={'查看全部步骤，当前第 '+(index+1)+' 步，共 '+count+' 步'}>
        <b>{index+1}</b><span>/</span>{count}<ChevronDown size={13}/>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-labelledby={undefined} className="step-menu" aria-label="演示步骤" align="end"
        onFocus={event => {
          if (!entering.current || event.target !== event.currentTarget) return
          entering.current = false
          const item = currentStep.current
          if (!item) return
          event.preventDefault()
          item.focus({preventScroll: true})
          const menu = event.currentTarget
          // Radix sets the available height after measuring the trigger.
          requestAnimationFrame(() => {
            if (item.isConnected && document.activeElement === item) {
              menu.scrollTop = item.offsetTop - (menu.clientHeight - item.offsetHeight) / 2
            }
          })
        }}>
        <DropdownMenuLabel>演示步骤 · 共 {count} 步</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={String(index)} onValueChange={value => move(Number(value))}>
          {frames.map((frame, i) => (
            <DropdownMenuRadioItem key={i} value={String(i)} textValue={(i+1)+' '+frame.title}
              ref={i === index ? currentStep : undefined}>
              <span className="step-number">{String(i+1).padStart(2,'0')}</span>
              <div><b>{frame.title}</b><p>{frame.text}</p></div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  </>
}
