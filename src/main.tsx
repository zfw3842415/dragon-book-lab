import {ReadingMusic} from './components/ReadingMusic'
import {CourseSwitcher, shelfUrl} from './components/CourseSwitcher'
import {createRoot} from 'react-dom/client'
import './index.css'
import './styles/course-switcher.css'
import './styles/choices.css'
import './styles/diagrams.css'
import './styles/reader.css'
import './styles/responsive.css'
import App from './App'
import './styles/studio.css'
import './styles/lesson-controls.css'
import './styles/reading-music.css'
const host=document.getElementById('root')!
const style=document.querySelector<HTMLLinkElement>('[data-course-style]')
let root:ReturnType<typeof createRoot>|undefined
function activate(){
  const home=(!location.hash||location.hash==='#/'||location.hash==='#/home')&&!!document.getElementById('front')
  if(home){root?.unmount();root=undefined}
  else if(!root){
    window.scrollTo({top:0,behavior:'instant'})
    root=createRoot(host)
    root.render(<App/>)
  }
}
function ready(){
  if(document.documentElement.hasAttribute('data-course-failed'))return
  if(style)style.media='all'
  document.documentElement.setAttribute('data-app-ready','')
  const shelf=document.querySelector<HTMLAnchorElement>('#front .cs-shelf')
  if(shelf)shelf.href=shelfUrl()
  const launcher=document.getElementById('cs-launcher')
  if(launcher)createRoot(launcher).render(<><ReadingMusic/><CourseSwitcher cover current="dragon-book-lab"/></>)
  window.addEventListener('hashchange',activate)
  window.dispatchEvent(new Event('course-ready'))
  activate()
}
if(style&&!style.sheet){
  style.addEventListener('load',ready,{once:true})
  style.addEventListener('error',ready,{once:true})
}else ready()
