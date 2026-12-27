import { ensure, input, type Frame } from '../model'
import { code, pretty, unique } from './shared'

export type Rule={lhs:string;rhs:string}
export type Grammar={start:string;rules:Rule[];vars:string[];alphabet:string[]}
// The lesson still owns each decision. These records let the animation replay
// that decision without re-parsing captions or running a second parser.
export type ParseRun={
  direction:'ll'|'lr'|'derive'
  method:string
  g:Grammar
  tokens:string[]
  symbols:string
  yacc?:boolean
}
export type ParseAction={
  type:'start'|'expand'|'match'|'shift'|'reduce'|'recover'|'decide'|'accept'|'error'
  pos:number
  rule?:Rule
  at?:number
  states?:number[]
  target?:number
  lookup?:{row:string; entries:{token:string;choices:string[]}[]}
  choices?:string[]
  chosen?:string
  recovery?:{popped:number;dropped:number;errorToken:string}
  reason?:string
  value?:string
  code?:string
}
export type ParseRecord={run:ParseRun; action:ParseAction}
export function parseFrame(frame:Frame,run:ParseRun,action:ParseAction):Frame {
  return Object.assign(frame,{parse:{run,action}})
}
export type ParseNode={id:string; symbol:string; kids:string[]; born:number; step?:number; value?:string; state?:number}
export type ParseState={
  // Top-down parsing stores pending nodes in left-to-right frontier order.
  // Bottom-up parsing stores forest roots in stack order, top at the right.
  nodes:Record<string,ParseNode>
  order:string[]
  pos:number
}
export type ParseMoment=ParseRecord & {before:ParseState; after:ParseState; hot:string[]; removed:string[]}
export function parseTimeline(frames:Frame[]) {
  let prior:ParseRun|undefined
  let last:ParseState
  return frames.map((frame,i):ParseMoment|undefined=>{
    const data=(frame as Frame & {parse?:ParseRecord}).parse
    if (!data) return
    const {run,action:a}=data
    if (run!==prior) {
      const start:ParseNode={id:'root',symbol:run.g.start,kids:[],born:i}
      last=run.direction==='lr'?{nodes:{},order:[],pos:0}:{nodes:{root:start},order:['root'],pos:0}
      prior=run
    }
    const shift=(state:ParseState,n:number,target?:number,value?:string)=>{
      const id='t'+n
      state.nodes[id]={id,symbol:run.symbols[n],kids:[],born:i,value,state:target}
      state.order.push(id)
      state.pos++
    }
    const copy=(state:ParseState)=>({nodes:{...state.nodes},order:[...state.order],pos:state.pos})
    // A reverse rightmost derivation omits shifts between two handles.
    if (run.direction==='lr' && last.pos<a.pos) {
      last=copy(last)
      while(last.pos<a.pos) shift(last,last.pos)
    }
    const before=last, after=copy(before)
    const hot:string[]=[], removed:string[]=[]
    const {nodes,order}=after
    const add=(symbol:string,kids:string[]=[],value?:string,state?:number)=>{
      const id='p'+i+'.'+hot.length
      nodes[id]={id,symbol,kids,born:i,value,state}
      hot.push(id)
      return id
    }
    if (a.type==='expand' && a.rule) {
      const at=a.at??0, id=order[at]
      const kids=[...pretty(a.rule.rhs)].map(s=>add(s))
      nodes[id]={...nodes[id],kids,step:i}
      order.splice(at,1,...(a.rule.rhs?kids:[]))
      removed.push(id)
    } else if (a.type==='match') {
      const id=order.shift()!
      nodes[id]={...nodes[id],step:i,value:run.tokens[a.pos]}
      after.pos++
      hot.push(id)
      removed.push(id)
    } else if (a.type==='shift') {
      shift(after,a.pos,a.target,a.value)
      hot.push(order.at(-1)!)
    } else if (a.type==='reduce' && a.rule) {
      const n=a.rule.rhs.length
      removed.push(...order.splice(order.length-n,n))
      const children=n?removed:[add('ε')]
      order.push(add(a.rule.lhs,children,a.value,a.target))
    } else if (a.type==='recover' && a.recovery) {
      const {popped,dropped,errorToken}=a.recovery
      removed.push(...order.splice(order.length-popped,popped))
      order.push(add(errorToken,[],a.value,a.target))
      after.pos+=dropped
    }
    last=after
    return {run,action:a,before,after,hot,removed}
  })
}
export const isVar=(x:string)=>/^[A-Z]$/.test(x)
export const ruleText=(r:Rule)=>r.lhs+' → '+pretty(r.rhs)
export const grammarInput=(value:string)=>code('上下文无关文法',value,
  '一行一组，用 → 或 ->。大写字母为非终结符，其余符号各占一个字符。用 | 分隔候选，空串写 ε。首行左部为开始符号。','source',180)
export const wordInput=(s:string)=>input('输入串',s,'按单字符终结符输入，空串可写 ε 或留空。','word',16)
const chars=/^[a-z0-9+*/(){}\[\]=,\-:;.!<>?%_^@&]*$/

