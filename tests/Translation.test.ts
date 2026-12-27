import test from 'node:test'
import assert from 'node:assert/strict'
import { middleDemos } from '../src/lab/middle'
import type { NumberedGraph, TypedGraph } from '../src/lab/middle/intermediate'
import type { PatchTable } from '../src/lab/middle/control'

test('6.1 keeps every occurrence even when commuting operands reuses the same value',()=>{
  const frames=middleDemos['6.1'].build({mode:'允许交换',source:'(a+b)*(b+a)'})
  const original=frames[0].fig
  assert.ok(original.kind==='graph')
  const numbering=frames.slice(1).map(({fig},i)=>{
    const graph=fig as NumberedGraph
    assert.equal(graph.numbering.length,i+1)
    const event=graph.numbering[i]
    assert.equal(event.occurrence,original.nodes[i].id)
    assert.equal(graph.nodes.find(n=>n.active)?.id,event.number)
    return event
  })
  assert.deepEqual(numbering.map(n=>n.number),['1','2','3','2','1','3','4'])
  assert.deepEqual(numbering.filter(n=>n.reused).map(n=>n.number),['2','1','3'])
})

test('6.5 retains the original int on each use and records widenings separately',()=>{
  const snapshots=middleDemos['6.5'].build({source:'(i+2)*r+3'}).map(f=>f.fig as TypedGraph)
  const end=snapshots.at(-1)!
  assert.deepEqual(snapshots[0].widened,[])
  assert.equal(end.widened.length,2)
  for(const id of end.widened){
    const first=snapshots.find(s=>s.widened.includes(id))!
    assert.equal(first.nodes.find(n=>n.active)?.id,id)
    assert.equal(end.nodes.find(n=>n.id===id)?.note,'int')
  }
  const strict=middleDemos['6.5'].build({source:'i*r',mode:'严格同型'})
  assert.deepEqual((strict.at(-1)?.fig as TypedGraph).widened,[])
})

test('6.7 snapshots keep unresolved chains disjoint, even after ! and nested joins',()=>{
  for(const source of ['p','p||p','!(p || q)','!!p || q','((a&&b)||(c&&d))&&(p||q)','(p||q)&&!r']){
    const frames=middleDemos['6.7'].build({source})
    const tables=frames.map(f=>f.fig as PatchTable)
    for(const [i,{patch,data}] of tables.entries()){
      const {tests,lists,focus,action,returns}=patch
      const targets=tests.flatMap(t=>[t.yes,t.no])
      const all=[...lists.yes,...lists.no]
      assert.equal(new Set(all).size,all.length)
      assert.ok(all.every(n=>n>0&&n<=targets.length&&targets[n-1]===undefined))
      assert.equal(data.length,tests.length+(returns?1:0))
      for(const [j,t] of tests.entries()){
        assert.equal(data[j][1],'if '+t.atom+' goto '+(t.yes??'?'))
        assert.equal(data[j][3],'goto '+(t.no??'?'))
      }
      if(!i)continue
      const prev=tables[i-1].patch
      if(action==='invert'){
        assert.deepEqual(lists.yes,prev.lists.no)
        assert.deepEqual(lists.no,prev.lists.yes)
      }
      const old=prev.tests.flatMap(t=>[t.yes,t.no])
      const changed=old.flatMap((target,k)=>targets[k]!==target?[k+1]:[])
      if(action==='patch'||action==='exit'){
        assert.deepEqual(changed,[...focus].sort((a,b)=>a-b))
        assert.ok(changed.every(n=>targets[n-1]===targets.length+Math.max(1,returns)))
      }else assert.deepEqual(changed,[])
    }
    const final=tables.at(-1)!.patch
    assert.deepEqual(final.lists,{yes:[],no:[]})
    assert.ok(final.tests.every(t=>t.yes&&t.no))
    assert.equal(final.returns,2)
  }
})
