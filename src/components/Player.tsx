import { Choice, SpeedChoice } from '@/components/Choice'
import { useCallback,useEffect,useId,useMemo,useRef,useState,type FormEvent,type TouchEvent } from 'react'
import { ChevronLeft,ChevronRight,Maximize,Minimize,Pause,Play,RotateCcw,SlidersHorizontal,TriangleAlert, Sun, Moon, Lightbulb } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from '@/components/ui/carousel'
import { Dialog,DialogContent,DialogDescription,DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { defaults,registry,type Demo,type Frame,type Values } from '@/lab'
import type { Book } from '@/lib/useBook'
import type {Section} from '@/course'
import {Stage} from '@/visuals/Stage'
import {Timeline} from './Timeline'
import {Challenge} from './Challenge'
import {inquiries} from '@/course/inquiry'
import {motion} from 'motion/react'
import {Pane,Tool} from './Common'
import { toast } from 'sonner'

// Keep the edited draft intact. Frames, captions and controls share one committed value.
function prepare(demo:Demo,draft:Values={}){
  const values={...defaults(demo),...draft}
  for(const c of demo.controls??[]){
    const v=values[c.key]
    if(c.kind==='number'){
      const n=Number(v)
      if(!v?.trim()||!Number.isInteger(n)||n<(c.min??-Infinity)||n>(c.max??Infinity)) throw new Error(c.label+'应为 '+c.min+' 到 '+c.max+' 之间的整数。')
      values[c.key]=String(n)
    }
    if(c.values&&!c.values.includes(v)) throw new Error('请为“'+c.label+'”选择一个可用值。')
  }
  const frames=demo.build(values)
  if(!frames.length)throw new Error('没有生成有效的步骤，请更换输入。')
  return {values,frames}
}
function Params({demo,values,close,submit,notice}:{demo:Demo;values:Values;close:()=>void;submit:(v:Values)=>void;notice?:string}){
  const [draft,setDraft]=useState(values)
  const [error,setError]=useState(notice??'')
  const commit=(e:FormEvent)=>{
    e.preventDefault()
    try{
      submit(draft);close()
      toast.success('已按新输入重新计算')
    }catch(e){setError((e as Error).message)}
  }
  return <Pane open title="调整输入" description={demo.how||demo.title} close={close} className="params-dialog">
    <form onSubmit={commit}>
      <div className="form-scroll">
        {!!demo.presets?.length&&<div className="preset-row">{demo.presets.map((p,i)=><Button type="button" variant="secondary" key={i} onClick={()=>{setDraft({...defaults(demo),...p.params});setError('')}}>{p.label}</Button>)}</div>}
        {demo.controls?.map(c=>{
          const id='arg-'+c.key
          const onChange=(v:string)=>{setDraft({...draft,[c.key]:v});setError('')}
          const value=draft[c.key]??''
          return <div key={c.key} className="control-field"><label htmlFor={id}>{c.label}</label>
            {c.values?<div className="select-wrap"><Choice id={id} label={c.label} value={value} options={c.values} onChange={onChange}/></div>:
              c.kind==='code'?<textarea id={id} spellCheck={false} rows={Math.min(10,Math.max(5,value.split('\n').length+1))} maxLength={c.maxLength??4500} value={value} onChange={e=>onChange(e.target.value)}/>:
              <input id={id} spellCheck={false} type={c.kind==='number'?'number':'text'} min={c.min} max={c.max} maxLength={c.maxLength??180} value={value} onChange={e=>onChange(e.target.value)} />}
            {c.hint?<small>{c.hint}</small>:c.kind==='number'&&<small>可输入 {c.min} 至 {c.max} 之间的整数</small>}
          </div>
        })}
        {error&&<div className="error-line" role="alert"><TriangleAlert size={17}/><span>{error}</span></div>}
      </div>
      <div className="form-actions">
        <Button type="button" variant="ghost" onClick={()=>{setDraft(defaults(demo));setError('')}}><RotateCcw/>恢复示例</Button>
        <Button type="submit"><Play fill="currentColor"/>运行演示</Button>
      </div>
    </form>
  </Pane>
}

function Guide({frames,i,set,reduced,challenge}:{frames:Frame[];i:number;set:(n:number)=>void;reduced:boolean;challenge?:(()=>void)}){
  const [api,setApi]=useState<CarouselApi>()
  const start=useRef(i)
  const latest=useRef({i,set}); latest.current={i,set}
  useEffect(()=>{
    if(!api)return
    const onSelect=()=>{
      const n=api.selectedScrollSnap()
      if(latest.current.i!==n)latest.current.set(n)
    }
    api.on('select',onSelect)
    return ()=>{api.off('select',onSelect)}
  },[api])
  useEffect(()=>{if(api&&api.selectedScrollSnap()!==i)api.scrollTo(i,reduced)},[api,i,reduced])
  return <Carousel opts={{startIndex:start.current,align:'start',duration:reduced?0:23,watchResize:true,watchFocus:false,skipSnaps:false}} setApi={setApi} className="step-guide" aria-label="分步讲解">
    <CarouselContent className="ml-0">{frames.map((f,j)=><CarouselItem key={j} className="relative pl-0" aria-hidden={j!==i}>
      <div className="guide-content">
        <div className="step-index">{String(j+1).padStart(2,'0')}</div>
        <div><h2>{f.title}</h2><p>{f.text}</p></div>
      </div>
      {challenge&&j===i&&<button type="button" onClick={challenge} className="ask-experiment"><Lightbulb size={16}/>预测挑战</button>}
    </CarouselItem>)}</CarouselContent>
  </Carousel>
}
type Swipe={id:number;x:number;y:number;step:number}

export function Player({section,book,resetOnMount=false}:{section:Section;book:Book;resetOnMount?:boolean}){
  const demo=registry[section.id]
  if(!demo)return null
  return <Runner demo={demo} book={book} section={section} resetOnMount={resetOnMount} key={section.id}/>
}
function Runner({demo,book,section,resetOnMount}:{demo:Demo;book:Book;section:Section;resetOnMount:boolean}){
  const [{values,frames},setPrepared]=useState(()=>prepare(demo))
  const [editing,setEditing]=useState<null|{draft:Values;notice?:string}>(null)
  const [expanded,setExpanded]=useState(false)
  const [challenge,ask]=useState(false)
  const task=inquiries[section.id]
  const [playing,setPlaying]=useState(false)
  const [swipe,setSwipe]=useState<Swipe|null>(null)
  const [version,run]=useState(0)
  const [location,setLocation]=useState(()=>{
    const index=resetOnMount?0:Math.min(book.data.marks[section.id]??0,frames.length-1)
    return {index,previous:index}
  })
  const seek=useCallback((index:number,fresh=false)=>setLocation(s=>!fresh&&s.index===index?s:{index,previous:fresh?index:s.index}),[])
  const {index,previous}=location
  const [studio,setStudio]=useState(true)
  const unique=useId()
  const stop=useCallback(()=>{setPlaying(false);setSwipe(null)},[])
  const timerState=useRef({frames,step:-1,version:-1,spent:0})
  const dial=useRef<SVGCircleElement>(null)
  const fullscreenButton=useRef<HTMLButtonElement>(null)
  const hero=section.id==='1.1'
  const i=Math.min(frames.length-1,index)
  const count=frames.length, last=i===count-1, frame=frames[i]
  const speed=book.data.speed
  const sight=useRef<HTMLDivElement>(null)
  const defaultsOnly=useMemo(()=>JSON.stringify(values)===JSON.stringify(defaults(demo)),[demo,values])
  useEffect(()=>{if(!resetOnMount&&defaultsOnly)book.mark(section.id,i)},[i,section.id,book.mark,defaultsOnly,resetOnMount])
  const move=useCallback((n:number)=>{stop();seek(Math.max(0,Math.min(n,count-1)))},[count,seek,stop])
  const restart=useCallback(()=>{stop();seek(0,true);run(v=>v+1)},[stop,seek])
  const toggle=()=>{setSwipe(null);if(last){seek(0,true);run(v=>v+1)}setPlaying(!playing)}
  const expand=(open:boolean)=>{setSwipe(null);setExpanded(open)}
  const commit=useCallback((draft:Values,live=false)=>{
    const next=prepare(demo,draft)
    setPrepared(next)
    if(!live){restart();return}
    stop()
    // A shorter run must not resurrect an old step when the input grows again.
    const end=next.frames.length-1
    setLocation(s=>s.index<=end&&s.previous<=end?s:{
      index:Math.min(s.index,end),previous:Math.min(s.previous,end)
    })
  },[demo,stop,restart])
  const change=useCallback((draft:Values,live=false)=>{
    try{commit(draft,live)}
    catch(e){stop();setEditing({draft,notice:(e as Error).message})}
  },[commit,stop])
  const tune=useCallback((patch:Values)=>change({...values,...patch},true),[change,values])
  const duration=Math.max(2550,Math.min(7400,frame.text.length*67+1280))
  useEffect(()=>{
    const timer=timerState.current
    if(timer.frames!==frames||timer.step!==i||timer.version!==version){
      timer.frames=frames;timer.step=i;timer.version=version;timer.spent=0
    }
    // Use lesson time for both the timer and the button arc. Changing speed,
    // pausing a swipe or moving to the full-screen portal keeps the same offset.
    const arc=dial.current
    const offset=Math.max(0,1-timer.spent/duration)
    if(arc)arc.style.strokeDashoffset=String(last||book.reduced?1:offset)
    if(!playing||swipe)return
    if(last||document.hidden){stop();return}
    const began=performance.now()
    const remaining=Math.max(35,(duration-timer.spent)/speed)
    const sweep=!book.reduced&&arc?.animate?.(
      [{strokeDashoffset:String(offset)},{strokeDashoffset:'0'}],
      {duration:remaining,easing:'linear',fill:'forwards'}
    )
    const tick=setTimeout(()=>document.hidden?stop():seek(i+1),remaining)
    return ()=>{
      clearTimeout(tick)
      if(sweep)sweep.cancel()
      timer.spent=Math.min(duration,timer.spent+(performance.now()-began)*speed)
    }
  },[frames,i,version,playing,swipe,last,speed,duration,seek,stop,expanded,book.reduced])
  useEffect(()=>{
    if(!playing)return
    const check=()=>{
      if(document.querySelector('[role="dialog"]:not(.full-dialog)'))stop()
    }
    const modal=new MutationObserver(check)
    modal.observe(document.body,{childList:true})
    const onVisibility=()=>{if(document.hidden)stop()}
    document.addEventListener('visibilitychange',onVisibility)
    return ()=>{modal.disconnect();document.removeEventListener('visibilitychange',onVisibility)}
  },[playing,stop])
  useEffect(()=>{
    const handle=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||editing||document.hidden)return
      const target=e.target instanceof Element?e.target:null
      if(target?.closest('input,textarea,select,pre[tabindex],[contenteditable],[role="slider"],[role="tab"],[role="combobox"],[role="menu"],[role="listbox"]'))return
      if(document.querySelector('[role="dialog"]:not(.full-dialog)'))return
      const space=e.code==='Space'||e.key===' '
      if(target?.closest('button,a,[role="button"]')&&(space||(!expanded&&!sight.current?.contains(target))))return
      const r=sight.current?.getBoundingClientRect()
      if(!expanded&&r&&(r.bottom<130||r.top>innerHeight*.8))return
      if(e.key==='ArrowLeft'){e.preventDefault();move(i-1)}
      else if(e.key==='ArrowRight'){e.preventDefault();move(i+1)}
      else if(space){e.preventDefault();if(!e.repeat)toggle()}
      else if(e.key.toLowerCase()==='r'){e.preventDefault();if(!e.repeat)restart()}
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  })
  // Suspend just the step clock until the gesture resolves. Taps, scrolling and
  // cancelled swipes resume with the remaining time, without restarting a frame.
  const beginSwipe=(e:TouchEvent<HTMLDivElement>)=>{
    setSwipe(null)
    if(e.defaultPrevented||e.touches.length!==1||!(e.target instanceof Element))return
    if(e.target.closest('[data-pan],[role="listbox"],[role="menu"],button,input,select,textarea,a,[contenteditable="true"],[role="button"],[role="slider"]'))return
    const pan=e.target.closest('.graph-scroll,.scene-table,.matrix-layout,.flow-items')
    if(pan&&pan.scrollWidth>pan.clientWidth+5)return
    const t=e.touches[0]
    setSwipe({id:t.identifier,x:t.clientX,y:t.clientY,step:i})
  }
  const trackSwipe=(e:TouchEvent<HTMLDivElement>)=>{
    if(!swipe)return
    const t=e.touches[0]
    if(e.touches.length!==1||t.identifier!==swipe.id||Math.abs(t.clientY-swipe.y)>Math.max(12,Math.abs(t.clientX-swipe.x)))setSwipe(null)
  }
  const endSwipe=(e:TouchEvent<HTMLDivElement>)=>{
    if(!swipe)return
    setSwipe(null)
    const t=e.changedTouches[0]
    if(e.defaultPrevented||e.touches.length||!t||t.identifier!==swipe.id)return
    const dx=t.clientX-swipe.x
    if(Math.abs(dx)>50&&Math.abs(dx)>1.5*Math.abs(t.clientY-swipe.y))move(swipe.step+(dx<0?1:-1))
  }
  const choose=demo.controls?.find(c=>c.values&&c.values.length>1&&c.values.length<=4&&c.values.join('').length<=30)
  const other=demo.controls?.some(c=>c.key!==choose?.key)||demo.presets?.length
  const fields=demo.controls?.filter(c=>c.key!==choose?.key).slice(0,2).map(c=>c.label+'  '+values[c.key]?.trim().replace(/\s+/g,' '))??[]
  const separator='   ·   '
  const preview=fields.join(separator)
  const pairedInputs=['9.8','11.4','11.6','11.9'].includes(section.id)&&fields.length===2
  const player=<div className={cn('player',expanded&&'fullscreen-player','player-'+frame.fig.kind,playing&&'is-playing',hero&&'player-hero')} data-section={section.id} aria-label={demo.title} role="region">
    <div className={cn('stage',hero&&studio&&'dark studio-stage',hero&&!studio&&book.dark&&'studio-day')} aria-label="互动图解">
      <div className="stage-toolbar">
        {choose?<div className="segment" role="group" aria-label={choose.label}>
          {choose.values!.map(v=><button key={v} type="button" className={cn(values[choose.key]===v&&'chosen')} aria-pressed={values[choose.key]===v} onClick={()=>{if(values[choose.key]!==v)change({...values,[choose.key]:v})}}>{values[choose.key]===v&&<motion.i layoutId={unique+'-focus'} className="switch-lens" transition={book.reduced?{duration:0}:{type:'spring',stiffness:455,damping:35,mass:.86}}/>}<span>{v}</span></button>)}
        </div>:preview?<button type="button" className="diagram-name diagram-input" onClick={()=>{stop();setEditing({draft:values})}} title={'编辑输入 · '+preview}>
          {preview.length>80?preview.slice(0,76).trimEnd()+'…':pairedInputs?<>
            <span className="input-pair">{fields[0]}</span>
            <span className="input-divider">{separator}</span>
            <span className="input-pair">{fields[1]}</span>
          </>:preview}
        </button>:<div className="diagram-name">{demo.title}</div>}
        <div className="stage-tools">
          {hero&&<Tool className="scene-light" label={studio?'切换到浅色面板':'切换到深色面板'} onClick={()=>setStudio(x=>!x)}>{studio?<Sun/>:<Moon/>}</Tool>}
          {!!other&&<Button type="button" variant="ghost" aria-label="调整输入" className="tweak" onClick={()=>{stop();setEditing({draft:values})}}><SlidersHorizontal/><span>调整输入</span></Button>}
          <Tool ref={fullscreenButton} label={expanded?'退出全屏':'全屏演示'} onClick={()=>expand(!expanded)}>{expanded?<Minimize/>:<Maximize/>}</Tool>
        </div>
      </div>
      <div className={'stage-body view-'+frame.fig.kind} key={version}
        onTouchStart={beginSwipe} onTouchMove={trackSwipe} onTouchEnd={endSwipe} onTouchCancel={()=>setSwipe(null)}>
        <Stage id={section.id} fig={frame.fig} frames={frames} values={values} index={i} previous={previous} playing={playing} speed={speed} reduced={book.reduced} jump={move} change={change} pause={stop} tune={tune}/>
      </div>
      <div className="player-controls">
        <div className="transport">
          <Tool label="上一步" tip="上一步  ←" disabled={!i} onClick={()=>move(i-1)}><ChevronLeft/></Tool>
          <Tool label={playing?'暂停演示':last?'重新播放':'播放演示'} tip={playing?'暂停  Space':last?'重新播放  Space':'播放  Space'} className="play" onClick={toggle}>
            <svg className="step-dial" aria-hidden="true" viewBox="0 0 44 44">
              <circle ref={dial} cx="22" cy="22" r="18.5" pathLength="1" strokeDasharray="1" strokeDashoffset="1"/>
            </svg>
            {playing?<Pause fill="currentColor"/>:last?<RotateCcw/>:<Play className="play-icon" fill="currentColor"/>}
          </Tool>
          <Tool label="下一步" tip="下一步  →" disabled={last} onClick={()=>move(i+1)}><ChevronRight/></Tool>
        </div>
        <Timeline frames={frames} index={i} move={move} stop={stop} reduced={book.reduced}/>
        <div className="speed">
          <SpeedChoice label="播放速度" speed={speed} speeds={[0.5, 1, 1.5, 2, 3]}
            change={value => book.update({speed: value})}/>
        </div>
        <Tool label="从头开始" tip="从头开始  R" className="restart" onClick={restart}><RotateCcw/></Tool>
      </div>
    </div>
    <Guide frames={frames} i={i} set={move} reduced={book.reduced} key={version+'-'+count} challenge={task?()=>{stop();ask(true)}:undefined}/>
    <span role="status" className="sr-only">第 {i+1} 步，共 {count} 步。{frame.title}。{frame.text}</span>
  </div>
  return <div className="player-wrap" ref={sight}>
    {expanded?<Dialog open onOpenChange={expand}>
      <DialogContent className="full-dialog" showCloseButton={false}
        onOpenAutoFocus={e=>{e.preventDefault();(e.target as HTMLElement).focus({preventScroll:true})}}
        onCloseAutoFocus={e=>{e.preventDefault();fullscreenButton.current?.focus({preventScroll:true})}}>
        <DialogTitle className="sr-only">{demo.title}</DialogTitle>
        <DialogDescription className="sr-only">按 Esc 退出全屏</DialogDescription>
        {player}
      </DialogContent>
    </Dialog>:player}
    {challenge&&task&&<Challenge book={book} task={task} id={section.id} close={()=>ask(false)}/>}
    {editing&&<Params demo={demo} values={editing.draft} submit={commit} close={()=>setEditing(null)} notice={editing.notice}/>}
  </div>
}
