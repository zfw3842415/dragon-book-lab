import { ensure } from '../model'
import { firstFollow, firstOf, isVar, type Grammar, type ParseAction, type Rule } from './grammar'
import { unique } from './shared'

export type Method = 'LR(0)' | 'SLR(1)' | 'LR(1)' | 'LALR(1)'
export type Item = {id:number; dot:number; look:string}
export type State = {items:Item[]; edges:Map<string,number>; origins:number[]}
export type Action = 'acc' | `s${number}` | `r${number}`
export type Cell = {state:number; token:string; actions:Action[]}
export type LR = {
  method:Method; g:Grammar; rules:Rule[]; states:State[]; terms:string[]
  action:Map<string,Action[]>[]; conflicts:Cell[]; follow:ReturnType<typeof firstFollow>['follow']
}
export const core = (t:Item) => t.id*10+t.dot // Right sides contain at most eight symbols.
const byItem=(a:Item,b:Item)=>core(a)-core(b)||(a.look<b.look?-1:a.look>b.look?1:0)
const idOf=(t:Item)=>core(t)+'/'+t.look
export const dotted = (r:Rule,dot:number) => r.lhs+' → '+r.rhs.slice(0,dot)+'·'+r.rhs.slice(dot)

// Canonical collections use immutable sorted item arrays. Delimiters in a grammar
// cannot collide with keys since each item is encoded as a separate JSON element.
function collection(rules:Rule[],first:LR['follow'],withLook:boolean) {
  const definitions=new Map<string,number[]>()
  rules.forEach((r,id)=>{
    if (!definitions.has(r.lhs)) definitions.set(r.lhs,[])
    definitions.get(r.lhs)!.push(id)
  })
  const lookCache=new Map<string,string[]>()
  function close(seeds:Item[]) {
    const items:Item[]=[], seen=new Set<string>()
    const add=(t:Item)=>{
      const key=idOf(t)
      if (!seen.has(key)) { seen.add(key); items.push(t) }
    }
    seeds.forEach(add)
    for (const {id,dot,look} of items) {
      const r=rules[id], symbol=r.rhs[dot]
      if (!isVar(symbol)) continue
      // [A → α · B β, a] predicts [B → · γ, b] for b in FIRST(βa).
      const suffix=r.rhs.slice(dot+1)+look
      if (!lookCache.has(suffix))
        lookCache.set(suffix,withLook?[...firstOf(suffix,first)].filter(c=>c!=='ε'):[''])
      for (const b of lookCache.get(suffix)!)
        for (const n of definitions.get(symbol)!) add({id:n,dot:0,look:b})
    }
    return items.sort(byItem)
  }
  const states:State[]=[], known=new Map<string,number>()
  let itemCount=0
  function intern(seeds:Item[]) {
    const items=close(seeds)
    const key=JSON.stringify(items.map(idOf)), old=known.get(key)
    if (old!==undefined) return old
    const q=states.length
    itemCount+=items.length
    ensure(q<80 && itemCount<=6000,'这份文法的项集族过大。请减少嵌套和候选，或先用较小文法演示。')
    known.set(key,q)
    states.push({items,edges:new Map(),origins:[q]})
    return q
  }
  intern([{id:0,dot:0,look:withLook?'$':''}])
  for (const state of states) {
    const next=new Map<string,Item[]>()
    for (const t of state.items) {
      const x=rules[t.id].rhs[t.dot]
      if (x===undefined) continue
      if (!next.has(x)) next.set(x,[])
      next.get(x)!.push({...t,dot:t.dot+1})
    }
    for (const [x,items] of next) state.edges.set(x,intern(items))
  }
  return states
}

function merge(states:State[]) {
  const groups=new Map<string,number>(), target:number[]=[], merged:State[]=[]
  states.forEach(({items},i)=>{
    const key=unique(items.map(core)).join(',')
    if (!groups.has(key)) {
      groups.set(key,merged.length)
      merged.push({items:[],origins:[],edges:new Map()})
    }
    const group=groups.get(key)!
    target.push(group)
    merged[group].origins.push(i)
  })
  for (const group of merged) {
    const items=new Map<string,Item>()
    for (const i of group.origins) {
      for (const t of states[i].items) items.set(idOf(t),t)
      for (const [x,to] of states[i].edges) {
        const dest=target[to]
        ensure(!group.edges.has(x)||group.edges.get(x)===dest,'同核心状态的转移不一致，请检查文法。')
        group.edges.set(x,dest)
      }
    }
    group.items=[...items.values()].sort(byItem)
  }
  return merged
}

