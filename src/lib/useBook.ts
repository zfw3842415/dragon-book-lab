import {useCallback, useEffect, useState, useRef, useSyncExternalStore} from 'react'
import {toast} from 'sonner'
import {sections, getSection} from '@/course'
import {createRecordStore,entry,fields,membership,mergeImport,normalizeRecord,storeName,validAnswer,visit,type RecordBook} from './record'
export type {RecordBook} from './record'
export type Area='learn'|'labs'|'practice'|'library'
export type LocationState={area:Area; id:string; anchor:string; tabChange?:boolean}
const valid=new Set(sections.map(s=>s.id))
function parseRoute(last:string):LocationState{
  const [area,id,anchor]=location.hash.replace(/^#\/?/,'').split('/')
  return {area:['learn','labs','practice','library'].includes(area)?area as Area:'learn',id:valid.has(id)?id:last,anchor:anchor??''}
}
export function go(area:Area,id?:string,anchor?:string){
  const hash='#/'+area+(id?'/'+id:'')+(anchor?'/'+anchor:'')
  if(location.hash!==hash)location.hash=hash
  else window.dispatchEvent(new Event('hashchange'))
}
export function useBook(){
  const [record]=useState(()=>createRecordStore(()=>window.localStorage,write=>{
    // Modern browsers can serialize the entire read/modify/write across tabs.
    // File previews and restricted contexts may lack a lock manager.
    if(navigator.locks)return navigator.locks.request(storeName,write)
    write()
    return Promise.resolve()
  }))
  const {data,blocked}=useSyncExternalStore(record.subscribe,record.getSnapshot)
  const [route,setRoute]=useState(()=>parseRoute(data.last))
  // Inline tabs share the lesson URL without adding history entries or moving focus.
  const selectTab=(anchor:string)=>{
    if(route.area!=='learn'||route.anchor===anchor)return
    try{history.replaceState(history.state,'','#/learn/'+route.id+'/'+anchor)}
    catch{/* Restricted offline viewers can still switch tabs. */}
    setRoute({...route,anchor,tabChange:true})
  }
  const first=useRef(true)
  const [media,setMedia]=useState(()=>({dark:matchMedia('(prefers-color-scheme: dark)').matches,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches}))
  const dark=data.theme==='dark'||data.theme==='system'&&media.dark
  const reduced=data.reduced||media.reduced
  useEffect(()=>{
    const queries=[matchMedia('(prefers-color-scheme: dark)'),matchMedia('(prefers-reduced-motion: reduce)')]
    const sync=()=>setMedia({dark:queries[0].matches,reduced:queries[1].matches})
    queries.forEach(q=>q.addEventListener('change',sync))
    return ()=>queries.forEach(q=>q.removeEventListener('change',sync))
  },[])
  useEffect(()=>{
    const root=document.documentElement
    root.classList.toggle('dark',dark)
    root.classList.toggle('reduce',reduced)
    root.style.setProperty('--reading-scale',String(data.font))
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#11151d':'#ffffff')
  },[dark,reduced,data.font])
  useEffect(()=>{
    const onStorage=(event:StorageEvent)=>{
      if(event.key!==storeName&&event.key!==null)return
      // Re-read the authoritative record in case an older event was queued.
      // Neither a refresh nor a clear should write anything back.
      record.refresh()
    }
    const onHash=()=>{
      setRoute(parseRoute(record.getSnapshot().data.last))
      window.scrollTo({top:0,behavior:'instant'})
    }
    window.addEventListener('storage',onStorage)
    window.addEventListener('hashchange',onHash)
    window.addEventListener('pageshow',record.refresh)
    window.addEventListener('pagehide',record.flush)
    record.refresh()
    return ()=>{
      window.removeEventListener('storage',onStorage)
      window.removeEventListener('hashchange',onHash)
      window.removeEventListener('pageshow',record.refresh)
      window.removeEventListener('pagehide',record.flush)
    }
  },[record])
  useEffect(()=>{
    if(route.tabChange)return
    if(route.area==='learn')record.edit(visit(route.id),'visit:'+route.id)
    const title=route.area==='learn'?getSection(route.id).title:({labs:'交互实验室',practice:'练习',library:'学习记录'} as const)[route.area]
    document.title=title+' · 编译原理'
    if(!first.current) document.getElementById('main')?.focus({preventScroll:true})
    first.current=false
  },[route,record])
  const update=useCallback((patch:Partial<RecordBook>)=>{
    record.edit(fields(record.getSnapshot().data,patch))
  },[record])
  const bookmark=(id:string)=>{
    const was=data.saved.includes(id)
    const save=(present:boolean)=>record.edit(membership('saved',id,present),'saved:'+id)
    save(!was)
    toast(was?'已移除收藏':'已加入收藏',{description:id+'  '+getSection(id).title,action:{label:'撤销',onClick:()=>save(was)}})
  }
  const complete=(id:string)=>{
    const was=data.done.includes(id)
    record.edit(membership('done',id,!was),'done:'+id)
    toast.success(was?'本节已改为未完成':'已完成本节',{description:was?'可以随时回来继续学习。':getSection(id).title})
  }
  const note=(id:string,text:string)=>{
    record.edit(entry('notes',id,text.trim()),'notes:'+id)
    toast.success(text.trim()?'笔记已保存':'笔记已清空')
  }
  const mark=useCallback((id:string,index:number)=>{
    record.edit(entry('marks',id,index),'marks:'+id)
  },[record])
  const answer=(k:string,n:number)=>{
    if(n===-1||validAnswer(k,n))record.edit(entry('answers',k,n===-1?undefined:n),'answers:'+k)
  }
  const download=()=>{
    record.refresh()
    const current=record.getSnapshot().data
    const link=document.createElement('a')
    const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}))
    link.href=url; link.download='编译原理-学习记录-'+new Date().toISOString().slice(0,10)+'.json'
    link.click(); setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  const restore=async(file:File)=>{
    if(file.size>6e6)throw new Error('文件过大，请选择本书导出的学习记录。')
    const imported=normalizeRecord(JSON.parse(await file.text()))
    record.edit(current=>mergeImport(current,imported))
    toast.success('学习记录已合并',{description:'同一节已有的本地笔记和答题记录会保留。'})
  }
  return {data,route,selectTab,dark,reduced,blocked,update,bookmark,complete,note,mark,answer,download,restore}
}
export type Book=ReturnType<typeof useBook>
