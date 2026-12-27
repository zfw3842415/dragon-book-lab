import test from 'node:test'
import assert from 'node:assert/strict'
import type { Figure, Values } from '../src/lab/model'
import { defaults } from '../src/lab/model'
import { middleDemos } from '../src/lab/middle'
import type { ProcessorState, AllocationState } from '../src/lab/middle/registers'
import type { AddressState, CostRow } from '../src/lab/middle/selection'

type Augmented=Figure&{
  processor?:ProcessorState; allocation?:AllocationState; address?:AddressState
  costs?:CostRow[]; ershov?:Record<string,number>
}
const run=(id:string,params:Values={})=>middleDemos[id].build(params).map(f=>f.fig as Augmented)
const snapshots=(id:string,params:Values={})=>run(id,params).flatMap(fig=>fig.processor?[fig.processor]:[])
function cases(id:string){
  const demo=middleDemos[id]
  let inputs=[defaults(demo),...demo.presets?.map(p=>p.params)??[]]
  for(const c of demo.controls??[])if(c.values)inputs=inputs.flatMap(v=>c.values!.map(option=>({...v,[c.key]:option})))
  return inputs
}

test('硬件图的每条读线都有可读的旧值，目标线指向本步写入的位置',()=>{
  for(const id of ['8.1','8.2','8.6','8.10','8.11']){
    for(const params of cases(id)){
      const figs=run(id,params)
      const states=figs.flatMap(fig=>fig.processor?[fig.processor]:[])
      for(const [i,state] of states.entries()){
        const old=states[i-1]??state
        const addressable=(name:string,s:ProcessorState)=>/^[RS]\d+$/.test(name)?
          !!s.registers[+name.slice(1)]?.length:s.memory.some(m=>m.name===name&&!m.stale)
        for(const source of state.reads)assert.ok(source.startsWith('#')||addressable(source,old),id+' '+source+' '+i)
        if(state.write)assert.ok(addressable(state.write,state),id+' '+state.write+' '+i)
        if(state.choice){
          const {selected,options}=state.choice
          assert.equal(options[selected].blocked,false)
          assert.equal(options[selected].stores.length,Math.min(...options.filter(o=>!o.blocked).map(o=>o.stores.length)))
          if(state.op==='spill')assert.ok(options[selected].stores.includes(state.write!))
          else assert.equal(state.write,'R'+selected)
        }
        if(state.op==='alias')assert.equal(state.emitted,undefined)
        if(state.op==='spill'||state.op==='exit'){
          assert.equal(state.emitted,'ST '+state.write+', '+state.reads[0])
          if(id==='8.6'){
            assert.equal(old.memory.find(m=>m.name===state.write)?.stale,true)
            assert.deepEqual(state.registers,old.registers)
          }else{
            assert.ok(state.write?.startsWith('tmp'))
            const r=+state.reads[0].slice(1)
            assert.equal(state.memory.find(m=>m.name===state.write)?.value,old.registers[r][0])
            assert.equal(state.registers[r].length,0)
          }
        }
      }
      const last=figs.at(-1)!
      if(last.kind==='table')assert.deepEqual(states.flatMap(s=>s.emitted?[s.emitted]:[]),last.data.map(row=>row[1]))
    }
  }
})

test('左输入被覆盖后仍可由前一帧还原减法，复制只改变同值的名字',()=>{
  const input=snapshots('8.2',{source:'LD R0,#7\nLD R1,#9\nSUB R1,R0,R1\nST x,R1'})
  assert.deepEqual(input[3].reads,['R0','R1'])
  assert.deepEqual(input[2].registers.slice(0,2),[['7'],['9']])
  assert.deepEqual(input[3].registers.slice(0,2),[['7'],['-2']])
  assert.equal(input[4].memory[0].value,'-2')
  assert.deepEqual(input.map(s=>s.cost),[0,2,4,5,7])
  const trace=snapshots('8.6',{source:'t=a+b\nx=t',live:'t x'})
  const copy=trace.findIndex(s=>s.op==='alias')
  assert.deepEqual(trace[copy-1].registers[0],['t'])
  assert.deepEqual(trace[copy].registers[0],['t','x'])
  assert.deepEqual(trace.slice(-2).map(s=>s.op),['exit','exit'])
  assert.ok(trace.at(-1)!.memory.every(m=>!m.stale))
})

test('图着色的栈、候选、回填及溢出状态逐步一致',()=>{
  for(const input of [...cases('8.8'),{source:'a'},{source:'a b c d e f g'},{source:'ab bc cd de ef fg ga'}]){
    const frames=run('8.8',input)
    for(const [i,fig] of frames.entries()){
      assert.ok(fig.kind==='graph'&&fig.allocation)
      const {stack,candidates,assignment,spills,count}=fig.allocation
      for(const e of fig.edges){
        assert.equal(e.dashed,stack.includes(e.to)||stack.includes(e.from))
        if(assignment[e.to]!=null)assert.notEqual(assignment[e.to],assignment[e.from])
      }
      for(const {id,note} of fig.nodes){
        if(stack.includes(id))assert.equal(note,candidates.includes(id)?'候选':'已移去')
        if(spills.includes(id))assert.equal(note,'待溢出')
        const reg=assignment[id]
        if(reg==null)continue
        assert.ok(reg>=0&&reg<count)
        assert.equal(note,'R'+reg)
      }
      if(i){
        const before=frames[i-1].allocation!.stack
        if(stack.length!==before.length){
          const longer=stack.length>before.length?stack:before
          assert.deepEqual(longer.slice(0,-1),stack.length>before.length?before:stack)
        }
      }
    }
    assert.equal(frames.at(-1)!.allocation!.stack.length,0)
  }
})

test('寻址字段和代价方案对应实际的子树与指令，概览可跳到第一次求值',()=>{
  for(const input of cases('8.9')){
    const views=run('8.9',input)
    const end=views.at(-1)!
    assert.ok(end.kind==='table')
    const emitted=views.flatMap(f=>f.address?.line?[f.address.line]:[])
    assert.deepEqual(emitted,end.data.map(row=>row[1]))
    for(const fig of views)if(fig.kind==='graph'&&fig.address){
      const ids=fig.nodes.map(n=>n.id)
      const {base,index,scale,offset,fused}=fig.address
      assert.ok(ids.includes(base)&&(!index||ids.includes(index)))
      assert.ok(fused.every(id=>ids.includes(id)))
      assert.ok(!fused.includes(base)&&scale<=8&&offset<=15)
    }
  }
  for(const id of ['8.1','8.11'])for(const input of cases(id)){
    const frames=run(id,input),overview=frames[0]
    assert.ok(overview.kind==='graph')
    for(const {jump} of overview.nodes){
      assert.ok(jump!=null&&jump>0&&jump<frames.length)
      const target=frames[jump]
      if(id==='8.1')assert.ok(target.processor?.emitted)
      else assert.equal(target.costs?.length,jump)
    }
    for(const fig of frames)if(fig.kind==='table'&&fig.costs){
      fig.costs.forEach(({choices,left,right},i)=>{
        if(left!=null&&right!=null)assert.ok(left<i&&right<i)
        assert.deepEqual(choices.map(c=>String(c.cost)),fig.data[i].slice(1,-1))
      })
    }
  }
})
