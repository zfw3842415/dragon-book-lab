import {useCallback, useLayoutEffect, useRef, useState} from 'react'

type View = 'labs' | 'practice' | 'library'
type Fields = Record<string,string | boolean | number | string[]>
const slot = 'dragonStudyListV1'

function read<T extends Fields>(view:View, initial:T) {
  const hash=typeof window==='undefined' ? '' : window.location.hash
  try {
    const entry=window.history.state?.[slot]
    const fields=entry?.fields
    if (entry?.hash===hash && entry.view===view && fields && Number.isFinite(entry.top) &&
      Object.entries(initial).every(([key,value])=>{
        const field=fields[key]
        if (Array.isArray(value)) return Array.isArray(field) && field.every(x=>typeof x==='string')
        if (typeof value==='number') return Number.isSafeInteger(field) && field>=0
        return typeof field===typeof value
      })) {
      return {hash,fields:fields as T,top:Math.max(0,entry.top as number)}
    }
  } catch { /* History can be unavailable in embedded documents. */ }
  return {hash,fields:initial,top:0}
}

// Each visit to a list owns its filters. Two visits to the same hash must
// restore independently, even when the course's "last section" has changed.
export function useListHistory<T extends Fields>(view:View, initial:T, enabled=true) {
  const [entry]=useState(()=>read(view,initial))
  const [fields,setFields]=useState<T>(entry.fields)
  const latest=useRef(fields)
  const written=useRef({fields,top:entry.top})
  const patch=useCallback((change:Partial<T>|((prev:T)=>Partial<T>))=>{
    setFields(prev=>{
      const next=typeof change==='function'?change(prev):change
      return Object.keys(next).some(k=>prev[k]!==next[k]) ? {...prev,...next} : prev
    })
  },[])

  const save=useCallback(()=>{
    // A pending scroll event can fire after the router has already moved.
    if (!enabled || window.location.hash!==entry.hash) return
    const top=Math.max(0,window.scrollY), fields=latest.current
    if (written.current.top===top && written.current.fields===fields) return
    try {
      const state={...window.history.state,[slot]:{view,hash:entry.hash,fields,top}}
      window.history.replaceState(state,'')
      written.current={fields,top}
    } catch { /* Browsers may limit replaceState frequency. Keep live UI state. */ }
  },[enabled,entry,view])

  useLayoutEffect(()=>{
    latest.current=fields
    if (fields!==entry.fields) save()
  },[fields,entry,save])

  useLayoutEffect(()=>{
    if (!enabled) return
    const restore=()=>{
      if (window.location.hash===entry.hash) window.scrollTo({top:entry.top,behavior:'instant'})
    }
    // The hash router resets scroll before rendering. Restore only after
    // React has mounted the correct list, including its open disclosures.
    if (entry.top) restore()
    const frame=entry.top ? requestAnimationFrame(restore) : 0
    let timer:number|undefined
    const onScroll=()=>{
      window.clearTimeout(timer)
      timer=window.setTimeout(save,180)
    }
    // Capture before go() or a navigation link changes the active entry.
    window.addEventListener('click',save,{capture:true})
    window.addEventListener('pagehide',save)
    window.addEventListener('scroll',onScroll,{passive:true})
    return ()=>{
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('click',save,{capture:true})
      window.removeEventListener('pagehide',save)
      window.removeEventListener('scroll',onScroll)
    }
  },[enabled,entry,save])
  return [fields,patch] as const
}