export function grammar(source:string):Grammar {
  const lines=source.trim().split(/\r?\n/).filter(line=>line.trim())
  ensure(lines.length>0 && lines.length<=16,'请提供 1 至 16 行文法。')
  const rules:Rule[]=[]
  for (const line of lines) {
    const m=line.trim().match(/^([A-Z])\s*(?:->|→)\s*(.*?)$/u)
    ensure(m,'每行需形如 S → aB | ε，左部只能有一个大写字母。')
    for (const part of m[2].split('|')) {
      const body=part.replace(/\s/g,'')
      const rhs=body==='ε'?'':body
      ensure(body.length && chars.test(rhs.replace(/[A-Z]/g,'')),
        '候选需要单字符文法符号，空串请单独写 ε，$ 留作结束标记。')
      ensure(rhs.length<=8,'每条候选右部最多 8 个文法符号。')
      if (!rules.some(r=>r.lhs===m[1] && r.rhs===rhs)) rules.push({lhs:m[1],rhs})
    }
  }
  const vars=unique(rules.map(r=>r.lhs)), symbols=unique(rules.flatMap(r=>[...r.rhs]))
  const missing=symbols.filter(x=>isVar(x)&&!vars.includes(x))
  ensure(!missing.length,'缺少 '+missing.join('、')+' 的产生式。')
  const alphabet=symbols.filter(x=>!isVar(x))
  ensure(vars.length<=7 && rules.length<=16 && alphabet.length<=9,
    '请将文法限制在 7 个非终结符、16 条候选和 9 个终结符之内。')
  return {start:vars[0],rules,vars,alphabet}
}
export function sentence(s:string) {
  const raw=s.replace(/\s/g,'')
  ensure(raw==='ε'||chars.test(raw),'输入串只能含单字符终结符，空串写 ε。请勿输入非终结符和 $。')
  return raw==='ε'?'':raw
}

export type Sets=Record<string,Set<string>>
export function firstOf(s:string,first:Sets) {
  const out=new Set<string>()
  for (const c of s) {
    if (!isVar(c)) { out.add(c); return out }
    for (const x of first[c]) if (x!=='ε') out.add(x)
    if (!first[c].has('ε')) return out
  }
  out.add('ε')
  return out
}
const copy=(sets:Sets):Sets=>Object.fromEntries(Object.keys(sets).map(k=>[k,new Set(sets[k])]))
const include=(into:Set<string>,from:Set<string>,skip='')=>{
  for (const value of from) if (value!==skip) into.add(value)
}
type Snap={first:Sets;follow:Sets;changed:string[];phase:'FIRST'|'FOLLOW';pass:number}

export function firstFollow(g:Grammar) {
  const init=():Sets=>Object.fromEntries(g.vars.map(k=>[k,new Set<string>()]))
  const first=init(),follow=init(), rounds:Snap[]=[]
  follow[g.start].add('$')
  const save=(phase:Snap['phase'],pass:number,changed:string[])=>rounds.push({phase,pass,changed,first:copy(first),follow:copy(follow)})
  function run(phase:Snap['phase'], target:Sets, update:(previous:Sets)=>void) {
    for (let pass=1; ;pass++) {
      const previous=copy(target)
      update(previous)
      const changed=g.vars.filter(k=>target[k].size>previous[k].size)
      save(phase,pass,changed)
      if (!changed.length) break
    }
  }
  run('FIRST',first,previous=>{
    for (const r of g.rules) include(first[r.lhs],firstOf(r.rhs,previous))
  })
  run('FOLLOW',follow,previous=>{
    for (const r of g.rules) [...r.rhs].forEach((c,i)=>{
      if (!isVar(c)) return
      const tail=firstOf(r.rhs.slice(i+1),first)
      include(follow[c],tail,'ε')
      if (tail.has('ε')) include(follow[c],previous[r.lhs])
    })
  })
  const select=g.rules.map(r=>{
    const s=firstOf(r.rhs,first)
    if (s.delete('ε')) include(s,follow[r.lhs])
    return s
  })
  const terms=[...g.alphabet,'$']
  const cells=g.vars.map(v=>terms.map(c=>g.rules.filter((r,i)=>r.lhs===v&&select[i].has(c))))
  return {first,follow,rounds,select,cells,terms}
}

export type Tree={root:string;rule?:Rule;kids:Tree[];size:number}
const leaf=(root:string):Tree=>({root,kids:[],size:1})
export function chart(g:Grammar, s:string) {
  // A fact A[i,j] stores its first finite witness. Cyclic and nullable rules cannot
  // create cycles in that witness, because each newly stored fact uses earlier facts.
  const facts=new Map<string,Tree>()
  const key=(x:string,i:number,j:number)=>x+','+i+','+j
  const updates:string[][]=[]
  for (let pass=1;;pass++) {
    const added:string[]=[]
    for (const r of g.rules) {
      for (let start=0;start<=s.length;start++) {
        let partial=new Map<number,Tree[]>([[start,[]]])
        for (const x of r.rhs) {
          const next=new Map<number,Tree[]>()
          for (const [p,nodes] of partial) {
            if (!isVar(x)) {
              if (s[p]===x) next.set(p+1,[...nodes,leaf(x)])
            } else {
              for (let j=p;j<=s.length;j++) {
                const t=facts.get(key(x,p,j))
                if (t && !next.has(j)) next.set(j,[...nodes,t])
              }
            }
          }
          partial=next
          if (!partial.size) break
        }
        for (const [end,children] of partial) {
          const id=key(r.lhs,start,end)
          if (facts.has(id)) continue
          const kids=children.length?children:[leaf('ε')]
          const size=1+kids.reduce((count,t)=>count+t.size,0)
          facts.set(id,{root:r.lhs,kids,rule:r,size})
          added.push(r.lhs+'['+start+','+end+')')
        }
      }
    }
    if (!added.length) break
    updates.push(added)
  }
  const tree=facts.get(key(g.start,0,s.length))
  ensure(!tree||tree.size<=64,'这棵推导树超过 64 个结点，请减少嵌套或重复符号。')
  // Different occurrences of the same nullable constituent need separate screen identities.
  const clone=(t:Tree):Tree=>({...t,kids:t.kids.map(clone)})
  return {tree:tree?clone(tree):undefined,updates}
}
