import { ensure, fmt, range, type Edge, type Figure, type Node } from '../model'
import { pretty, unique } from './shared'

type Kind = 'atom' | 'cat' | 'alt' | '*' | '+' | '?'
export type Regex = {kind:Kind; text:string; kids:Regex[]}
const node = (kind:Kind,text:string,...kids:Regex[]):Regex => ({kind,text,kids})
const wrapped = (r:Regex) => r.kind === 'alt' ? '(' + r.text + ')' : r.text
const concat = (a:Regex,b:Regex) => node('cat',wrapped(a)+wrapped(b),a,b)
export const terms = (r:Regex):Regex[] => [...r.kids.flatMap(terms),r]

export function pattern(source:string):Regex {
  ensure(source && source.length<=24 && /^[a-zε()*+?|]+$/u.test(source),
    '请写一个不超过 24 字符的正则式，可用小写字母、ε、圆括号、|、*、+、?。')
  const symbols = source.match(/[a-z]/g) ?? []
  ensure(unique(symbols).length <= 3, '本例的字母表最多含 3 个不同的字母。')
  let p=0
  function atom():Regex {
    const c=source[p++]
    let r:Regex
    if (c==='(') {
      r=alt()
      ensure(source[p++]===')','左括号尚未闭合。')
    } else {
      ensure(c && /[a-zε]/u.test(c),'第 '+p+' 位缺少字母或分组，空串请写 ε。')
      r=node('atom',c)
    }
    const suffix=source[p] as '*'|'+'|'?'
    if (suffix && '*+?'.includes(suffix)) {
      p++
      r=node(suffix,(r.kind==='atom'?r.text:'('+r.text+')')+suffix,r)
    }
    return r
  }
  function chain():Regex {
    let r=atom()
    while (p<source.length && !'|)'.includes(source[p])) r=concat(r,atom())
    return r
  }
  function alt():Regex {
    let r=chain()
    while (source[p]==='|') {
      p++
      const b=chain()
      r=node('alt',r.text+'|'+b.text,r,b)
    }
    return r
  }
  const r=alt()
  ensure(p===source.length,'有多余的右括号，请检查。')
  ensure(terms(r).length<=19,'正则式超过 19 个语法结点，请缩短后重试。')
  return r
}

export function word(s:string) {
  ensure(s==='ε' || /^[a-z]*$/.test(s),'测试串只含小写字母。空串可留空或写 ε。')
  return s==='ε'?'':s
}
export function languages(root:Regex, bound:number) {
  const byNode=new Map<Regex,Set<string>>()
  const product=(into:Set<string>,a:Set<string>,b:Set<string>)=>{
    for (const left of a)
      for (const right of b)
        if (left.length+right.length<=bound) into.add(left+right)
  }
  for (const n of terms(root)) {
    const [a,b]=n.kids.map(k=>byNode.get(k)!)
    const out=new Set<string>()
    switch (n.kind) {
      case 'atom':
        if (n.text==='ε') out.add('')
        else if (bound>0) out.add(n.text)
        break
      case 'alt':
        for (const s of a) out.add(s)
        for (const s of b) out.add(s)
        break
      case 'cat': product(out,a,b); break
      case '?':
        out.add('')
        for (const s of a) out.add(s)
        break
      default: {
        if (n.kind==='*') out.add('')
        for (const s of a) out.add(s)
        // Set iteration also visits words inserted by product, until the length bound is reached.
        product(out,out,a)
      }
    }
    byNode.set(n,out)
  }
  return byNode
}

// One concrete derivation for a word in a bounded language. For repetition,
// find the shortest decomposition. Empty factors must not create a cycle.
export function factors(part:Regex, sets:Map<Regex, Set<string>>, s:string) {
  type Factor={child:number; word:string}
  const result:Factor[]=[]
  const [a,b]=part.kids.map(k=>sets.get(k)!)
  if(!sets.get(part)?.has(s))return result
  if(part.kind==='atom')return [{child:0,word:s}]
  if(part.kind==='alt')return [{child:a.has(s)?0:1,word:s}]
  if(part.kind==='cat'){
    for(let i=0;i<=s.length;i++)
      if(a.has(s.slice(0,i))&&b.has(s.slice(i)))
        return [{child:0,word:s.slice(0,i)},{child:1,word:s.slice(i)}]
    return result
  }
  if(!s)return part.kind==='+'?[{child:0,word:''}]:result
  const best:Factor[][]=[[]]
  for(let i=0;i<s.length;i++)if(best[i])
    for(let j=i+1;j<=s.length;j++)if(a.has(s.slice(i,j))&&(!best[j]||best[j].length>best[i].length+1))
      best[j]=[...best[i],{child:0,word:s.slice(i,j)}]
  return best[s.length]??result
}

type Link = {a:number; b:number; ch:string; owner:Regex; bend?:number}
type State = {x:number;y:number}
export type Nfa = {root:Regex; states:State[]; links:Link[]; alphabet:string[]; end:number; w:number; h:number;
  span:Map<Regex,[number,number]>}
