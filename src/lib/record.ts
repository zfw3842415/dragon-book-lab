import {allQuestions, sections} from '@/course'

export const storeName = 'dragon-study-v1'
export type RecordBook = {
  last:string; done:string[]; saved:string[]; notes:Record<string,string>
  answers:Record<string,number>; recent:string[]; marks:Record<string,number>
  theme:'dark'|'light'|'system'; reduced:boolean; font:number; speed:number
}
export function emptyRecord(): RecordBook {
  return {last:'1.1',done:[],saved:[],notes:{},answers:{},recent:[],marks:{},theme:'system',reduced:false,font:1,speed:1}
}

const ids=new Set(sections.map(s=>s.id))
const lengths=new Map(allQuestions.map(({key,q})=>[key,q[1].length]))
export function validAnswer(k:string,n:unknown):n is number {
  return typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<(lengths.get(k)??0)
}
function object(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==='object'&&!Array.isArray(value)
}
function list(value:unknown) {
  return Array.isArray(value)?[...new Set(value.filter((s):s is string=>ids.has(s)))]:[]
}
function entries<T>(source:unknown,accept:(k:string,v:unknown)=>v is T):Record<string,T>{
  const out:Record<string,T>={}
  if(object(source)) for(const [k,v] of Object.entries(source)) if(accept(k,v)) out[k]=v
  return out
}
export function normalizeRecord(raw:unknown):RecordBook {
  if(!object(raw)||!Array.isArray(raw.done)||!raw.done.every(v=>typeof v==='string')||
    !object(raw.answers)||!Object.values(raw.answers).every(v=>typeof v==='number')) {
    throw new Error('请选择从这里导出的学习记录文件。')
  }
  const font=Number(raw.font),speed=Number(raw.speed)
  return {
    last:typeof raw.last==='string'&&ids.has(raw.last)?raw.last:'1.1',
    done:list(raw.done),saved:list(raw.saved),recent:list(raw.recent).slice(0,18),
    notes:entries(raw.notes,(k,v):v is string=>ids.has(k)&&typeof v==='string'&&v.length<=10000),
    marks:entries(raw.marks,(k,v):v is number=>ids.has(k)&&typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<500),
    answers:entries(raw.answers,validAnswer),
    theme:raw.theme==='dark'||raw.theme==='light'?raw.theme:'system',
    font:[1,1.1,1.2].includes(font)?font:1,
    speed:[.5,1,1.5,2,3].includes(speed)?speed:1,
    reduced:raw.reduced===true
  }
}

export function mergeImport(local:RecordBook, imported:RecordBook):RecordBook {
  return {...local,
    done:[...new Set([...local.done,...imported.done])],
    saved:[...new Set([...local.saved,...imported.saved])],
    recent:[...new Set([...local.recent,...imported.recent])].slice(0,18),
    answers:{...imported.answers,...local.answers},
    notes:{...imported.notes,...Object.fromEntries(Object.entries(local.notes).filter(([,t])=>t.trim()))},
    marks:{...imported.marks,...local.marks}
  }
}

// Each edit describes the user's intent relative to the view they acted on.
// Replaying it against a newer book leaves unrelated entries intact.
type Edit=(current:RecordBook)=>RecordBook
export function visit(id:string):Edit {
  return b=>b.last===id&&b.recent[0]===id?b:{
    ...b,last:id,recent:[id,...b.recent.filter(x=>x!==id)].slice(0,18)
  }
}
export function membership(field:'done'|'saved',id:string,present:boolean):Edit {
  return b=>b[field].includes(id)===present?b:{
    ...b,[field]:present?[id,...b[field]]:b[field].filter(s=>s!==id)
  }
}
export function entry(field:'notes',key:string,value:string):Edit
export function entry(field:'answers'|'marks',key:string,value:number|undefined):Edit
export function entry(field:'notes'|'answers'|'marks',key:string,value:string|number|undefined):Edit {
  return b=>{
    if(b[field][key]===value)return b
    const next:Record<string,string|number>={...b[field]}
    if(value===undefined)delete next[key]
    else next[key]=value
    return {...b,[field]:next}
  }
}

