import test from 'node:test'
import assert from 'node:assert/strict'
import {advancedDemos} from '../src/lab/advanced'
import {defaults,range} from '../src/lab/model'
import {callAnalysis,compareEffects} from '../src/lab/advanced/procedures'
import {pathClosure,parseEdges} from '../src/lab/advanced/relations'
import {solvePointers} from '../src/lab/advanced/fields'
import {resolveDispatch} from '../src/lab/advanced/dispatch'
import {contextFlow} from '../src/lab/advanced/context'
import {buildBdd} from '../src/lab/advanced/bdd'

test('第 12 章默认输入及全部预设可以任意切换策略',()=>{
  for(const id of range(7).map(i=>'12.'+(1+i))){
    const d=advancedDemos[id]
    assert.ok(d?.controls?.length&&d.how&&d.title,id)
    let inputs=[defaults(d),...(d.presets??[]).map(p=>p.params)]
    for(const c of d.controls??[]){
      if(c.values)inputs=inputs.flatMap(v=>c.values!.map(s=>({...v,[c.key]:s})))
    }
    for(const v of inputs){
      const frames=d.build(v)
      assert.deepEqual(frames,d.build(v),id)
      assert.ok(frames.length>=4&&frames.length<80,id)
      for(const f of frames){
        assert.ok(f.title&&f.text,id)
        assert.doesNotMatch(JSON.stringify(f),/NaN|undefined|Infinity/)
        const fig=f.fig
        if(fig.kind==='graph'){
          const keys=new Set(fig.nodes.map(n=>n.id))
          assert.equal(keys.size,fig.nodes.length,id)
          for(const e of fig.edges)assert.ok(keys.has(e.from)&&keys.has(e.to),id)
          for(const n of fig.nodes)if(n.jump!==undefined)assert.ok(frames[n.jump],id)
        }
        if(fig.kind==='table'){
          for(const row of fig.data)assert.equal(row.length,fig.head.length,id)
          for(const [r,c] of fig.active??[])assert.ok(fig.data[r]?.[c]!==undefined,id)
        }
        if(fig.kind==='trace'){
          for(const row of fig.rows)for(const k of row.mark??[])assert.ok(k<row.cells.length,id)
        }
      }
    }
  }
})

test('12.1 合并后保留真正的常量，摘要与两项调用串均能拆分参数',()=>{
  assert.deepEqual(callAnalysis(3,7,2,0,'末尾一项').returns,[null,null])
  assert.deepEqual(callAnalysis(3,7,0,5,'合并调用').returns,[5,5])
  assert.deepEqual(callAnalysis(3,3,2,7,'合并调用').returns,[13,13])
  for(const mode of ['末尾两项','过程摘要']){
    assert.deepEqual(callAnalysis(-5,4,-2,-1,mode).returns,[9,-9])
    assert.equal(callAnalysis(-5,4,-2,-1,mode).difference,-18)
  }
})

test('12.2 数组、下标及隐藏的全局副作用同时参与依赖判定',()=>{
  assert.equal(compareEffects('0 0 4','0 4 4','分离数组').conflict,false)
  assert.deepEqual(compareEffects('0 4 4','4 8 4','原地更新').checks.map(c=>c.overlap.length),[4,0,0])
  assert.deepEqual(compareEffects('0 0 4','4 4 4','共享计数器').checks.map(c=>c.overlap),[['total'],['total'],['total']])
  assert.throws(()=>compareEffects('0 7 6','4 4 4','原地更新'))
})

test('12.3 每一条新增路径都能沿原始边重走，两种求值到达相同闭包',()=>{
  for(const edges of [['aa'],['ab','bc','cd','da','bb'],['ab','ac','cd','bd','de','ef','fg','gh']]){
    for(const zero of [false,true]){
      const fast=pathClosure(edges,true,zero),slow=pathClosure(edges,false,zero)
      assert.deepEqual(fast.born,slow.born)
      assert.ok(fast.joins<=slow.joins)
      for(const [pair,round] of fast.born){
        const path=fast.witnesses.get(pair)!
        assert.equal(path[0]+path.at(-1),pair)
        assert.equal(Math.max(1,path.length-1),round)
        for(let i=1;i<path.length;i++)assert.ok(edges.includes(path.slice(i-1,i+1)))
      }
      assert.deepEqual(fast.rounds.at(-1)?.added,[])
    }
  }
  assert.deepEqual(parseEdges('edge(a,b). a → b; c->a'),['ab','ca'])
  assert.throws(()=>parseEdges('a→b;b→c;c→d;d→e;e→f;f→g;g→h;h→i'))
})