type Size={w:number;h:number}
export function thompson(root:Regex):Nfa {
  const dimensions = new Map<Regex,Size>()
  for (const n of terms(root)) {
    const [l,r] = n.kids.map(k=>dimensions.get(k)!)
    dimensions.set(n,n.kind==='atom'?{w:1,h:1}
      : n.kind==='cat'?{w:l.w+r.w,h:Math.max(l.h,r.h)}
      : n.kind==='alt'?{w:Math.max(l.w,r.w)+2,h:l.h+r.h}
      : {w:l.w+2,h:l.h+1})
  }
  const {w,h} = dimensions.get(root)!
  const states:State[] = [], links:Link[]=[], span = new Map<Regex,[number,number]>()
  const state=(x:number,y:number)=>states.push({x,y})-1
  function emit(n:Regex, start:number, x:number, y:number, width:number):number {
    const link=(a:number,b:number,ch='ε',bend?:number)=>links.push({a,b,ch,bend,owner:n})
    const [l,r]=n.kids
    const size=dimensions.get(n)!, scale=width/size.w
    let end:number
    if (n.kind==='atom') {
      end=state(x+width,y)
      link(start,end,n.text)
    } else if (n.kind==='cat') {
      const split=dimensions.get(l)!.w*scale
      const pivot=emit(l,start,x,y,split)
      end=emit(r,pivot,x+split,y,width-split)
    } else if (n.kind==='alt') {
      const yl=y-dimensions.get(r)!.h/2, yr=y+dimensions.get(l)!.h/2
      const a=state(x+scale,yl)
      const b=emit(l,a,x+scale,yl,width-2*scale)
      const c=state(x+scale,yr)
      const d=emit(r,c,x+scale,yr,width-2*scale)
      end=state(x+width,y)
      link(start,a); link(start,c); link(b,end); link(d,end)
    } else {
      const a=state(x+scale,y)
      const b=emit(l,a,x+scale,y,width-2*scale)
      end=state(x+width,y)
      const bend=Math.min(202,Math.max(90,135*size.h/h))
      link(start,a); link(b,end)
      if (n.kind!=='?') link(b,a,'ε',-(size.h>2?bend+46:bend))
      if (n.kind!=='+') link(start,end,'ε',-(size.h>2?bend+46:bend))
    }
    span.set(n,[start,end])
    return end
  }
  const end=emit(root,state(0,0),0,0,w)
  const alphabet=unique(links.map(l=>l.ch).filter(c=>c!=='ε')).sort()
  return {root,states,links,alphabet,end,w,h,span}
}

const sorted=(s:Iterable<number>)=>unique(s).sort((a,b)=>a-b)
// Maps also iterate newly appended entries in insertion order, so each
// state is visited once at the first wave in which it can be reached.
export function epsilonWaves(n:Nfa, seeds:number[]) {
  const reached=new Map<number,number>(seeds.map(q=>[q,0]))
  for (const [q,wave] of reached)
    for (const t of n.links)
      if (q===t.a && t.ch==='ε' && !reached.has(t.b)) reached.set(t.b,wave+1)
  return reached
}
export function closure(n:Nfa, seeds:number[]) {
  return sorted(epsilonWaves(n,seeds).keys())
}
export const move=(n:Nfa,now:number[],ch:string)=>sorted(n.links.filter(t=>t.ch===ch&&now.includes(t.a)).map(t=>t.b))

export type Dfa = {alphabet:string[]; sets:number[][]; accept:boolean[]; delta:number[][]}
function subsets(alphabet:string[],start:number[],final:number,advance:(s:number[],c:string)=>number[]):Dfa {
  const sets=[start], ids=new Map([[start.join(','),0]])
  const delta:number[][]=[]
  for (const s of sets) {
    const targets=alphabet.map(c=>{
      const next=advance(s,c), id=next.join(',')
      if (!ids.has(id)) {
        ensure(sets.length<16,'这个模式需要超过 16 个可达 DFA 状态，请减少分支或重复次数。')
        ids.set(id,sets.push(next)-1)
      }
      return ids.get(id)!
    })
    delta.push(targets)
  }
  return {alphabet,sets,delta,accept:sets.map(s=>s.includes(final))}
}
export function determinize(n:Nfa) {
  return subsets(n.alphabet, closure(n,[0]),n.end, (s,c)=>closure(n,move(n,s,c)))
}
export function testDfa(d:Dfa,s:string) {
  let q=0
  for (const c of s) {
    const k=d.alphabet.indexOf(c)
    if (k<0) return false
    q=d.delta[q][k]
  }
  return d.accept[q]
}

