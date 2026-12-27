import {useEffect,useMemo,useState,useCallback} from 'react'
import {AnimatePresence,motion} from 'motion/react'
import {toast} from 'sonner'
import {BadgeCheck,ChevronLeft,ChevronRight,Eye,Lightbulb,Pause,Play,RefreshCcw} from 'lucide-react'
import {type Book} from '@/lib/useBook'
import {shuffledOrder} from '@/lib/order'
import {defaults,registry} from '@/lab'
import {type Inquiry} from '@/course/inquiry'
import {Stage} from '@/visuals/Stage'
import {Button} from './ui/button'
import {Pane,Tool} from './Common'
import {cn} from '@/lib/utils'
import '@/styles/challenge.css'

export function Challenge({id,task,book,close}:{id:string;task:Inquiry;book:Book;close:()=>void}){
  const {start,end,options,why,watch}=task
  const reduced=book.reduced
  const speed=book.data.speed
  const [answer,pick]=useState<number>()
  const [time,setTime]=useState({index:start,previous:start})
  const [playing,play]=useState(false)
  const [viewed,review]=useState(false)
  const [take,retake]=useState(0)
  const {index,previous}=time
  const {frames,values,order}=useMemo(()=>{
    const demo=registry[id],values={...defaults(demo),...task.params}
    return {frames:demo.build(values),values,order:shuffledOrder(options.length,task.task+id)}
  },[id,task,options.length])
  const stop=useCallback(()=>play(false),[])
  const go=(n:number)=>{
    const next=Math.min(end,Math.max(start,n))
    setTime(({index})=>({index:next,previous:index}))
    if(next===end){play(false);review(true)}
  }
  const reset=()=>{
    play(false);setTime({index:start,previous:start});review(false);retake(n=>n+1)
  }
  const check=(choice:number)=>{
    pick(choice);reset()
    if(start!==end)play(true);else review(true)
  }
  useEffect(()=>{
    if(!playing)return
    const hide=()=>{if(document.hidden)stop()}
    document.addEventListener('visibilitychange',hide)
    const timer=setTimeout(()=>go(index+1),Math.max(450,(index===start?1100:1760)/speed))
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',hide)}
  },[playing,index,speed,end,start,stop])
  const done=viewed&&index===end
  const frame=frames[index]
  const controls=answer!==undefined
  // Keeping the diagrams live makes their labels, data views and internal scroll areas accessible.
  // Only the problem inputs and the reveal boundary are fixed during a prediction.
  const locked=()=>toast('这道题使用固定输入。返回演示后可修改参数。',{id:'challenge-input'})
  const seek=(n:number)=>{
    if(n===index)return
    if(!controls){toast('先选择答案，再沿时间轴验证。',{id:'challenge-jump'});return}
    stop()
    if(n<start||n>end){toast('预测只回放相关步骤。返回演示可查看完整过程。',{id:'challenge-jump'});return}
    go(n)
  }
  return <Pane open title="预测挑战" description={'第 '+id+' 节，先作出判断，再观察动画验证。'} className="challenge" close={close} hideHeading>
    <div className="inquiry-lead">
      <span><Lightbulb size={16}/>预测挑战 <b>·</b> {id}</span>
      <h2>{task.task}</h2>
    </div>
    <div className={cn('stage inquiry-stage',id==='1.1'&&'studio-stage dark')}>
      <div className={cn('stage-body','view-'+frame.fig.kind)} key={take}>
        <Stage id={id} frames={frames} fig={frame.fig} values={values} index={index} previous={previous} playing={playing} speed={speed} reduced={reduced} pause={stop} change={locked} jump={seek}/>
      </div>
      <div className="inquiry-narrator">
        <div><Eye size={16}/><span role="status">{controls?frame.title:watch}</span></div>
        {controls&&start!==end&&<div className="micro-transport">
          <Tool label="回看上一步" disabled={index===start} onClick={()=>{stop();go(index-1)}}><ChevronLeft/></Tool>
          <Tool label={playing?'暂停验证':done?'重播验证':'继续验证'} onClick={()=>{if(done){check(answer);return}play(!playing)}}>{playing?<Pause fill="currentColor"/>:done?<RefreshCcw/>:<Play fill="currentColor"/>}</Tool>
          <Tool label="查看下一步" disabled={index===end} onClick={()=>{stop();go(index+1)}}><ChevronRight/></Tool>
          <small>{index-start+1} / {end-start+1}</small>
        </div>}
      </div>
    </div>
    <div className="inquiry-responses">
      <div className="inquiry-options">
        {order.map((k,i)=><button key={k} type="button" className={cn(controls&&k===answer&&'chosen',viewed&&k===0&&'yes',viewed&&k===answer&&k!==0&&'no')} aria-pressed={controls&&k===answer} onClick={()=>check(k)} disabled={controls}>
          <span>{String.fromCharCode(65+i)}</span><b>{options[k]}</b>
        </button>)}
      </div>
      <AnimatePresence initial={false}>
        {viewed?<motion.div key="why" role="status" className="inquiry-result" initial={{opacity:.2,y:reduced?0:10}} animate={{opacity:1,y:0}} transition={{duration:reduced?0:.33}}>
          <div className={answer===0?'positive':''}><BadgeCheck size={18}/>{answer===0?'预测正确':'再看一遍结果'}</div>
          <p>{why}</p>
          <div className="inquiry-actions"><Button variant="ghost" onClick={()=>{reset();pick(undefined)}}>重新预测</Button><Button variant="outline" onClick={()=>check(answer!)}>重看动画</Button><Button onClick={close}>返回演示</Button></div>
        </motion.div>:<p className="inquiry-help" key="hint">{controls?watch:'选择一个答案，动画会从这里开始播放。'}</p>}
      </AnimatePresence>
    </div>
  </Pane>
}