test('12.4 每条指向边都可追溯到前一轮的前提，分离字段能排除伪别名',()=>{
  const source='a = new A; b = new B; c = new C; p = a; p.left = b; a.right = c; q = a.left; r = q'
  for(const separate of [true,false]){
    const model=solvePointers(source,separate)
    assert.deepEqual(model.facts.get('r'),separate?['B']:['B','C'])
    model.rounds.forEach(({added,facts},i)=>{
      const prev=model.rounds[i-1]?.facts
      for(const d of added){
        assert.ok(facts.get(d.dest)?.includes(d.object))
        assert.ok(!prev?.get(d.dest)?.includes(d.object))
        for(const x of d.inputs)assert.ok(prev?.get(x.dest)?.includes(x.object))
      }
    })
  }
  const cycle=solvePointers('a = new A; a.next = a; b = a.next; c = b; b = c')
  assert.deepEqual(cycle.facts.get('c'),['A'])
  assert.throws(()=>solvePointers('a = new A; b = new A'))
})

test('12.5 共享实现仍接收新对象，循环返回不会重复增加边',()=>{
  const d=resolveDispatch('A','B C A','B、C 继承')
  assert.deepEqual(d.receivers.get('A.run'),['A','B','C'])
  assert.deepEqual(d.rounds.map(r=>r.fresh.length),[2,1,1])
  assert.deepEqual(d.rounds.at(-1)?.added,[])
  assert.equal(d.targets.length,4)
  for(const mode of ['各自实现','B 继承','B、C 继承']){
    for(const seed of ['A','A C','A B C']){
      for(const x of ['A','B','C','-'])for(const y of ['A','B','C','-'])for(const z of ['A','B','C','-']){
        const graph=resolveDispatch(seed,[x,y,z].join(' '),mode)
        const seen=new Set(seed.split(' '))
        for(const v of seen){
          const result=[x,y,z]['ABC'.indexOf(v)]
          if(result!=='-')seen.add(result)
        }
        assert.deepEqual(graph.known,[...seen].sort())
        for(const r of graph.routes){
          for(const method of [r.run,r.next])assert.equal(graph.receivers.get(method)?.includes(r.type),seen.has(r.type))
        }
      }
    }
  }
})

test('12.6 递归调用串有限，每次可视化传递都来自上一轮',()=>{
  for(const recursive of [false,true]){
    for(const policy of ['合并上下文','保留末项','保留两项','省略递归边']){
      const d=contextFlow(['A','B','C'],recursive,policy)
      assert.ok(d.states.length<=11)
      const split=policy==='省略递归边'||!recursive&&policy==='保留两项'
      assert.deepEqual(d.results,split?[['A'],['B'],['C']]:Array(3).fill(['A','B','C']))
      d.snapshots.slice(1).forEach((s,k)=>{
        const prev=d.snapshots[k]
        const params=prev.params.map(v=>new Set(v)),returns=prev.returns.map(v=>new Set(v))
        for(const t of s.transfers){
          const {from,to,returning}=t
          const origin=returning&&from!==to?prev.returns[from]:prev.params[from]
          for(const v of t.objects){
            assert.ok(origin.includes(v))
            ;(returning?returns:params)[to].add(v)
          }
        }
        assert.deepEqual(params.map(a=>[...a].sort()),s.params)
        assert.deepEqual(returns.map(a=>[...a].sort()),s.returns)
      })
    }
  }
})

test('12.7 枚举全部 256 个关系和三种位序，每次约简与存在量化均保持语义',()=>{
  const tuples=range(8).map(i=>'abcd'[i>>1]+'HK'[i&1])
  for(let mask=0;mask<256;mask++){
    const relation=tuples.filter((_,k)=>mask&(1<<k))
    for(const mode of ['变量优先','对象优先','交错判断']){
      const b=buildBdd(relation,mode)
      const keys=new Set<string>()
      for(const {level,low,high} of b.decisions.values()){
        assert.notEqual(low,high)
        assert.ok(b.levelOf(low)>level&&b.levelOf(high)>level)
        const key=[level,low,high].join(',')
        assert.ok(!keys.has(key))
        keys.add(key)
      }
      for(const cut of [3,2,1,0,-1]){
        const {nodes,entry}=b.diagram(cut,cut===-1)
        if(cut===3)assert.equal(nodes.size,15)
        for(let k=0;k<8;k++){
          const expected=cut===-1?Number(!!(mask&(3<<(k&6)))):Number(relation.includes(tuples[k]))
          const bits=b.bits(k)
          let node=nodes.get(entry)!
          while(node.children){
            const next=nodes.get(node.children[+bits[node.level]])!
            assert.ok(next.level>node.level)
            node=next
          }
          assert.equal(node.result,expected)
          assert.equal(b.lookup(cut===-1?b.projection:b.root,k).result,expected)
        }
      }
    }
  }
})