type PosInfo={first:number[];last:number[];nullable:boolean}
export function positions(regex:Regex) {
  const root=concat(regex,node('atom','#'))
  const info=new Map<Regex,PosInfo>(), labels=[''], follow:number[][]=[[]]
  for (const n of terms(root)) {
    const [l,r]=n.kids.map(k=>info.get(k)!)
    function add(xs:number[],ys:number[]) {
      for (const p of xs) follow[p]=sorted([...follow[p],...ys])
    }
    if (n.kind==='atom') {
      const leaf = n.text==='ε'?[]:[labels.push(n.text)-1]
      if (leaf.length) follow.push([])
      info.set(n,{first:leaf,last:leaf,nullable:!leaf.length})
    } else if (n.kind==='cat') {
      add(l.last,r.first)
      info.set(n,{nullable:l.nullable && r.nullable,
        first:l.nullable?sorted([...l.first,...r.first]):l.first,
        last:r.nullable?sorted([...l.last,...r.last]):r.last})
    } else if (n.kind==='alt') {
      info.set(n,{nullable:l.nullable || r.nullable, first:sorted([...l.first,...r.first]),last:sorted([...l.last,...r.last])})
    } else {
      if (n.kind!=='?') add(l.last,l.first)
      info.set(n,{...l,nullable:n.kind!=='+'||l.nullable})
    }
  }
  const alphabet=unique(labels.slice(1,-1)).sort()
  const dfa=subsets(alphabet,info.get(root)!.first,labels.length-1,
    (s,c)=>sorted(s.filter(p=>labels[p]===c).flatMap(p=>follow[p])))
  return {info,dfa,labels,follow,root}
}

export function refine(d:Dfa) {
  const states=range(d.sets.length)
  let blocks=[states.filter(i=>!d.accept[i]),states.filter(i=>d.accept[i])].filter(g=>g.length)
  function owners(parts:number[][]) {
    const ids:number[]=[]
    parts.forEach((g,k)=>g.forEach(q=>{ids[q]=k}))
    return ids
  }
  const rounds:number[][][]=[]
  while (true) {
    rounds.push(blocks)
    const group=owners(blocks)
    const next:number[][]=[]
    for (const part of blocks) {
      const byKey=new Map<string,number[]>()
      for (const q of part) {
        const key=d.delta[q].map(to=>group[to]).join(',')
        if (!byKey.has(key)) byKey.set(key,[])
        byKey.get(key)!.push(q)
      }
      next.push(...byKey.values())
    }
    if (next.length===blocks.length) break
    blocks=next
  }
  const sets=blocks.slice().sort((a,b)=>a[0]-b[0]), group=owners(sets)
  const min:Dfa = {sets,alphabet:d.alphabet,accept:sets.map(s=>d.accept[s[0]]),
    delta:sets.map(s=>d.delta[s[0]].map(q=>group[q]))}
  return {min,rounds}
}

export const groupName=(s:number[])=>s.length?fmt(s):'∅'
export const label=(q:number)=>'D'+q
export function dfaTable(d:Dfa, kind='对应集合') {
  return {head:['状态',kind,...d.alphabet],data:d.sets.map((s,i)=>[
    (i===0?'→':'')+label(i)+(d.accept[i]?' ✓':''),groupName(s), ...d.delta[i].map(label)])}
}

export function nfaScene(n:Nfa, active:number[], footer:string, highlight:Link[]=[], built?:Set<Regex>):Figure {
  const shown= n.links.filter(l=>!built || built.has(l.owner))
  const ids=new Set([...active,...shown.flatMap(t=>[t.a,t.b])])
  const caption = n.root.text + '    ·    初态 0    ·    终态 ' + n.end
  if (n.states.length>14 || n.w>8 || n.h>4) {
    const cols=[...n.alphabet,'ε']
    const visible=sorted(ids)
    return {kind:'table',caption,head:['状态',...cols],data:visible.map(q=>[
      String(q)+(q===n.end?' ✓':''),...cols.map(c=>groupName(shown.filter(l=>l.a===q&&l.ch===c).map(l=>l.b)))]),
      active:visible.flatMap((q,i)=>active.includes(q)?[[i,0]]:[]),footer}
  }
  const nodes:Node[]=n.states.flatMap(({x,y},i)=>ids.has(i)?[{
    id:String(i),label:String(i),final:i===n.end, active:active.includes(i),x:6+x*88/n.w,y:50+y*74/n.h
  }]:[])
  const edges:Edge[]=shown.map(l=>({from:String(l.a),to:String(l.b),label:l.ch,bend:l.bend,active:highlight.includes(l),dashed:l.ch==='ε'}))
  return {kind:'graph',nodes,edges,caption,footer}
}

export function dfaScene(d:Dfa, q:number, caption:string, footer:string, previous=-1):Figure {
  const count=d.sets.length
  if (count>7) return {kind:'table',...dfaTable(d),row:q<0?undefined:q,caption,footer}
  const nodes:Node[]=d.sets.map((s,i)=>({
    id:label(i),label:label(i),x:count===1?50:7+i*86/(count-1),y:count<3?54:(i%2?60:40),
    final:d.accept[i],active:q===i,shape:'circle'
  }))
  const edges:Edge[]=[]
  d.delta.forEach((line,i)=>{
    for (const to of unique(line)) {
      const distance=Math.abs(i-to)
      const bend=distance>1?105+9*distance:distance===1&&d.delta[to].includes(i)?32:0
      edges.push({from:label(i),to:label(to),label:d.alphabet.filter((_,k)=>line[k]===to).join(','),
        bend, active:i===previous && to===q})
    }
  })
  return {kind:'graph',caption,nodes,edges,footer}
}
export const displayWord=(s:string)=>pretty(s)
