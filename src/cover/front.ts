import {renderer} from './render'
import {highest} from './curve'

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const front=el('front'),area=el('fold-shape'),base=el<HTMLCanvasElement>('fold-shadow')
const stage=el<HTMLCanvasElement>('fold-metal'),range=el<HTMLInputElement>('fold-level')
const play=el('fold-play'),progress=el('fold-progress'),label=el('fold-label')
const read=el<HTMLAnchorElement>('cover-read'),wait=el('cover-wait'),modal=el<HTMLDialogElement>('fold-info')
const darkMedia=matchMedia('(prefers-color-scheme:dark)'),reduceMedia=matchMedia('(prefers-reduced-motion:reduce)')
const originAngle=-.21,originTilt=.51
let angle=originAngle,tilt=originTilt,order=7,dark=false,reduced=false
let start=false,auto=false,animation=0,drawFrame=0
let render:ReturnType<typeof renderer>|undefined
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x))
function schedule(){
  if(drawFrame||front.hidden||document.hidden)return
  drawFrame=requestAnimationFrame(()=>{
    drawFrame=0
    if(front.hidden||!area.clientWidth)return
    render??=renderer(base,stage)
    render(order,angle,tilt,dark)
  })
}
function update(number:number){
  order=clamp(number,0,highest)
  range.value=String(order)
  progress.style.width=order*10+'%'
  const n=Math.round(order)
  label.textContent=n+' 阶'
  range.setAttribute('aria-valuetext','第 '+n+' 阶，共 '+2**n+' 条线段')
  schedule()
}
function changePlay(value:boolean){
  auto=value
  play.setAttribute('aria-pressed',String(value))
  play.setAttribute('aria-label',value?'暂停龙曲线推导':'播放龙曲线推导')
}
function pause(){
  changePlay(false)
  cancelAnimationFrame(animation)
}
function glide(next:number,duration=450,then?:()=>void){
  cancelAnimationFrame(animation)
  const begin=performance.now(),from=order
  const tick=(now:number)=>{
    const t=clamp((now-begin)/duration,0,1)
    if(!reduced)update(from+(next-from)*t*t*(3-2*t))
    if(t<1)animation=requestAnimationFrame(tick)
    else{update(next);then?.()}
  }
  if(reduced&&!auto){update(next);return}
  animation=requestAnimationFrame(tick)
}
function iterate(){
  if(!auto)return
  if(order>=highest){pause();return}
  const n=Math.floor(order)+1
  glide(n,930,iterate)
}
range.addEventListener('input',()=>{pause();update(+range.value)})
range.addEventListener('change',()=>glide(Math.round(+range.value),180))
range.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(event.key))return
  event.preventDefault();pause()
  const n=event.key==='Home'?0:event.key==='End'?highest:Math.round(order)+(['ArrowLeft','ArrowDown'].includes(event.key)?-1:1)
  update(n)
})
play.addEventListener('click',()=>{
  if(auto){pause();glide(Math.round(order),150);return}
  if(order>=highest)update(0)
  changePlay(true)
  iterate()
})
let motion=0,velocity=0,pointed=0
function stopOrbit(){cancelAnimationFrame(motion);velocity=0}
function coast(){
  let stamp=performance.now()
  const frame=(now:number)=>{
    if(front.hidden||document.hidden||reduced)return
    const delta=clamp(now-stamp,0,46)
    stamp=now
    velocity*=Math.exp(-delta/142)
    angle+=velocity*delta
    schedule()
    if(Math.abs(velocity)>.00005)motion=requestAnimationFrame(frame)
  }
  motion=requestAnimationFrame(frame)
}
function resetView(){
  stopOrbit()
  if(reduced){angle=originAngle;tilt=originTilt;schedule();return}
  const offset=Math.atan2(Math.sin(angle-originAngle),Math.cos(angle-originAngle))
  const rise=tilt-originTilt
  const begin=performance.now()
  const frame=(now:number)=>{
    const t=clamp((now-begin)/490,0,1)
    const f=(1-t)**4*(1+4*t)
    angle=originAngle+offset*f
    tilt=originTilt+rise*f
    schedule()
    if(t<1)motion=requestAnimationFrame(frame)
  }
  motion=requestAnimationFrame(frame)
}
let drag:{x:number;y:number;angle:number;tilt:number;id:number}|undefined
area.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return
  stopOrbit();pointed=e.timeStamp
  area.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,angle,tilt}
})
area.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return
  const before=angle
  angle=drag.angle+(e.clientX-drag.x)*4/area.clientWidth
  const dx=clamp((angle-before)/Math.max(6,e.timeStamp-pointed),-.008,.008)
  velocity=dx*.7+velocity*.3;pointed=e.timeStamp
  tilt=clamp(drag.tilt+(e.clientY-drag.y)*2.7/area.clientHeight,-1.15,1.15)
  schedule()
})
area.addEventListener('pointerup',e=>{
  if(!reduced&&drag?.id===e.pointerId&&e.timeStamp-pointed<84&&Math.abs(velocity)>.00015)coast()
})
area.addEventListener('lostpointercapture',()=>{drag=undefined})
area.addEventListener('dblclick',resetView)
area.addEventListener('keydown',e=>{
  stopOrbit()
  if(e.key==='Enter'||e.key==='Home')resetView()
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight')angle+=e.key==='ArrowLeft'?-.15:.15
  else if(e.key==='ArrowUp'||e.key==='ArrowDown')tilt=clamp(tilt+(e.key==='ArrowUp'?-.12:.12),-1.15,1.15)
  else return
  e.preventDefault();schedule()
})
el('fold-explain').addEventListener('click',()=>{
  pause()
  const n=Math.round(order)
  update(n)
  let symbols='FX'
  for(let i=0;i<n;i++)symbols=symbols.replace(/[XY]/g,ch=>ch==='X'?'X+YF+':'−FX−Y')
  el('fold-count').textContent='第 '+n+' 阶 · '+(2**n).toLocaleString('zh-CN')+' 条线段'
  el('fold-symbols').textContent=symbols.length>74?symbols.slice(0,74)+'…':symbols
  modal.showModal()
})
modal.addEventListener('click',event=>{
  if(event.target!==modal)return
  const b=modal.getBoundingClientRect()
  if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)modal.close()
})
el('fold-learn').addEventListener('click',()=>modal.close())
front.querySelector('[data-directory]')!.addEventListener('click',()=>{
  el('cover-course').focus({preventScroll:true})
  el('cover-directory').scrollIntoView({block:'start',behavior:reduced?'instant':'smooth'})
})
function prefs(){
  let data:{last?:string;theme?:string;reduced?:boolean;recent?:string[];done?:string[]}={}
  try{data=JSON.parse(localStorage.getItem('dragon-study-v1')||'{}')??{}}catch{/* no storage */}
  dark=data.theme==='dark'||data.theme!=='light'&&darkMedia.matches
  reduced=!!data.reduced||reduceMedia.matches
  front.classList.toggle('front-night',dark)
  front.classList.toggle('front-static',reduced)
  const last=typeof data.last==='string'&&/^(?:[AB]|\d{1,2})\.\d{1,2}$/.test(data.last)?data.last:'1.1'
  const topic=front.querySelector<HTMLAnchorElement>('.cover-chapters a[href="#/learn/'+last+'"]')
  const seen=topic&&(last!=='1.1'||Number(data.done?.length)>0||Number(data.recent?.length)>1)
  read.href=seen?topic.href:'#/learn/1.1'
  read.querySelector('span')!.textContent=seen?'继续学习':'开始学习'
  el('cover-last').textContent=seen?'上次学到 '+(topic.textContent??'').trim().replace(/\s+/g,' '):''
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#0c0d10':'#ffffff')
  schedule()
}
function onNav(){
  const isHome=!location.hash||location.hash==='#/'||location.hash==='#/home'
  const ready=document.documentElement.hasAttribute('data-app-ready')
  front.hidden=ready&&!isHome
  if(front.hidden){
    pause();stopOrbit();wait.hidden=true
    if(modal.open)modal.close()
    return
  }
  wait.hidden=isHome
  const failed=document.documentElement.hasAttribute('data-course-failed')
  el('cover-retry').hidden=!failed
  if(isHome){
    document.title='编译原理 · 交互课程'
    if(!front.hidden&&ready&&location.hash==='#/home')window.scrollTo(0,0)
  }else{
    const [,where,id]=location.hash.split('/')
    const section=where==='learn'?id:undefined
    const name=where==='labs'?'实验室':where==='practice'?'练习':where==='library'?'我的学习':section&&/^([AB]|\d+)\.\d+$/.test(section)?'第 '+section+' 节':'课程'
    wait.querySelector('span')!.textContent=failed?'课程资源加载失败，请检查网络。':'正在打开'+name+'…'
  }
  prefs()
  if(!start){
    start=true
    if(!reduced){
      update(5)
      changePlay(true)
      glide(6,790,()=>glide(7,970,()=>changePlay(false)))
    }else update(7)
  }
}
if(document.querySelector('meta[name="course-edition"]'))el('cover-download').hidden=true
wait.querySelector('button')!.addEventListener('click',()=>{location.hash='#/home'})
el('cover-retry').addEventListener('click',()=>location.reload())
window.addEventListener('course-load-error',onNav)
window.addEventListener('hashchange',onNav)
window.addEventListener('course-ready',onNav)
window.addEventListener('storage',e=>{if(!front.hidden&&e.key==='dragon-study-v1')prefs()})
darkMedia.addEventListener('change',()=>{if(!front.hidden)prefs()})
reduceMedia.addEventListener('change',()=>{if(!front.hidden){prefs();if(reduced){pause();update(Math.round(order))}}})
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();stopOrbit();update(Math.round(order))}else schedule()})
base.addEventListener('repaint',schedule)
new ResizeObserver(schedule).observe(area)
onNav()
