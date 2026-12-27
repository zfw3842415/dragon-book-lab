import type {ComponentType} from 'react'
import {Scene} from '@/components/Scenes'
import type {VisualProps} from './types'
const library = import.meta.glob(['./*.tsx','!./Stage.tsx'], {eager:true, import:'default'}) as Record<string,ComponentType<VisualProps>>
const originals:Record<string,string>={
  machine:'Hero',graph:'Graph',flow:'Flow',table:'Grid',trace:'Trace',matrix:'Matrix',memory:'Memory'
}
export const cast:Record<string,string>={}
function add(name:string,ids:string){
  ids.split(' ').forEach(id=>{cast[id]=name})
}
add('Pipeline','1.2 2.1 2.2 2.3 2.5 2.8')
add('Scanner','2.6 2.7 3.1 3.2 3.4 3.5')
add('Automata','3.3 3.6 3.7 3.8 3.9')
add('Parsing','2.4 4.1 4.2 4.3 4.4 4.5 4.6 4.7 4.8 4.9')
add('Translation','5.1 5.2 5.3 5.4 5.5 6.1 6.2 6.3 6.5 6.6 6.7')
add('Garbage','7.5 7.6 7.7 7.8')
add('Registers','8.1 8.2 8.6 8.8 8.9 8.10 8.11')
add('Dataflow','9.1 9.2 9.3 9.4 9.5 9.6 9.7 9.8')
add('Scheduling','10.1 10.2 10.3 10.4 10.5')
add('Product','11.2')
add('Pointers','12.1 12.2 12.3 12.4 12.5 12.6 12.7')
add('Frontend','A.1 A.2 A.3 A.4 A.5 A.6 A.7 A.8 A.9')
add('Linear','B.1')

export function Stage(props: Omit<VisualProps,'fallback'>){
  const {fig,jump,id}=props
  const Generic=library['./'+originals[fig.kind]+'.tsx']
  const Special=library['./'+cast[id]+'.tsx']
  const plain=<Scene fig={fig} jump={jump}/>
  const fallback=Generic?<Generic {...props} fallback={plain}/>:plain
  return Special?<Special {...props} fallback={fallback}/>:fallback
}
