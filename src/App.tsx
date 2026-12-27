import {ProjectFooter} from './components/Credits'
import { lazy, Suspense, useEffect, useState, Component, type ReactNode } from 'react'
import { MotionConfig } from 'motion/react'
import { Toaster } from 'sonner'
import { LoaderCircle } from 'lucide-react'
import { TooltipProvider } from './components/ui/tooltip'
import { Button } from './components/ui/button'
import { Header, SearchBox, Sidebar } from './components/Navigation'
import { Lesson, NotePad } from './components/Lesson'
import { Labs, Library, Practice, Settings } from './components/Study'
import { Pane } from './components/Common'
import Workbench from './components/Workbench'
import { getSection } from './course'
import { useBook } from './lib/useBook'
import { cn } from './lib/utils'
const Reader=lazy(()=>import('./components/Reader'))
class Boundary extends Component<{children:ReactNode},{error?:string}>{
  state:{error?:string}={}
  static getDerivedStateFromError(e:Error){return {error:e.message}}
  render(){
    return this.state.error?<section className="problem"><h2>这个演示暂时无法加载</h2><p>{this.state.error}</p><Button onClick={()=>this.setState({error:undefined})}>重试</Button><Button variant="outline" onClick={()=>{location.hash='#/learn/1.1';location.reload()}}>返回第一节</Button></section>:this.props.children
  }
}
export default function App(){
  const book=useBook()
  const [collapsed,collapse]=useState(false)
  const [overlay,setOverlay]=useState<'menu'|'search'|'note'|'settings'|null>(null)
  const [page,open]=useState(0)
  const section=getSection(book.route.id)
  const area=book.route.area
  const toggle=()=>{
    if(matchMedia('(max-width: 950px)').matches)setOverlay(overlay==='menu'?null:'menu')
    else collapse(!collapsed)
  }
  useEffect(()=>{
    const listen=(e:KeyboardEvent)=>{
      if(e.isComposing || e.defaultPrevented)return
      if(document.querySelector('[data-slot="select-content"], [data-slot="dropdown-menu-content"]'))return
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault()
        if(overlay==='search'||!document.querySelector('[role="dialog"]'))setOverlay(overlay==='search'?null:'search')
      }
    }
    window.addEventListener('keydown',listen)
    return ()=>window.removeEventListener('keydown',listen)
  },[overlay])
  useEffect(()=>{setOverlay(null);open(0)},[book.route])
  const close=()=>setOverlay(null)
  return <TooltipProvider delayDuration={470}>
    <MotionConfig reducedMotion={book.reduced?'always':'user'}>
      <div className={cn('app',collapsed&&'collapsed')}>
        <a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus()}}>跳到正文</a>
        <Header book={book} toggle={toggle} collapsed={collapsed} search={()=>setOverlay('search')} settings={()=>setOverlay('settings')}/>
        {!collapsed&&<aside className="sidebar"><Sidebar book={book} hide={toggle} closeMobile={close}/></aside>}
        <main id="main" tabIndex={-1}>
          <Boundary key={area+section.id+(area==='learn'?'':book.route.anchor)}>
          {area==='learn'&&<Lesson key={section.id} section={section} book={book} open={open} note={()=>setOverlay('note')}/>}
          {area==='labs'&&<Labs book={book} compiler={<Workbench book={book}/>}/>}
          {area==='practice'&&<Practice book={book}/>}
          {area==='library'&&<Library book={book}/>}
          </Boundary>
          <ProjectFooter/>
        </main>
      </div>
      {overlay==='menu'&&<Pane open title="课程目录" className="menu-drawer" close={close} hideHeading><Sidebar book={book} hide={close} closeMobile={close}/></Pane>}
      {overlay==='search'&&<SearchBox book={book} close={close}/>}
      {overlay==='settings'&&<Settings book={book} close={close} open={open}/>}
      {overlay==='note'&&<NotePad book={book} section={section} close={close}/>}
      {page>0&&<Boundary><Suspense fallback={<Pane open title="正在载入原书" close={()=>open(0)}><LoaderCircle className="spin"/></Pane>}><Reader initial={page} close={()=>open(0)}/></Suspense></Boundary>}
      <Toaster theme={book.dark?'dark':'light'} position="bottom-center" visibleToasts={2} closeButton duration={2700} toastOptions={{className:'learning-toast'}}/>
    </MotionConfig>
  </TooltipProvider>
}
