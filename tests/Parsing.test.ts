import test from 'node:test'
import assert from 'node:assert/strict'
import { frontDemos } from '../src/lab/front'
import { defaults, type Values } from '../src/lab/model'
import { firstFollow, grammar, parseTimeline, type ParseMoment, type ParseState } from '../src/lab/front/grammar'
import { lrTable, runLR } from '../src/lab/front/lr'
import type { RecoveryTrace } from '../src/lab/front/recovery'

const build=(id:string,values:Values={})=>frontDemos[id].build(values)
const moments=(id:string,v:Values={})=>parseTimeline(build(id,v)).filter((s):s is ParseMoment=>!!s)
const spelling=(s:ParseState)=>s.order.map(id=>s.nodes[id].symbol).join('')
const leaves=(s:ParseState,id:string):string=>{
  const n=s.nodes[id]
  return n.kids.length?n.kids.map(k=>leaves(s,k)).join(''):n.symbol==='ε'?'':n.symbol
}

test('LL(1) 按轮传播可空的 FIRST、FOLLOW，并为每次匹配保留独立的树叶',()=>{
  const g=grammar('S → AB\nA → aA | ε\nB → bB | c')
  const by=firstFollow(g)
  assert.deepEqual([...by.first.S].sort(),['a','b','c'])
  assert.deepEqual([...by.follow.A].sort(),['b','c'])
  assert.deepEqual([...by.select[2]].sort(),['b','c'])
  const steps=moments('4.4')
  const ids=steps.filter(s=>s.action.type==='match').map(s=>s.hot[0])
  assert.equal(ids.length,4)
  assert.equal(new Set(ids).size,4)
  assert.equal(steps.at(-1)!.after.pos,4)
  assert.equal(leaves(steps.at(-1)!.after,'root'),'aabc')
  assert.equal(moments('4.4',{source:'S → aB | aC\nB → b\nC → c',word:'ab'}).length,0)
  const empty=moments('4.4',{source:'S → ε',word:'ε'})
  assert.deepEqual(empty.map(m=>m.action.type),['expand','accept'])
  assert.equal(leaves(empty.at(-1)!.after,'root'),'')
  assert.equal(moments('2.4',{source:'x + * 2'}).at(-1)!.action.type,'error')
})

test('SLR 栈上的句柄与状态配对，归约不读入，空右部不弹栈',()=>{
  const steps=moments('4.6')
  assert.equal(steps.at(-1)!.action.type,'accept')
  assert.equal(leaves(steps.at(-1)!.after,steps.at(-1)!.after.order[0]),'i+i*i')
  const empty=moments('4.6',{source:'S → aSb | ε',word:'aabb'})
  const nullable=empty.find(m=>m.action.type==='reduce'&&!m.action.rule?.rhs)!
  assert.equal(nullable.removed.length,0)
  assert.equal(nullable.after.order.length,nullable.before.order.length+1)
  assert.equal(nullable.after.pos,2)
  const error=moments('4.6',{source:'S → i+i',word:'i++'}).at(-1)!
  assert.equal(error.action.type,'error')
  assert.equal(error.before.pos,2)
  assert.deepEqual(error.after,error.before)
})

test('规范 LR(1) 可区分的两个上下文在 LALR(1) 合并后出现归约冲突',()=>{
  const g=grammar('S → aAd | aBe | bAe | bBd\nA → c\nB → c')
  const one=lrTable(g,'LR(1)'), merged=lrTable(g,'LALR(1)',one)
  assert.equal(one.conflicts.length,0)
  assert.equal(merged.conflicts.length,2)
  assert.equal(runLR(one,'acd').at(-1)?.chosen,'acc')
  const final=moments('4.7',{mode:'LALR(1)'}).at(-1)!
  assert.equal(final.action.type,'error')
  assert.deepEqual(final.action.choices,['r5','r6'])
  assert.equal(final.before.pos,2)
  assert.equal(final.action.lookup?.entries.find(c=>c.token==='d')?.choices.length,2)
})

