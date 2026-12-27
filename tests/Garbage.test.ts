import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collection, type HeapGraph } from '../src/lab/middle/collection'
import { checked } from '../src/lab/middle/shared'
import { defaults, type Values } from '../src/lab/model'

const run=(id:string,params:Values={})=>{
  const demo=checked(collection[id])
  return demo.build({...defaults(demo),...params}).map(({fig})=>{
    assert.ok(fig.kind==='graph'&&'heap' in fig)
    return fig as HeapGraph
  })
}
const trace=(params:Values)=>run('7.6',params).map(g=>{
  const {op}=g.heap
  assert.ok(op.kind==='trace')
  return {...op,pointer:g.heap.pointer,erased:g.heap.erased}
})

test('每一帧保留独立的根、对象和可定位的图，释放后不再展示指向空槽的引用',()=>{
  for(const [id,demo] of Object.entries(collection)){
    for(const example of [{params:{}},...demo.presets??[]]){
      for(const mode of demo.controls![0].values!){
        const frames=run(id,{...example.params,mode})
        assert.deepEqual(frames[0].heap.erased,[])
        for(const g of frames){
          const {roots,erased}=g.heap
          for(const n of g.nodes){
            assert.equal(n.shape==='rect',roots.includes(n.id))
            assert.equal(n.note==='已释放',erased.includes(n.id))
            if(n.jump!==undefined)assert.ok(frames[n.jump].nodes.some(o=>o.id===n.id&&o.active))
          }
          for(const {from,to} of g.edges)assert.ok(!erased.includes(from)&&!erased.includes(to))
        }
      }
    }
  }
})

test('重复根分开计数，孤立环仍有正计数，追踪会清除环',()=>{
  const [before,after]=run('7.5',{roots:'A'})
  assert.deepEqual(before.heap.roots,['A','A'])
  assert.deepEqual(after.heap.roots,['A'])
  assert.equal(before.nodes[0].note,'计数 2')
  assert.equal(after.nodes[0].note,'计数 1')
  const last=run('7.5').at(-1)!
  assert.equal(last.nodes[1].note,'计数 1')
  assert.equal(last.nodes[2].note,'计数 1')
  assert.ok(last.heap.op.kind==='reference')
  assert.deepEqual(last.heap.op.reachable,['D','E'])
  const marked=run('7.5',{mode:'从根追踪'})
  assert.deepEqual(marked.at(-1)!.heap.erased,['A','B','C'])
  assert.ok(marked.some(g=>g.heap.pointer==='DE'))
})

test('Cheney 先改写当前槽，第二次遇到同一对象复用转发地址',()=>{
  const frames=trace({mode:'半空间拷贝'})
  const first=frames.find(f=>f.pointer==='BD')!
  const second=frames.find(f=>f.pointer==='CD')!
  assert.equal(first.forwarding.D,23)
  assert.ok(first.redirected.includes('BD')&&!first.redirected.includes('CD'))
  assert.equal(second.phase,'repeat')
  assert.ok(second.redirected.includes('CD'))
  assert.deepEqual(first.forwarding,second.forwarding)
  assert.deepEqual(frames[0].addresses,{})
  for(const f of frames){
    assert.deepEqual(f.forwarding,f.addresses)
    assert.deepEqual([...f.black,...f.queue],Object.keys(f.addresses))
    for(const [i,id] of [...f.black,...f.queue].entries())assert.equal(f.addresses[id],20+i)
  }
  const full=trace({mode:'半空间拷贝',roots:'EDCBA',source:''})
  assert.deepEqual(full.at(-1)!.addresses,{E:20,D:21,C:22,B:23,A:24})
  assert.deepEqual(full.at(-1)!.queue,[])
})

test('压缩先计算转发表，再逐槽改写存活指针，最后按原地址次序搬移',()=>{
  const seq=trace({mode:'标记压缩',source:'EB BC CB AD',roots:'E'})
  const plan=seq.find(f=>f.phase==='plan')!
  assert.deepEqual(plan.forwarding,{B:10,C:11,E:12})
  assert.deepEqual(plan.redirected,[])
  const patches=seq.filter(f=>f.phase==='redirect')
  assert.deepEqual(patches.map(f=>f.pointer),['根E','EB','BC','CB'])
  for(const [i,f] of patches.entries()){
    assert.equal(f.redirected.length,i+1)
    assert.deepEqual(f.addresses,{E:14,B:11,C:12})
    assert.deepEqual(f.erased,[])
  }
  assert.deepEqual(seq.at(-1)!.addresses,plan.forwarding)
  assert.deepEqual(seq.at(-1)!.erased,['A','D'])
})

test('三种追踪策略对空根、多根、环和交叉引用给出相同的存活对象',()=>{
  const names=['A','B','C','D','E']
  for(const source of ['','EB BC CB AD','AB BA CD DC EA','AE CE CA BD AB BE DE EC CD']){
    for(let mask=0;mask<32;mask++){
      const roots=names.filter((_,i)=>mask&(1<<i)).join('')
      const reach=new Set(roots)
      for(const id of reach)for(const edge of source.split(' '))if(edge[0]===id)reach.add(edge[1])
      for(const mode of ['标记清扫','标记压缩','半空间拷贝']){
        const end=trace({source,roots,mode}).at(-1)!
        assert.deepEqual(end.erased,names.filter(x=>!reach.has(x)))
        assert.deepEqual(end.queue,[])
        assert.deepEqual(new Set(end.black),reach)
        if(mode==='标记清扫')for(const x of reach)assert.equal(end.addresses[x],10+names.indexOf(x))
      }
    }
  }
})

test('跨代写入先改变指针，再登记指针槽。漏标时立即停止，不释放年轻对象',()=>{
  const [initial,written,recorded]=run('7.7')
  assert.ok(!initial.edges.some(e=>e.from==='B'&&e.to==='C'))
  assert.ok(written.edges.some(e=>e.from==='B'&&e.to==='C'))
  assert.ok(written.heap.op.kind==='young'&&!written.heap.op.remembered)
  assert.ok(recorded.heap.op.kind==='young'&&recorded.heap.op.remembered)
  const danger=run('7.7',{mode:'漏记写入',roots:'D'}).at(-1)!.heap
  assert.ok(danger.op.kind==='young')
  assert.deepEqual(danger.op.danger,['C'])
  assert.deepEqual(danger.erased,[])
  const safe=run('7.7',{mode:'漏记写入',roots:'C'}).at(-1)!.heap
  assert.ok(safe.op.kind==='young'&&safe.op.phase==='collect')
})

test('先清空失效的弱引用槽再回收，业务强路径存在时缓存槽保持有效',()=>{
  const frames=run('7.8')
  const check=frames.at(-2)!
  assert.ok(check.heap.op.kind==='cache'&&check.heap.op.cleared)
  assert.deepEqual(check.heap.erased,[])
  assert.ok(!check.edges.some(e=>e.dashed))
  assert.deepEqual(frames.at(-1)!.heap.erased,['B','C','D'])
  const kept=run('7.8',{source:'BC CD EB'})
  assert.ok(kept.some(g=>g.heap.pointer==='EB'))
  assert.ok(kept.at(-1)!.edges.some(e=>e.dashed))
  assert.deepEqual(kept.at(-1)!.heap.erased,[])
})
