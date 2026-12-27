import { ensure, select, step, table, type Demo, type Frame } from '../model'
import { firstFollow, grammar, grammarInput, isVar, type Grammar } from './grammar'
import { append, pretty, sample, unique } from './shared'

const examples='L → L,I | I\nI → i | i()'
const methods=['消左递归再提取前缀','消除左递归','提取左公因子']
type Change=(title:string,reason:string,focus:string[],g:Grammar)=>void

// Replace an earlier leading variable, then eliminate the immediate recursion
// of the current one. Nullable prefixes can leave cycles, checked separately.
export function transform(original:Grammar,mode:string,notify?:Change) {
  const vars=original.vars.slice()
  const parts=new Map(vars.map(x=>[x,original.rules.filter(r=>r.lhs===x).map(r=>r.rhs)]))
  const read=():Grammar=>({...original,vars:vars.slice(),rules:vars.flatMap(lhs=>parts.get(lhs)!.map(rhs=>({lhs,rhs})))})
  const check=()=>{
    const g=read()
    ensure(g.rules.length<=45 && g.rules.every(r=>r.rhs.length<=24),'改写后的文法超过 45 条候选，或某个右部超过 24 个符号。请减少递归和分支。')
    return g
  }
  const fresh=()=>{
    const next=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(c=>!parts.has(c))
    ensure(next && vars.length<14,'改写需要超过 14 个非终结符，请减少分支。')
    vars.push(next)
    return next
  }
  const changed=(title:string,reason:string,...focus:string[])=>{
    const g=check()
    notify?.(title,reason,focus,g)
  }
  if (mode!==methods[2]) {
    for (const [i,x] of original.vars.entries()) {
      for (const prior of original.vars.slice(0,i)) {
        const bodies=parts.get(x)!
        if (!bodies.some(b=>b.startsWith(prior))) continue
        parts.set(x,unique(bodies.flatMap(b=>b.startsWith(prior)?parts.get(prior)!.map(p=>p+b.slice(1)):[b])))
        changed('代入 '+prior+' 的候选','按原文法左部的出现顺序处理。把 '+x+' 右部开头的 '+prior+' 换成它的所有候选，使间接递归有机会显现。',x,prior)
      }
      const bodies=parts.get(x)!, heads=bodies.filter(b=>!b.startsWith(x))
      const tails=bodies.filter(b=>b.startsWith(x)&&b.length>1).map(b=>b.slice(1))
      if (heads.length===bodies.length) continue
      if (!heads.length) {
        changed(x+' 没有递归出口','这里每条候选都以自身开头，无法推出纯终结符串。保留这组规则以便检查，先补上非递归候选再改写。',x)
        continue
      }
      if (!tails.length) {
        parts.set(x,heads)
        changed('移除原地循环',x+' → '+x+' 只把句型送回原处。已有其他候选时，删除这条规则不改变能生成的终结符串。',x)
        continue
      }
      const extra=fresh()
      parts.set(x,heads.map(b=>b+extra))
      parts.set(extra,[...tails.map(b=>b+extra),''])
      changed('消除 '+x+' 的直接左递归','先选一个不以 '+x+' 开头的候选，再由 '+extra+' 重复追加 '+tails.map(pretty).join('、')+'。取 ε 就结束重复。',x,extra)
    }
  }
  if (mode!==methods[1]) {
    for (const x of vars) {
      for (;;) {
        const bodies=parts.get(x)!
        let prefix=''
        for (const [i,a] of bodies.entries()) {
          for (const b of bodies.slice(i+1)) {
            let j=0
            while (j<a.length && a[j]===b[j]) j++
            if (j>prefix.length) prefix=a.slice(0,j)
          }
        }
        if (!prefix) break
        const extra=fresh()
        const tails=bodies.filter(b=>b.startsWith(prefix)).map(b=>b.slice(prefix.length))
        parts.set(extra,tails)
        parts.set(x,unique(bodies.map(b=>b.startsWith(prefix)?prefix+extra:b)))
        changed('提出共同前缀 '+prefix,'先读共同的 '+prefix+'，再由 '+extra+' 选择余下部分。'+
          (tails.includes('')?'其中一条恰好到此结束，因此要保留 ε。':'这样就把决定推迟到了分叉点。'),x,extra)
      }
    }
  }
  return check()
}

export function recursiveVars(g:Grammar,first=firstFollow(g).first) {
  const leads=new Map(g.vars.map(v=>[v,new Set<string>()]))
  for (const r of g.rules) for (const x of r.rhs) {
    if (!isVar(x)) break
    leads.get(r.lhs)!.add(x)
    if (!first[x].has('ε')) break
  }
  return g.vars.filter(v=>{
    const seen=new Set(leads.get(v))
    for (const x of seen) for (const y of leads.get(x)!) seen.add(y)
    return seen.has(v)
  })
}

export const rewrite:Demo = {
  title:'改写文法，让选择发生在恰当的位置',
  controls:[grammarInput(examples),select('改写步骤',methods)],
  presets:[sample('逗号列表',examples),sample('间接左递归','S → Aa | b\nA → Sc | d',{mode:methods[1]}),
    sample('多级前缀','S → abc | abd | ae | a | f',{mode:methods[2]}),sample('可空前缀','S → ASx | y\nA → ε')],
  how:'按左部出现顺序代入，再消除直接左递归。提取前缀时先取最长的。若可空前缀仍隐藏递归，结束时会指出。改写后还要重新检查预测表。',
  build:({source,mode})=>{
    const initial=grammar(source), frames:Frame[]=[]
    const draw=(title:string,reason:string,focus:string[],g:Grammar)=>{
      const by=firstFollow(g)
      const data=g.vars.map((x,i)=>[
        x,g.rules.filter(r=>r.lhs===x).map(r=>pretty(r.rhs)).join(' | '),
        by.terms.filter((_,j)=>by.cells[i][j].length>1).join('、')||'—'
      ])
      append(frames,step(title,reason,table(['左部','候选右部','预测冲突列'],data,undefined,
        g.vars.length+' 个非终结符   ·   '+g.rules.length+' 条候选','— 表示这一行没有多重表项',focus.map(x=>[g.vars.indexOf(x),1]))))
    }
    draw('检查原文法','若分析器尚未消费输入就再次调用同一过程，递归可能永远不停止。若多个候选开头相同，一个单元也可能不足以作出选择。',[],initial)
    const g=transform(initial,mode,draw)
    const by=firstFollow(g), loops=recursiveVars(g,by.first)
    const conflicts=by.cells.flatMap((rs,i)=>rs.flatMap((cell,j)=>cell.length>1?[[g.vars[i],by.terms[j]]]:[]))
    const reason=loops.length?'沿可空前缀继续查找后，'+loops.join('、')+' 仍有左递归。请先处理这些递归路径，再写递归下降过程。':
      conflicts.length?'改写后 M['+conflicts[0].join(', ')+'] 仍然有多个候选。左公因子已经提出也不一定能消除所有预测冲突。':
      '预测表的每格至多一条候选。若要保留原有的左结合语义，翻译时还应按读入顺序累计已经识别的左操作数。'
    draw(loops.length?'仍有左递归':conflicts.length?'仍有预测冲突':'没有预测冲突',reason,
      unique([...loops,...conflicts.map(c=>c[0])]),g)
    return frames
  }
}