test('冲突裁决、Yacc 的 error 同步和语义值分别保留，分号之后重启',()=>{
  const left=moments('4.8',{source:'8-3-2'})
  const right=moments('4.8',{source:'8-3-2',mode:'冲突时移入'})
  assert.equal(left.at(-1)?.action.value,'3')
  assert.equal(right.at(-1)?.action.value,'7')
  const stopped=moments('4.8',{source:'8-3-2',mode:'保留冲突'}).at(-1)!
  assert.equal(stopped.action.type,'decide')
  assert.equal(stopped.action.chosen,undefined)
  assert.deepEqual(stopped.after,stopped.before)
  const lines=moments('4.9',{source:'3+*4; 5*6;'})
  const error=lines.find(m=>m.action.type==='recover')!
  assert.equal(spelling(error.after),'@')
  assert.equal(error.run.tokens[error.after.pos],';')
  const accepts=lines.filter(m=>m.action.type==='accept')
  assert.deepEqual(accepts.map(t=>t.action.value),['跳过','30'])
  assert.notEqual(accepts[0].run,accepts[1].run)
})

test('局部修复保持诊断位置和原输入，最左和最右推导的叶序相同',()=>{
  const frames=build('4.1',{source:'a 2 + 3; b + c',mode:'尝试局部修复'})
  const records=frames.map(f=>(f as typeof f&{diagnosis:RecoveryTrace}).diagnosis)
  const edit=records.find(r=>r.phase==='edits')!
  assert.equal(edit.input[edit.check!.at],'2')
  assert.ok(edit.fixes!.length>0)
  assert.equal(records.at(-1)!.bad,1)
  assert.equal(records.at(-1)!.good,1)
  const l=moments('4.2'), r=moments('4.2',{mode:'最右推导'})
  assert.notEqual(l[2].action.rule?.lhs,r[2].action.rule?.lhs)
  assert.equal(leaves(l.at(-1)!.after,'root'),'aabb')
  assert.equal(leaves(r.at(-1)!.after,'root'),'aabb')
})

test('第 4 章及 2.4 每个示例的全部模式都可重放，节点、读头和查表位置与原分析器一致',()=>{
  for(const id of ['2.4','4.1','4.2','4.3','4.4','4.5','4.6','4.7','4.8','4.9']){
    const demo=frontDemos[id]
    let cases=[defaults(demo),...demo.presets!.map(p=>p.params)]
    for(const c of demo.controls??[])if(c.values)cases=cases.flatMap(v=>c.values!.map(s=>({...v,[c.key]:s})))
    for(const values of cases){
      const frames=build(id,values)
      assert.ok(frames.length>=2&&frames.length<=80)
      const timeline=parseTimeline(frames)
      timeline.forEach((m,i)=>{
        if(!m)return
        const {run,action:a,before,after}=m
        assert.equal(a.pos,before.pos)
        assert.equal(run.tokens.length,run.symbols.length)
        assert.equal(after.pos,before.pos+(a.type==='match'||a.type==='shift'?1:a.recovery?.dropped??0))
        assert.ok(after.pos<=run.tokens.length)
        for(const k of after.order)assert.ok(after.nodes[k],k)
        for(const n of Object.values(after.nodes)){
          assert.ok(n.born<=i)
          for(const k of n.kids)assert.ok(after.nodes[k],k)
        }
        if(a.states){
          assert.deepEqual(a.states,[0,...before.order.map(k=>before.nodes[k].state)])
          assert.equal(a.lookup?.row,String(a.states.at(-1)))
          const column=a.lookup!.entries.find(c=>c.token===(run.symbols[a.pos]??'$'))
          assert.deepEqual(column?.choices??[],a.choices)
        }
        if(a.type==='reduce'){
          assert.equal(m.removed.map(k=>before.nodes[k].symbol).join(''),a.rule!.rhs)
          assert.equal(after.nodes[after.order.at(-1)!].symbol,a.rule!.lhs)
        }
        if(a.type==='expand')assert.equal(before.nodes[before.order[a.at??0]].symbol,a.rule!.lhs)
        if(a.type==='accept'&&!run.yacc){
          const root=run.direction==='lr'?after.order[0]:'root'
          assert.equal(after.nodes[root].symbol,run.g.start)
          assert.equal(leaves(after,root),run.symbols)
        }
      })
    }
  }
})