export function lrTable(g:Grammar, method:Method, canonical?:LR):LR {
  const {first,follow,terms}=firstFollow(g)
  const rules=[{lhs:g.start+'′',rhs:g.start},...g.rules]
  const withLook=method==='LR(1)'||method==='LALR(1)'
  const raw=method==='LALR(1)' && canonical?.method==='LR(1)' && canonical.g===g
    ? canonical.states : collection(rules,first,withLook)
  const states=method==='LALR(1)'?merge(raw):raw
  const conflicts:Cell[]=[]
  const action=states.map(({items,edges},state)=>{
    const line=new Map<string,Action[]>()
    const put=(token:string,choice:Action)=>{
      if (!line.has(token)) line.set(token,[])
      const cell=line.get(token)!
      if (!cell.includes(choice)) cell.push(choice)
    }
    for (const [x,to] of edges) if (!isVar(x)) put(x,`s${to}`)
    for (const t of items) {
      const r=rules[t.id]
      if (t.dot!==r.rhs.length) continue
      if (!t.id) put('$','acc')
      else {
        const allowed=withLook?[t.look]:method==='SLR(1)'?follow[r.lhs]:terms
        for (const x of allowed) put(x,`r${t.id}`)
      }
    }
    for (const [token,actions] of line) if (actions.length>1) conflicts.push({state,token,actions})
    return line
  })
  return {method,g,rules,states,terms,action,conflicts,follow}
}

export const conflictName=(choices:Action[])=>choices.includes('acc')?'接受与归约':
  choices.some(x=>x.startsWith('s'))?'移入与归约':'归约与归约'
export type Choice={action:Action; why:string}
export type Resolver=(cell:Cell,m:LR)=>Choice|undefined
export type Event = Cell & {
  states:number[]; stack:string[]; pos:number; chosen?:Action; why?:string
  target?:number; recovery?:{popped:number; dropped:number; errorToken:string}
}
type Recovery = {errorToken:string; sync:string}

export function lrMove(m:LR,e:Event,extra:Partial<ParseAction>={}):ParseAction {
  const {pos,states,chosen,target,actions:choices,recovery,why:reason}=e
  const reduce=choices.find(a=>a.startsWith('r'))
  return {
    type:recovery?'recover':!chosen?'error':chosen==='acc'?'accept':chosen.startsWith('s')?'shift':'reduce',
    pos,states,chosen,choices,recovery,target,reason,
    rule:reduce?m.rules[+reduce.slice(1)]:undefined,
    lookup:{row:String(e.state),entries:m.terms.map(token=>({token,choices:m.action[e.state].get(token)??[]}))},
    ...extra
  }
}

// The snapshots are taken BEFORE each action so the displayed lookup always
// matches the visible stack. A reduction consumes no input, even for ε.
export function runLR(m:LR, s:string, resolve?:Resolver, recover?:Recovery):Event[] {
  const states=[0], stack:string[]=[], events:Event[]=[]
  const seen=new Set<string>()
  let pos=0
  for (;;) {
    const key=states.join(',')+'@'+pos
    ensure(!seen.has(key),'当前文法的归约出现循环，请检查可空规则和单符号递归。')
    ensure(events.length<76,'这次分析超过 76 个动作，请缩短输入或简化文法。')
    seen.add(key)
    const state=states.at(-1)!, token=s[pos]??'$'
    const actions=m.action[state].get(token)??[]
    const cell={state,token,actions}
    const pick=actions.length>1?resolve?.(cell,m):undefined
    const chosen=actions.length===1?actions[0]:pick?.action
    const event:Event={...cell,states:states.slice(),stack:stack.slice(),pos,chosen,why:pick?.why}
    events.push(event)
    if (!chosen && !actions.length && recover) {
      // The teaching grammar uses "error ;". Pop until error can be
      // shifted, then discard input up to, but excluding, the semicolon.
      const {errorToken,sync}=recover
      const resume=s.indexOf(sync,pos)
      let index=states.length-1
      while (index>=0 && !m.action[states[index]].get(errorToken)?.some(a=>a.startsWith('s'))) index--
      if (index<0 || resume<0) break
      const next=m.states[states[index]].edges.get(errorToken)!
      event.recovery={popped:stack.length-index,dropped:resume-pos,errorToken}
      event.target=next
      stack.splice(index,stack.length-index,errorToken)
      states.splice(index+1,states.length-1-index,next)
      pos=resume
      continue
    }
    if (!chosen || chosen==='acc') break
    ensure(actions.includes(chosen),'冲突裁决给出的动作不在当前表项内。')
    const id=Number(chosen.slice(1))
    if (chosen.startsWith('s')) {
      event.target=id
      states.push(id)
      stack.push(token)
      pos++
    } else {
      const r=m.rules[id], length=r.rhs.length
      ensure(stack.join('').endsWith(r.rhs),'栈顶与待归约的右部不一致，请检查文法。')
      stack.length-=length
      states.length-=length
      const target=m.states[states.at(-1)!].edges.get(r.lhs)
      ensure(target!==undefined,'归约后无相应的 GOTO 转移。')
      event.target=target
      states.push(target)
      stack.push(r.lhs)
    }
  }
  return events
}
