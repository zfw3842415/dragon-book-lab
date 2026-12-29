import {useLayoutEffect, useRef, useState} from 'react'

// Start animation only after measuring the board. Animating from a guessed
// desktop width moves the initial tokens off the screen on narrow devices.
export function useBoardWidth(ssrWidth:number) {
  const ref=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(()=>typeof window==='undefined'?ssrWidth:0)
  useLayoutEffect(()=>{
    const area=ref.current
    if(!area)return
    const measure=()=>{if(area.clientWidth)setWidth(area.clientWidth)}
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(area)
    return ()=>observer.disconnect()
  },[])
  return {ref,width}
}