// The public update() also accepts whole maps and lists. Diff these against
// the caller's snapshot so an unrelated remote edit is never copied back.
export function fields(before:RecordBook,patch:Partial<RecordBook>):Edit {
  const edits:Edit[]=[]
  for(const field of Object.keys(patch) as (keyof RecordBook)[]){
    const value=patch[field], old=before[field]
    if(value===undefined||value===old)continue
    if(Array.isArray(old)&&Array.isArray(value)){
      const added=value.filter(k=>!old.includes(k))
      const removed=old.filter(k=>!value.includes(k))
      edits.push(b=>{
        const current=b[field] as string[]
        const ids=current.length===old.length&&current.every((k,i)=>k===old[i])?value:
          [...added,...current.filter(k=>!removed.includes(k)&&!added.includes(k))]
        return {...b,[field]:field==='recent'?ids.slice(0,18):ids}
      })
    }else if(object(old)&&object(value)){
      const keys=[...new Set([...Object.keys(old),...Object.keys(value)])].filter(k=>old[k]!==value[k])
      if(keys.length)edits.push(b=>{
        const next={...b[field] as Record<string,unknown>}
        for(const k of keys) {
          if(Object.hasOwn(value,k))next[k]=value[k]
          else delete next[k]
        }
        return {...b,[field]:next}
      })
    }else edits.push(b=>b[field]===value?b:{...b,[field]:value})
  }
  return b=>edits.reduce((current,edit)=>edit(current),b)
}

type Backend=Pick<Storage,'getItem'|'setItem'>
type Lock=(write:()=>void)=>Promise<unknown>
type Snapshot={data:RecordBook;blocked:boolean}
export function createRecordStore(storage:()=>Backend, lock?:Lock) {
  let state:Snapshot={data:emptyRecord(),blocked:false}
  const listeners=new Set<()=>void>()
  // While storage is unavailable, keep the latest edit per field/key for
  // export and for rebasing when reads or writes become possible again.
  const pending=new Map<string|symbol,Edit>()
  let scheduled=false
  let observed:string|null|undefined
  function publish(data:RecordBook,blocked:boolean) {
    if(state.data===data&&state.blocked===blocked)return
    state={data,blocked}
    listeners.forEach(notify=>notify())
  }
  function reconcile(write:boolean,fallback=state.data){
    let data=fallback,blocked=state.blocked&&pending.size>0
    try {
      const backend=storage()
      let raw=backend.getItem(storeName)
      if(!pending.size&&!state.blocked&&raw===observed)return
      const base=raw===null?emptyRecord():normalizeRecord(JSON.parse(raw))
      data=base
      for(const edit of pending.values())data=edit(data)
      if(write&&pending.size){
        if(data!==base){
          raw=JSON.stringify(data)
          backend.setItem(storeName,raw)
        }
        pending.clear()
        blocked=false
      }
      observed=raw
    }catch{
      // A denied read or malformed record is never an empty book to replace.
      blocked=true
    }
    publish(data,blocked)
  }
  function flush(){
    if(pending.size)reconcile(true)
  }
  function edit(apply:Edit, key:string|symbol=Symbol()) {
    const data=apply(state.data)
    if(data===state.data)return
    pending.delete(key)
    pending.set(key,apply)
    if(!lock){reconcile(true,data);return}
    publish(data,state.blocked)
    if(scheduled)return
    scheduled=true
    const write=()=>{scheduled=false;flush()}
    try{void lock(write).catch(write)}catch{write()}
  }
  const refresh=()=>reconcile(false)
  refresh()
  return {
    edit,refresh,flush,
    getSnapshot:()=>state,
    subscribe(notify:()=>void){
      listeners.add(notify)
      return ()=>{listeners.delete(notify)}
    }
  }
}
